"""Stored boards, and what of them the player may see.

The public view never includes the word lists in the clear. It carries them
hashed (`answers`), so the client can check a swipe without a round trip and
only learns a word once it finds it; `check_path` does the same on the server.
"""

from __future__ import annotations

import base64
import hashlib
import json
import random
import re
from datetime import date as Date
from functools import lru_cache
from pathlib import Path

from wordgame import BONUS, MAIN, Board, is_valid_path, neighbors, normalize, word_points

from . import config

MIN_LEN = 4
MAX_GROUP = 8          # words of 8+ letters share one group
# hints unlock with the share of main letters found; each must match the `at`
# of the hint with the same id in HINTS in frontend/src/lib/scoring.ts (which
# also holds `sort`, a client-only hint, and SHOW_USES_HINT)
HINT_STARTS_AT = 0.3
HINT_REVEAL_AT = 0.5
HINT_USES_AT = 0.75
SHOW_USES_HINT = False

REGULAR_TO_FINAL = str.maketrans("\u05db\u05de\u05e0\u05e4\u05e6", "\u05da\u05dd\u05df\u05e3\u05e5")


def with_final(s: str) -> str:
    """Spell the last letter of `s` in its final form: only that one folds."""
    return s[:-1] + s[-1].translate(REGULAR_TO_FINAL) if s else s


def _answer_hash(salt: str, key: str) -> str:
    return hashlib.sha256(f"{salt}:h:{key}".encode()).hexdigest()[:32]


def _keystream(salt: str, key: str, n: int) -> bytes:
    blocks = (hashlib.sha256(f"{salt}:d{i}:{key}".encode()).digest() for i in range(-(-n // 32)))
    return b"".join(blocks)[:n]


def _seal(salt: str, key: str, data: bytes) -> str:
    """XOR with a keystream of the word: the same call opens it again."""
    return base64.b64encode(bytes(a ^ b for a, b in zip(data, _keystream(salt, key, len(data))))).decode()


class BoardNotFound(Exception):
    pass


# ריבועוני's boards are named "mini-YYYY-MM-DD" wherever a daily board takes its
# date (the API's routes, the progress rows), so both share every route and table
MINI = "mini-"
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


# the shelter boards, "mamad-1" and on, and the ones rooms play, "together-1" and on
# (rooms.py): they belong to no day, so they're open to everyone at any time and
# never reach the leaderboard (Day.on_its_day is false)
_PACK = re.compile(r"(mamad|together)-([1-9]\d?)")
# a room's board made while they play (make_boards.py), kept in the database
_LIVE = re.compile(r"together-x[0-9a-f]{12}")


def is_mini(board_id: str) -> bool:
    return board_id.startswith(MINI)


def in_pack(board_id: str) -> tuple[str, int] | None:
    """("mamad", 3) for "mamad-3", and ("together", 0) for one made live, which has no
    number; None for a board that has a date."""
    if _LIVE.fullmatch(board_id):
        return "together", 0
    m = _PACK.fullmatch(board_id)
    return (m[1], int(m[2])) if m else None


def _pack_dir(pack: str) -> Path:
    return config.MAMAD_DIR if pack == "mamad" else config.TOGETHER_DIR


def _pack_ids(pack: str) -> list[str]:
    return [f"{pack}-{n}" for n in sorted(int(f.stem) for f in _pack_dir(pack).glob("*.json") if f.stem.isdigit())]


def mamad_boards() -> list["Day"]:
    """The shelter boards on offer, in order; none when they're switched off."""
    return [get_day(i) for i in _pack_ids("mamad")] if config.MAMAD_ON else []


def room_boards() -> list[str]:
    """The stored boards a room can get, by id: when none made live is ready. Those before
    the theme's `first` are retired, and given out only if there are no others."""
    ids = _pack_ids("together")
    first = json.loads((config.THEMES_DIR / "together.json").read_text(encoding="utf-8")).get("first", 1)
    return [i for i in ids if in_pack(i)[1] >= first] or ids


@lru_cache(maxsize=1)
def _shape_titles() -> dict[str, str]:
    if not config.SHAPES_FILE.exists():
        return {}
    shapes = json.loads(config.SHAPES_FILE.read_text(encoding="utf-8"))
    return {name: s.get("title", "") for name, s in shapes.items() if isinstance(s, dict)}


def skin_of(theme_name: str) -> dict | None:
    """The theme's "skin" ({"name", ...}, e.g. {"name": "hanukkah", "day": 3}):
    read from themes/ when asked, not stored on the board, so a skin can be added
    to days that were already made."""
    path = config.THEMES_DIR / f"{theme_name}.json"
    if not theme_name or not path.exists():
        return None
    return _read_skin(path, path.stat().st_mtime)


@lru_cache(maxsize=64)
def _read_skin(path: Path, mtime: float) -> dict | None:
    skin = json.loads(path.read_text(encoding="utf-8")).get("skin")
    return skin if isinstance(skin, dict) and skin.get("name") else None


@lru_cache(maxsize=512)
def _load(path: Path, mtime: float, mini: bool) -> "Day":
    return Day(Board.from_json(json.loads(path.read_text(encoding="utf-8"))), mini)


@lru_cache(maxsize=256)
def _load_live(board_id: str) -> "Day":
    from .deps import rooms                      # here, since deps imports this module
    raw = rooms().live_board(board_id)
    if raw is None:
        raise BoardNotFound(board_id)
    return Day(Board.from_json(raw))


def all_dates() -> list[str]:
    return sorted(f.stem for f in config.BOARDS_DIR.glob("*.json"))


def playable_dates() -> list[str]:
    """Days up to today (Israel time); future boards stay hidden."""
    dates = all_dates()
    today = config.today()
    playable = [d for d in dates if d <= today]
    return playable or dates[:1]


def mini_dates() -> list[str]:
    """Every ריבועוני up to today, oldest first, by id ("mini-<date>")."""
    today = config.today()
    return sorted(MINI + f.stem for f in config.MINI_DIR.glob("*.json") if f.stem <= today)


def mini_today() -> str | None:
    """Today's ריבועוני ("mini-<date>"), if one was made. Only today's is played: no archive."""
    today = config.today()
    return MINI + today if (config.MINI_DIR / f"{today}.json").exists() else None


def get_day(board_id: str) -> "Day":
    if is_mini(board_id):
        # Only today's is offered (mini_today), but a past one still answers: a
        # word found just before midnight, or in a tab left open past it, must
        # still reach the account, or the device would hold it unsent for good.
        # Saved late, it doesn't count for the leaderboard (Day.on_its_day).
        date = board_id[len(MINI):]
        path = config.MINI_DIR / f"{date}.json"
        if not _DATE.fullmatch(date) or date > config.today() or not path.exists():
            raise BoardNotFound(board_id)
        return _load(path, path.stat().st_mtime, True)
    if _LIVE.fullmatch(board_id):
        return _load_live(board_id)
    pack = in_pack(board_id)
    if pack:
        path = _pack_dir(pack[0]) / f"{pack[1]}.json"
        if not path.exists():
            raise BoardNotFound(board_id)
        return _load(path, path.stat().st_mtime, False)
    if board_id not in playable_dates():
        raise BoardNotFound(board_id)
    return load_day(board_id)


def load_day(date: str) -> "Day":
    """No playability check: for dates that came from `playable_dates()`."""
    path = config.BOARDS_DIR / f"{date}.json"
    return _load(path, path.stat().st_mtime, False)


def day_number(date: str, epoch: str | None = None) -> int:
    """Day 1 is the first stored board; pass `epoch` to skip listing the boards."""
    first = Date.fromisoformat(epoch or all_dates()[0])
    return (Date.fromisoformat(date) - first).days + 1


def group_of(word: str) -> int:
    return min(len(normalize(word)), MAX_GROUP)


def reveal_mask(word: str) -> dict:
    """What the reveal hint shows of a word: a few letters at each end.

    Four and five letters give away the first letter only; from six on another
    letter opens at the end, then at the start, and so on (6 -> first and last,
    7 -> first two and last). The middle always stays hidden.
    """
    key = normalize(word)
    n = len(key)
    front = max(1, -(-(n - 4) // 2))
    back = min(max(0, (n - 4) // 2), n - front - 1)   # never give the whole word away
    post = with_final(key[n - back:]) if back else ""
    return {"n": n, "pre": key[:front], "post": post}


class Day:
    """One board plus the indexes needed to answer the player."""

    def __init__(self, board: Board, mini: bool = False):
        self.board = board
        self.mini = mini
        self.nbrs = neighbors(board.shape)
        self.index: dict[str, tuple[str, str]] = {normalize(w): (BONUS, w) for w in board.bonus}
        self.index.update({normalize(w): (MAIN, w) for w in board.main})
        self.theme_words = set((board.theme or {}).get("words", []))

    @property
    def date(self) -> str:
        """The board's id: its date, "mini-<date>" for a ריבועוני, or "mamad-<n>"
        and "together-<n>" (which those boards' files hold as their date)."""
        return MINI + self.board.date if self.mini else self.board.date

    @property
    def shape_title(self) -> str:
        """Named only for special shapes (ones with holes)."""
        shape = self.board.shape
        if all(set(row) == {"X"} for row in shape.mask):
            return ""
        return _shape_titles().get(shape.name, "")

    @property
    def skin(self) -> dict | None:
        """The look of the day, from its theme. A ריבועוני has no theme of its
        own and wears the big board's skin of the same date."""
        theme = self.board.theme
        if self.mini:
            path = config.BOARDS_DIR / f"{self.board.date}.json"
            theme = load_day(self.board.date).board.theme if path.exists() else None
        pack = in_pack(self.board.date)
        if pack:                        # a room's board has no theme words, but wears its pack's skin
            return skin_of(pack[0])
        return skin_of(theme.get("name", "")) if theme else None

    @property
    def gives_gift(self) -> bool:
        """The skin hands each player one free main word (Hanukkah's דמי חנוכה).
        The big board only: on a ריבועוני one word is too much of the board."""
        return not self.mini and bool((self.skin or {}).get("gift"))

    def slot_word(self, n: int, at: int) -> str | None:
        """The main word behind a reveal slot: `n` letters, `at` its place in its
        group's a-b order (as live_cells gives it)."""
        keys = [normalize(w) for w in self.board.main]
        for w in self.board.main:
            k = normalize(w)
            if len(k) == n and sum(group_of(o) == group_of(k) and o < k for o in keys) == at:
                return w
        return None

    def pick_gift(self, found, n: int | None = None, at: int | None = None) -> str:
        """A main word the player hasn't found: the slot they chose, which needs the
        reveal hint open (it's the only way they see slots), or else one at random.
        Raises ValueError with the reason when there's none to give."""
        words = [f["w"] for f in self.classify(found) if f["cat"] == MAIN]
        got = set(words)
        missing = [w for w in self.board.main if w not in got]
        if not missing:
            raise ValueError("all_found")
        if n is None or at is None:
            return random.choice(missing)
        total = self.main_letters()
        if not total or sum(len(normalize(w)) for w in words) / total < HINT_REVEAL_AT:
            raise ValueError("no_slots")
        word = self.slot_word(n, at)
        if word is None or word in got:
            raise ValueError("bad_slot")
        return word

    def on_its_day(self) -> bool:
        """Today's board: what's found now counts for the leaderboard."""
        return self.board.date == config.today()

    def main_letters(self) -> int:
        return sum(len(normalize(w)) for w in self.board.main)

    def summary(self, epoch: str | None = None) -> dict:
        """What the archive list shows for this day."""
        b = self.board
        pack = in_pack(b.date)
        return {
            "date": self.date,
            "number": 0 if self.mini else pack[1] if pack else day_number(b.date, epoch),
            "shapeName": self.shape_title,
            "theme": b.theme["title"] if b.theme else None,
            "skin": self.skin,
            "mainTotal": len(b.main),
            "mainLetters": self.main_letters(),
        }

    def public(self) -> dict:
        """The board as the player gets it: letters and counts, no words."""
        groups: dict[int, int] = {}
        for w in self.board.main:
            groups[group_of(w)] = groups.get(group_of(w), 0) + 1
        return {
            **self.summary(),
            "letters": "".join(self.board.grid),
            "mask": list(self.board.shape.mask),
            "groups": [{"length": n, "total": groups[n]} for n in sorted(groups)],
            "bonusTotal": len(self.board.bonus),
            "themeTotal": len(self.theme_words),
            "gift": self.gives_gift,
            **self.answers(),
        }

    def answers(self) -> dict:
        """The board's words, hashed: `answerLookup` in frontend/src/lib/answers.ts
        reads them, so the two must stay in step.

        Each word is keyed by its normalized form. `h` finds the entry, and `d`,
        its details, is sealed with a keystream from the same key, so it opens
        only for someone who swiped the word. The salt changes daily and can't be
        known before the day, so no one table works for every board.
        """
        salt = hashlib.sha256(f"answers:{self.board.seed}".encode()).hexdigest()[:16]
        out = []
        for key, (category, word) in self.index.items():
            detail = f"{category[0]}{int(word in self.theme_words)}{word}".encode()
            out.append({"h": _answer_hash(salt, key), "d": _seal(salt, key, detail)})
        out.sort(key=lambda a: a["h"])   # the order says nothing about the words
        return {"salt": salt, "answers": out}

    def check_path(self, path: list[int]) -> dict:
        """The player swiped over these cells (in the board's own cell order)."""
        if not is_valid_path(path, self.board.shape):
            return {"status": "bad_path"}
        return self.check_key("".join(self.board.grid[c] for c in path))

    def missed(self, path: list[int]) -> str | None:
        """The word a wrong swipe spelled, normalized; None when it's no wrong guess."""
        if self.check_path(path)["status"] != "not_a_word":
            return None
        return "".join(self.board.grid[c] for c in path)

    def check_key(self, key: str) -> dict:
        if len(key) < MIN_LEN:
            return {"status": "too_short"}
        hit = self.index.get(key)
        if hit is None:
            return {"status": "not_a_word"}
        category, word = hit
        return {"status": category, "word": word, "points": word_points(word, category),
                "theme": word in self.theme_words}

    def classify(self, words) -> list[dict]:
        """Keep only real words of this board, each with its category (drops junk and repeats)."""
        out, seen = [], set()
        for w in words:
            r = self.check_key(normalize(w))
            if r["status"] in (MAIN, BONUS) and r["word"] not in seen:
                seen.add(r["word"])
                out.append({"w": r["word"], "cat": r["status"], "theme": r["theme"]})
        return out

    def cell_counts(self, found) -> dict:
        """For each cell, how many main words not found yet start there and pass
        through it. A word counts once per cell however many paths spell it."""
        found = set(found)
        letters, nbrs = self.board.grid, self.nbrs
        starts, uses = [0] * len(letters), [0] * len(letters)

        def walk(key: str, k: int, cell: int, used: list[int], hit: set[int]) -> bool:
            if k == len(key):
                hit.update(used)
                return True
            ok = False
            for n in nbrs[cell]:
                if letters[n] == key[k] and n not in used:
                    used.append(n)
                    ok = walk(key, k + 1, n, used, hit) or ok
                    used.pop()
            return ok

        for w in self.board.main:
            if w in found:
                continue
            key, hit = normalize(w), set()
            for s, ch in enumerate(letters):
                if ch == key[0] and walk(key, 1, s, [s], hit):
                    starts[s] += 1
            for c in hit:
                uses[c] += 1
        return {"starts": starts, "uses": uses}

    def live_cells(self, found) -> dict:
        """Cells some unfound main word still uses, plus the hints the player has
        unlocked: the tile numbers and the part-spelled words still missing.
        `found` comes from the client, so it is checked first: only real main
        words count towards the unlock."""
        words = [f["w"] for f in self.classify(found) if f["cat"] == MAIN]
        total = self.main_letters()
        frac = sum(len(normalize(w)) for w in words) / total if total else 0
        counts = self.cell_counts(words)
        out: dict = {"cells": [c for c, n in enumerate(counts["uses"]) if n]}
        if frac >= HINT_STARTS_AT:
            out["starts"] = counts["starts"]
        if frac >= HINT_REVEAL_AT:
            got = set(words)
            # `at` is the word's place in its group's a-b order (all its main
            # words, found or not), so the sort hint can put the slot where it belongs
            keys = [normalize(w) for w in self.board.main]
            out["reveals"] = [
                {**reveal_mask(w), "at": sum(group_of(k) == group_of(w) and k < normalize(w) for k in keys)}
                for w in self.board.main if w not in got]
        if SHOW_USES_HINT and frac >= HINT_USES_AT:
            out["uses"] = counts["uses"]
        return out
