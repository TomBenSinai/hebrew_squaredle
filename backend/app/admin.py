"""The admin panel's numbers (frontend/src/admin/), for the one account whose
verified email is config.ADMIN_EMAIL. Anyone else gets a plain 404.

  GET /api/admin/stats?days=30&mini=0   today, the daily trend, who comes back, the accounts,
                                        the words that stand out over those days, and the
                                        words players reported in them
  POST /api/admin/thank {word, kind}    thanks the accounts known to have reported a word: a card
                                        in the game and an award on the leaderboard
  POST /api/admin/words {words, choice} the admin's answer on words players tried or reported. It's only
                                        written down: `python -m app.accepted` lists the ones to add
  GET /api/admin/rooms?days=30          the shared boards: how many are open and played, day by day
  GET /api/admin/day/{date}             one board: every word and how many found it, the usual
                                        first word, how far players get, who finished first

Mostly it counts what the game saves anyway; `misses` (wrong guesses), `reports` (words
players say are missing or odd) and `places` (where players are) are kept for it, as bare counts with no player. `on_day` says
who played a board on its own day; `progress` adds archive play and the words.
A guest is a browser, not a person: one player on two devices is two guests, and
someone who played as a guest and then logged in to an account they already had
is there as both. A word given as a gift (דמי חנוכה) isn't counted as found.

Shared boards (rooms.py) are apart from all of that: a room counts on the day it was
opened, and once it's deleted only its numbers are left (`room_log`).

The reads have their own connection, so they never hold the lock the game saves under.
"""

from __future__ import annotations

import json
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date as Date, datetime, timedelta

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from wordgame import normalize

from . import config
from .boards import MINI, BoardNotFound, Day, get_day, is_mini, mini_dates, playable_dates, with_final
from .deps import accounts, current_user, is_admin, player_key, repo, rooms
from .room_repo import ONLINE, TALLY


def require_admin(response: Response, user: dict | None = Depends(current_user)) -> dict:
    if not is_admin(user):
        raise HTTPException(404, "Not Found")
    response.headers["Cache-Control"] = "no-store"
    return user


router = APIRouter(prefix="/api/admin")

# a word's find rate over a range means little before this many players had it on their board
MIN_SEEN = 10
TOP_WORDS = 15
TOP_REPORTS = 40
# a word the game lacks is worth a look once this many players tried it, and this share of
# those who had it on a board. Counts alone won't do: short misspellings top them
MIN_TRIED = 10
MIN_TRIED_SHARE = .25


def _read(sql: str, args=()) -> list[sqlite3.Row]:
    repo(), accounts(), rooms()                 # they make the tables
    with closing(sqlite3.connect(config.DB_PATH, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        return db.execute(sql, args).fetchall()


def _is_user(player: str) -> bool:
    return player.startswith("user:")


def _plus(date: str, n: int) -> str:
    return (Date.fromisoformat(date) + timedelta(days=n)).isoformat()


def _share(part: float, whole: float) -> float | None:
    """0..1, or None with nothing to divide by."""
    return round(min(1, part / whole), 4) if whole else None


def _finds(ids: list[str]) -> dict[str, dict[str, list[str]]]:
    """board id -> player -> the words they found themselves, in order. Players
    with none (opened it, or only took the gift) are left out."""
    if not ids:
        return {}
    marks = ",".join("?" * len(ids))
    gifts = {(r["player_id"], r["date"]): r["word"]
             for r in _read(f"SELECT player_id, date, word FROM gifts WHERE date IN ({marks})", ids)}
    out: dict[str, dict[str, list[str]]] = {i: {} for i in ids}
    for r in _read(f"SELECT player_id, date, found FROM progress WHERE date IN ({marks})", ids):
        given = gifts.get((r["player_id"], r["date"]))
        ws = [f["w"] for f in json.loads(r["found"]) if f["w"] != given]
        if ws:
            out[r["date"]][r["player_id"]] = ws
    return out


def _misses(ids: list[str], limit: int) -> list[dict]:
    """The wrong guesses tried most on these boards, summed by word. One that's a
    word of a board it was tried on by now (the board was remade) is left out."""
    if not ids:
        return []
    n, boards = Counter(), Counter()
    # looked up once per board, not per guess: get_day lists the boards folder, and there
    # are tens of thousands of guesses
    index = {i: get_day(i).index for i in ids}
    for r in _read(f"SELECT date, word, n FROM misses WHERE date IN ({','.join('?' * len(ids))})", ids):
        if r["word"] not in index[r["date"]]:
            n[r["word"]] += r["n"]
            boards[r["word"]] += 1
    top = sorted(n, key=lambda w: (-n[w], w))[:limit]
    return [{"w": with_final(w), "tries": n[w], "boards": boards[w]} for w in top]


def _accepted() -> set[str]:
    """Normalized words of data/player_words.txt: in the game, though a board made before may lack them."""
    lines = (config.WORDS_DIR / "player_words.txt").read_text(encoding="utf-8").splitlines()
    return {normalize(line.split()[0]) for line in lines if line.strip() and not line.startswith("#")}


def _choices() -> dict[str, str]:
    return {r["word"]: r["choice"] for r in _read("SELECT word, choice FROM word_choices")}


def _candidates(ids: list[str], finds: dict[str, dict[str, list[str]]]) -> list[dict]:
    """Real words (data/unlisted.tsv) the game lacks and many of the players who had
    them on a board tried, most tried first. `rare`: a valid form that's hardly ever
    written; else it's in common use but not in the dictionary."""
    if not ids:
        return []
    tries, seen = Counter(), Counter()
    for r in _read(f"SELECT date, word, n FROM misses WHERE date IN ({','.join('?' * len(ids))})", ids):
        tries[r["word"]] += r["n"]
        seen[r["word"]] += len(finds[r["date"]])
    # a page load counts a guess again, so tries can pass the players
    often = {w: min(1, n / max(1, seen[w])) for w, n in tries.items()
             if n >= MIN_TRIED and n >= MIN_TRIED_SHARE * seen[w]}
    out = []
    with open(config.WORDS_DIR / "unlisted.tsv", encoding="utf-8") as f:
        for line in f:
            key, word, _, why = line.rstrip("\n").split("\t")
            if key in often:
                out.append({"w": word, "tries": tries[key], "seen": max(tries[key], seen[key]),
                            "share": round(often[key], 4), "rare": why == "rare"})
    return sorted(out, key=lambda r: (-r["share"], -r["tries"], r["w"]))


def _reports(since: str, mini: bool, today: str) -> dict:
    """The words reported since `since`, on a board of any age, most reported first.
    A board remade since may have settled one: a missing word it now has, or an odd
    one it no longer has, is left out. So are the odd words of today's board: whoever
    reads this may still be playing it."""
    n, boards, main = defaultdict(Counter), defaultdict(Counter), set()
    notes: dict[tuple[str, str], list[str]] = defaultdict(list)     # (kind, word) -> newest first
    written = defaultdict(list)
    for r in _read("SELECT date, word, kind, note FROM report_notes ORDER BY rowid DESC"):
        written[r["date"], r["kind"], r["word"]].append(r["note"])
    by: dict[tuple[str, str], list[dict]] = defaultdict(list)       # who asked to be thanked
    for r in _read("SELECT r.word, r.kind, r.thanked, u.name, u.nickname, u.email FROM reporters r "
                   "JOIN users u ON r.player_id = 'user:' || u.id ORDER BY r.rowid"):
        by[r["kind"], r["word"]].append({"name": r["nickname"] or r["name"] or None, "email": r["email"],
                                         "thanked": bool(r["thanked"])})
    for r in _read("SELECT date, word, kind, n FROM reports WHERE last_on >= ?", (since,)):
        if is_mini(r["date"]) != mini:
            continue
        try:
            d = get_day(r["date"])
        except BoardNotFound:
            continue
        kind, word = r["kind"], r["word"]
        hit = d.index.get(word)
        if (hit is None) != (kind == "missing") or (kind == "odd" and d.board.date == today):
            continue
        n[kind][word] += r["n"]
        boards[kind][word] += 1
        notes[kind, word] += written[r["date"], kind, word]
        if hit and hit[0] == "main":
            main.add(word)
    return {kind: [{"w": with_final(w), "tries": n[kind][w], "boards": boards[kind][w], "main": w in main,
                    "notes": notes[kind, w], "by": by[kind, w]}
                   for w in sorted(n[kind], key=lambda w: (-n[kind][w], w))[:TOP_REPORTS]]
            for kind in ("missing", "odd")}


def _places(ids: list[str]) -> list[dict]:
    if not ids:
        return []
    return [{"place": r["place"], "n": r["total"]} for r in
            _read(f"SELECT place, SUM(n) total FROM places WHERE date IN ({','.join('?' * len(ids))}) "
                  "GROUP BY place ORDER BY total DESC, place", ids)]


def _day_row(d: Day, rows: list[sqlite3.Row], first: dict[str, str]) -> dict:
    """One day's line: `rows` are its `on_day` rows, `first` each player's first day."""
    users = sum(_is_user(r["player_id"]) for r in rows)
    return {
        "id": d.date, "date": d.board.date, "shape": d.shape_title,
        "theme": d.board.theme["title"] if d.board.theme else None, "mainTotal": len(d.board.main),
        "players": len(rows), "users": users, "guests": len(rows) - users,
        "newPlayers": sum(first[r["player_id"]] == d.board.date for r in rows),
        "done": sum(r["done_at"] is not None for r in rows),
        "words": sum(r["main"] + r["bonus"] for r in rows),
        "avgShare": _share(sum(r["main"] for r in rows), len(rows) * len(d.board.main)),
    }


def _crowd(d: Day, rows: list[sqlite3.Row]) -> list[dict]:
    """Each player of the day with no name: logged in or not, and how far they got. Furthest first."""
    out = [{"user": _is_user(r["player_id"]), "share": _share(r["main"], len(d.board.main))} for r in rows]
    return sorted(out, key=lambda r: (-r["share"], not r["user"]))


def _retention(played: dict[str, set[str]], first: dict[str, str], since: str, today: str) -> dict:
    """Of the players whose first day was long enough ago to tell, how many came
    back the day after it, and at all in the week after. `since`, the first day
    counted, is left out: everyone who already played looks new on it."""
    out = {}
    for name, span in (("day", 1), ("week", 7)):
        group = [p for p, f in first.items() if f > since and _plus(f, span) < today]
        back = sum(any(_plus(first[p], n) in played[p] for n in range(1, span + 1)) for p in group)
        out[name] = {"of": len(group), "back": back}
    return out


def _account_stats(today: str, active: set[str]) -> dict:
    users = _read("SELECT created_at, nickname FROM users")
    made = [datetime.fromtimestamp(r["created_at"], config.ISRAEL).date().isoformat() for r in users]
    ways = {r["provider"]: r["n"] for r in
            _read("SELECT provider, COUNT(DISTINCT user_id) n FROM identities GROUP BY provider")}
    return {"total": len(users), "today": made.count(today), "week": sum(m > _plus(today, -7) for m in made),
            "listed": sum(r["nickname"] is not None for r in users), "active": len(active),
            "google": ways.get("google", 0), "email": ways.get("email", 0)}


def _standout_words(days: list[Day], finds: dict[str, dict[str, list[str]]]) -> dict:
    """Over these boards, per word: how many players had it on a board and how many
    of them found it. The main words hardly anyone finds and the bonus words most
    do are the ones to think about moving to the other list."""
    seen: dict[str, Counter] = {"main": Counter(), "bonus": Counter()}
    hit: dict[str, Counter] = {"main": Counter(), "bonus": Counter()}
    for d in days:
        players = finds[d.date]
        got = Counter(w for ws in players.values() for w in ws)
        for cat, ws in (("main", d.board.main), ("bonus", d.board.bonus)):
            for w in ws:
                seen[cat][w] += len(players)
                hit[cat][w] += got[w]

    def rows(cat: str, key) -> list[dict]:
        ws = [{"w": w, "found": hit[cat][w], "seen": n} for w, n in seen[cat].items() if n >= MIN_SEEN]
        return sorted(ws, key=key)[:TOP_WORDS]

    rate = lambda r: r["found"] / r["seen"]
    return {"most": [r for r in rows("main", lambda r: (-r["found"], -rate(r), r["w"])) if r["found"]],
            "hardest": rows("main", lambda r: (rate(r), -r["seen"], r["w"])),
            "bonus": [r for r in rows("bonus", lambda r: (-rate(r), -r["seen"], r["w"])) if r["found"]]}


def _judged(finds, ids: list[str], reports: dict) -> dict:
    """What waits for the admin's answer, and what they accepted that isn't in the game yet.
    Also marks each word reported as missing with its answer ('in': it's in the game by now)."""
    choices, inside = _choices(), _accepted()
    for r in reports["missing"]:
        key = normalize(r["w"])
        r["choice"] = "in" if key in inside else choices.get(key)
    return {"candidates": [r for r in _candidates(ids, finds) if normalize(r["w"]) not in choices.keys() | inside],
            "accepted": [{"w": with_final(w), "choice": c} for w, c in sorted(choices.items())
                         if c != "no" and w not in inside]}


@router.get("/stats")
def stats(days: int = Query(30, ge=7, le=90), mini: bool = False, _: dict = Depends(require_admin)):
    today = config.today()
    by_day: dict[str, list[sqlite3.Row]] = defaultdict(list)
    played: dict[str, set[str]] = defaultdict(set)       # player -> dates, of this game only
    active: set[str] = set()                             # on either game, the last 7 days
    for r in _read("SELECT player_id, date, main, bonus, done_at FROM on_day WHERE main > 0"):
        date = r["date"].removeprefix(MINI)
        if date > _plus(today, -7):
            active.add(r["player_id"])
        if is_mini(r["date"]) == mini:
            by_day[r["date"]].append(r)
            played[r["player_id"]].add(date)
    first = {p: min(ds) for p, ds in played.items()}
    since = min(first.values(), default=today)

    oldest = max(since, _plus(today, 1 - days))
    ids = [i for i in (mini_dates() if mini else playable_dates()) if oldest <= i.removeprefix(MINI) <= today]
    boards = [get_day(i) for i in ids]
    finds = _finds(ids)
    series = []
    for d in boards:
        row = _day_row(d, by_day[d.date], first)
        # words saved on a later day only; the first day counted has no telling
        on_day = {r["player_id"] for r in by_day[d.date]}
        row["later"] = len(finds[d.date].keys() - on_day) if since < d.board.date < today else None
        series.append(row)

    def distinct(n: int) -> dict:
        who = [p for p, ds in played.items() if max(ds) > _plus(today, -n)]
        return {"players": len(who), "users": sum(map(_is_user, who))}

    reports = _reports(_plus(today, 1 - days), mini, today)
    return {
        "today": today, "since": since, "mini": mini, "series": series,
        "crowd": _crowd(boards[-1], by_day[boards[-1].date]) if boards and boards[-1].on_its_day() else [],
        "active": {"week": distinct(7), "month": distinct(30)},
        "retention": _retention(played, first, since, today),
        "accounts": _account_stats(today, {p for p in active if _is_user(p)}),
        # today's board stays out: whoever reads this may still be playing it
        "words": _standout_words([d for d in boards if d.board.date < today], finds),
        "misses": _misses(ids, 30),
        "reports": reports,
        # without today's board, like `words`
        **_judged(finds, [d.date for d in boards if d.board.date < today], reports),
        "places": _places(ids),
    }


# players in a room: each size up to this one on its own, then all the bigger ones together
BIG_ROOM = 8


@router.get("/rooms")
def shared_boards(days: int = Query(30, ge=7, le=90), _: dict = Depends(require_admin)):
    """`players` are those who found a word, counted once in each room they played in."""
    today = config.today()
    every = _read(f"{TALLY} GROUP BY r.code UNION ALL SELECT * FROM room_log")
    since = min((r["opened"] for r in every), default=today)
    first = max(since, _plus(today, 1 - days))
    by_day: dict[str, list[sqlite3.Row]] = defaultdict(list)
    for r in every:
        by_day[r["opened"]].append(r)
    dates = [first]
    while dates[-1] < today:
        dates.append(_plus(dates[-1], 1))
    total = lambda rows, key: sum(r[key] for r in rows)
    sizes = [0] * BIG_ROOM
    for date in dates:
        for r in by_day[date]:
            if r["players"]:
                sizes[min(r["players"], BIG_ROOM) - 1] += 1
    now = _read("SELECT count(DISTINCT code) AS rooms, count(*) AS players FROM room_players WHERE here AND seen > ?",
                (rooms().now() - ONLINE,))[0]
    return {
        "today": today, "since": since, "now": dict(now), "sizes": sizes,
        "series": [{"date": date, "opened": len(rows), "played": sum(r["players"] > 0 for r in rows),
                    "together": sum(r["players"] > 1 for r in rows), "players": total(rows, "players"),
                    "users": total(rows, "players") - total(rows, "guests"),
                    **{k: total(rows, k) for k in ("guests", "boards", "done", "words")}}
                   for date in dates for rows in [by_day[date]]],
    }


class ThankIn(BaseModel):
    word: str = Field(max_length=64)
    kind: Literal["missing", "odd"]


@router.post("/thank")
def thank(body: ThankIn, _: dict = Depends(require_admin)):
    return {"thanked": repo().thank(normalize(body.word), body.kind)}


class WordsIn(BaseModel):
    words: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(max_length=500)
    choice: Literal["main", "bonus", "no"] | None


@router.post("/words")
def choose(body: WordsIn, _: dict = Depends(require_admin)):
    repo().choose([normalize(w) for w in body.words], body.choice)
    return {"ok": True}


@router.get("/day/{date}")
def one_day(date: str, admin: dict = Depends(require_admin)):
    try:
        d = get_day(date)
    except BoardNotFound:
        raise HTTPException(404, "No board for this date")
    players = _finds([d.date])[d.date]
    main = set(d.board.main)
    got = Counter(w for ws in players.values() for w in ws)
    count = lambda ws: sorted(({"w": w, "found": got[w]} for w in ws), key=lambda r: (-r["found"], r["w"]))

    # how far each got: ten steps of the main words, and the eleventh for all of them
    spread = [0] * 11
    for ws in players.values():
        spread[len(main & set(ws)) * 10 // len(main)] += 1

    finishers = _read("SELECT player_id, done_at FROM on_day WHERE date = ? AND done_at IS NOT NULL "
                      "ORDER BY done_at", (d.date,))
    first = None
    if finishers:
        who, at = finishers[0]["player_id"], finishers[0]["done_at"]
        listed = accounts().listed().get(int(who[5:])) if _is_user(who) else None
        first = {"name": listed["name"] if listed else None, "user": _is_user(who),
                 "at": datetime.fromisoformat(at.replace("Z", "+00:00")).astimezone(config.ISRAEL).strftime("%H:%M")}

    ids = mini_dates() if d.mini else playable_dates()
    i = ids.index(d.date)
    mine = (repo().get(player_key(admin), d.date) or {"found": []})["found"]
    return {
        "id": d.date, "date": d.board.date, "today": d.on_its_day(), "shape": d.shape_title,
        "theme": d.board.theme["title"] if d.board.theme else None,
        "prev": ids[i - 1] if i else None, "next": ids[i + 1] if i + 1 < len(ids) else None,
        # the panel covers today's words until the admin has solved the board
        "solved": main <= {f["w"] for f in mine},
        "players": len(players), "users": sum(map(_is_user, players)), "spread": spread,
        "finishedOnDay": len(finishers), "firstFinish": first,
        "main": count(main), "bonus": [r for r in count(d.board.bonus) if r["found"]],
        "bonusTotal": len(d.board.bonus), "misses": _misses([d.date], 40),
        "firstWords": [{"w": w, "found": n} for w, n in Counter(ws[0] for ws in players.values()).most_common(5)],
    }
