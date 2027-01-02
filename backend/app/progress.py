"""Player progress in SQLite, keyed by player id.

The id is either an anonymous one the browser makes up (X-Player-Id) or, for a
logged-in player, `user:<id>` (see `deps.current_player`). Logging in moves the
anonymous rows onto the user (`move`).

`on_day` keeps what each player had found on a board's own day (Israel time),
for the leaderboard: play from the archive on later days never reaches it, so
it can't lift a day's ranking or fill in a streak.

`misses`, `reports` and `places` are plain counts for the admin panel (admin.py): no
player is written beside a wrong guess, a report or a place, so none can be traced to one.
`reporters` is apart from them: accounts that chose to be thanked for a report.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Callable

SCHEMA = """
CREATE TABLE IF NOT EXISTS progress (
    player_id  TEXT NOT NULL,
    date       TEXT NOT NULL,
    found      TEXT NOT NULL DEFAULT '[]',   -- JSON [{w, cat, theme}] in the order found
    rot        INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (player_id, date)
);
CREATE TABLE IF NOT EXISTS on_day (
    player_id  TEXT NOT NULL,
    date       TEXT NOT NULL,
    main       INTEGER NOT NULL,             -- main words found by the end of that day
    letters    INTEGER NOT NULL DEFAULT 0,   -- their letters (the progress bar's measure)
    bonus      INTEGER NOT NULL,
    done_at    TEXT,                         -- when the last main word was found, if it was that day
    PRIMARY KEY (player_id, date)
);
CREATE INDEX IF NOT EXISTS on_day_date ON on_day(date);
CREATE TABLE IF NOT EXISTS gifts (
    player_id  TEXT NOT NULL,
    date       TEXT NOT NULL,
    word       TEXT NOT NULL,                -- the main word handed out (Hanukkah's דמי חנוכה)
    given_at   TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (player_id, date)
);
CREATE TABLE IF NOT EXISTS misses (          -- swiped words that aren't on the board's lists
    date       TEXT NOT NULL,
    word       TEXT NOT NULL,                -- normalized
    n          INTEGER NOT NULL,
    PRIMARY KEY (date, word)
);
CREATE TABLE IF NOT EXISTS reports (         -- words players reported
    date       TEXT NOT NULL,                -- the board's id
    word       TEXT NOT NULL,                -- normalized
    kind       TEXT NOT NULL,                -- 'missing' from the board's lists, or 'odd': on them and shouldn't be
    n          INTEGER NOT NULL,
    last_on    TEXT NOT NULL,                -- the day of the latest report (the board can be far older)
    PRIMARY KEY (date, word, kind)
);
CREATE TABLE IF NOT EXISTS report_notes (    -- why, in the reporters' own words (optional)
    date       TEXT NOT NULL,
    word       TEXT NOT NULL,
    kind       TEXT NOT NULL,
    note       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS report_notes_word ON report_notes(date, word, kind);
CREATE TABLE IF NOT EXISTS reporters (       -- accounts that asked to be known for a report, to be thanked
    player_id  TEXT NOT NULL,                -- user:<id>
    word       TEXT NOT NULL,                -- normalized
    kind       TEXT NOT NULL,
    thanked    INTEGER NOT NULL DEFAULT 0,   -- the admin said thanks: earns the "words" award
    seen       INTEGER NOT NULL DEFAULT 0,   -- and the player saw it
    PRIMARY KEY (player_id, word, kind)
);
CREATE TABLE IF NOT EXISTS word_choices (    -- the admin's answer on a word players tried or reported
    word       TEXT PRIMARY KEY,             -- normalized
    choice     TEXT NOT NULL                 -- the list it should go on, 'main' or 'bonus', or 'no'
);
CREATE TABLE IF NOT EXISTS places (          -- how many started a board on its day, by where (geo.py)
    date       TEXT NOT NULL,
    place      TEXT NOT NULL,                -- '' = unknown
    n          INTEGER NOT NULL,
    PRIMARY KEY (date, place)
);
"""

# a board keeps at most this many different wrong guesses, so no one can fill the disk with them
MAX_MISSES = 5000
# and this many different reported words
MAX_REPORTS = 1000
# and this many explanations for each of them
MAX_NOTES = 30

# found only grows, so a newer save never lowers a count; the first finish stays
_ON_DAY_UPSERT = """
INSERT INTO on_day (player_id, date, main, letters, bonus, done_at) VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT (player_id, date) DO UPDATE SET
  main = max(main, excluded.main), letters = max(letters, excluded.letters), bonus = max(bonus, excluded.bonus),
  done_at = CASE WHEN on_day.done_at IS NULL OR excluded.done_at < on_day.done_at
                 THEN excluded.done_at ELSE on_day.done_at END
"""


class ProgressRepo:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False, timeout=10)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._tx() as db:
            db.executescript(SCHEMA)
            if "letters" not in {r["name"] for r in db.execute("PRAGMA table_info(on_day)")}:
                db.execute("ALTER TABLE on_day ADD COLUMN letters INTEGER NOT NULL DEFAULT 0")

    @contextmanager
    def _tx(self):
        with self._lock, self._db:
            yield self._db

    def get(self, player: str, date: str) -> dict | None:
        with self._tx() as db:
            return self._get(db, player, date)

    def all(self, player: str) -> dict[str, dict]:
        with self._tx() as db:
            rows = db.execute("SELECT date, found, rot FROM progress WHERE player_id = ?",
                              (player,)).fetchall()
        return {r["date"]: {"found": json.loads(r["found"]), "rot": r["rot"]} for r in rows}

    def put(self, player: str, date: str, found: list[dict], rot: int) -> None:
        with self._tx() as db:
            self._put(db, player, date, found, rot)

    def update(self, player: str, date: str,
               change: Callable[[dict | None], dict]) -> dict:
        """Read, change and write back one row under the lock, so two saves at
        once can't both read the old row and the later write drop the other's words.
        `change` gets the stored {found, rot} (or None) and returns the new one."""
        with self._tx() as db:
            new = change(self._get(db, player, date))
            self._put(db, player, date, new["found"], new["rot"])
        return new

    def move(self, src: str, dst: str,
             merge: Callable[[str, dict, dict | None], dict]) -> list[str]:
        """Hand every day of player `src` to `dst` and drop `src`, in one transaction.
        `merge(date, src_row, dst_row_or_None)` gives the day's new {found, rot}.
        Returns the dates moved."""
        with self._tx() as db:
            dates = [r["date"] for r in db.execute("SELECT date FROM progress WHERE player_id = ?", (src,))]
            for date in dates:
                new = merge(date, self._get(db, src, date), self._get(db, dst, date))
                self._put(db, dst, date, new["found"], new["rot"])
            db.execute("DELETE FROM progress WHERE player_id = ?", (src,))
            for r in db.execute("SELECT * FROM on_day WHERE player_id = ?", (src,)).fetchall():
                db.execute(_ON_DAY_UPSERT, (dst, r["date"], r["main"], r["letters"], r["bonus"], r["done_at"]))
            db.execute("DELETE FROM on_day WHERE player_id = ?", (src,))
            # the account keeps its own gift for a day both had one
            db.execute("INSERT OR IGNORE INTO gifts (player_id, date, word, given_at) "
                       "SELECT ?, date, word, given_at FROM gifts WHERE player_id = ?", (dst, src))
            db.execute("DELETE FROM gifts WHERE player_id = ?", (src,))
        return dates

    def delete_player(self, player: str) -> None:
        with self._tx() as db:
            db.execute("DELETE FROM progress WHERE player_id = ?", (player,))
            db.execute("DELETE FROM on_day WHERE player_id = ?", (player,))
            db.execute("DELETE FROM gifts WHERE player_id = ?", (player,))
            db.execute("DELETE FROM reporters WHERE player_id = ?", (player,))

    def found_on(self, players: list[str], dates: list[str]) -> dict[str, dict[str, list[dict]]]:
        """player -> date -> found, for the rows of `players` on `dates`."""
        out: dict[str, dict[str, list[dict]]] = {}
        if not dates:
            return out
        with self._tx() as db:
            for i in range(0, len(players), 400):        # SQLite caps the parameters of one query
                chunk = players[i:i + 400]
                rows = db.execute(f"SELECT player_id, date, found FROM progress WHERE player_id IN "
                                  f"({','.join('?' * len(chunk))}) AND date IN ({','.join('?' * len(dates))})",
                                  [*chunk, *dates]).fetchall()
                for r in rows:
                    out.setdefault(r["player_id"], {})[r["date"]] = json.loads(r["found"])
        return out

    # --- gifts: one free word per player per board, on days that give one ------

    def gift(self, player: str, date: str) -> str | None:
        with self._tx() as db:
            row = db.execute("SELECT word FROM gifts WHERE player_id = ? AND date = ?", (player, date)).fetchone()
        return row["word"] if row else None

    def give(self, player: str, date: str, word: str) -> str:
        """Hand `word` to `player` for `date`, unless they already have that day's
        gift: either way, returns the word they hold."""
        with self._tx() as db:
            db.execute("INSERT OR IGNORE INTO gifts (player_id, date, word) VALUES (?, ?, ?)", (player, date, word))
            return db.execute("SELECT word FROM gifts WHERE player_id = ? AND date = ?",
                              (player, date)).fetchone()["word"]

    # --- thanks for reported words ----------------------------------------------

    def add_reporter(self, player: str, word: str, kind: str) -> None:
        with self._tx() as db:
            db.execute("INSERT OR IGNORE INTO reporters (player_id, word, kind) VALUES (?, ?, ?)", (player, word, kind))

    def thank(self, word: str, kind: str) -> int:
        """Thank everyone known to have reported `word`; how many that was."""
        with self._tx() as db:
            return db.execute("UPDATE reporters SET thanked = 1 WHERE word = ? AND kind = ? AND NOT thanked",
                              (word, kind)).rowcount

    def thanks(self, player: str) -> list[str]:
        """The words `player` was thanked for and hasn't been told yet, normalized."""
        with self._tx() as db:
            return [r["word"] for r in db.execute("SELECT DISTINCT word FROM reporters WHERE player_id = ? "
                                                  "AND thanked AND NOT seen ORDER BY word", (player,))]

    def thanks_seen(self, player: str, words: list[str]) -> None:
        with self._tx() as db:
            db.executemany("UPDATE reporters SET seen = 1 WHERE player_id = ? AND word = ? AND thanked",
                           [(player, w) for w in words])

    def thanked(self) -> dict[str, list[tuple[str, str]]]:
        """Everyone who was ever thanked -> the (word, kind) they were thanked for, oldest report first."""
        out: dict[str, list[tuple[str, str]]] = {}
        with self._tx() as db:
            for r in db.execute("SELECT player_id, word, kind FROM reporters WHERE thanked ORDER BY rowid"):
                out.setdefault(r["player_id"], []).append((r["word"], r["kind"]))
        return out

    def choose(self, words: list[str], choice: str | None) -> None:
        """The admin's answer on `words`; None takes it back."""
        with self._tx() as db:
            db.executemany("DELETE FROM word_choices WHERE word = ?", [(w,) for w in words])
            if choice:
                db.executemany("INSERT OR REPLACE INTO word_choices VALUES (?, ?)", [(w, choice) for w in words])

    # --- counts with no player in them ------------------------------------------

    def add_misses(self, date: str, words: set[str]) -> None:
        with self._tx() as db:
            room = MAX_MISSES - db.execute("SELECT COUNT(*) FROM misses WHERE date = ?", (date,)).fetchone()[0]
            for w in sorted(words):
                known = db.execute("UPDATE misses SET n = n + 1 WHERE date = ? AND word = ?", (date, w)).rowcount
                if not known and room > 0:
                    db.execute("INSERT INTO misses VALUES (?, ?, 1)", (date, w))
                    room -= 1

    def add_report(self, date: str, word: str, kind: str, today: str, note: str = "") -> None:
        with self._tx() as db:
            known = db.execute("UPDATE reports SET n = n + 1, last_on = ? WHERE date = ? AND word = ? AND kind = ?",
                               (today, date, word, kind)).rowcount
            if not known and db.execute("SELECT COUNT(*) FROM reports WHERE date = ?",
                                        (date,)).fetchone()[0] < MAX_REPORTS:
                db.execute("INSERT INTO reports VALUES (?, ?, ?, 1, ?)", (date, word, kind, today))
                known = 1
            if note and known and db.execute("SELECT COUNT(*) FROM report_notes WHERE date = ? AND word = ? AND kind = ?",
                                             (date, word, kind)).fetchone()[0] < MAX_NOTES:
                db.execute("INSERT INTO report_notes VALUES (?, ?, ?, ?)", (date, word, kind, note))

    def add_place(self, date: str, place: str) -> None:
        with self._tx() as db:
            db.execute("INSERT INTO places VALUES (?, ?, 1) ON CONFLICT (date, place) DO UPDATE SET n = n + 1",
                       (date, place))

    # --- the leaderboard -------------------------------------------------------

    def record_on_day(self, player: str, date: str, main: int, bonus: int, done: bool, letters: int = 0) -> None:
        """What `player` has on `date`, saved on that very day."""
        with self._tx() as db:
            done_at = db.execute("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')").fetchone()[0] if done else None
            db.execute(_ON_DAY_UPSERT, (player, date, main, letters, bonus, done_at))

    def day_totals(self, date: str) -> dict:
        """Over every account that found a main word on `date`, that day: how many,
        and their average words and letters. Anonymous rows are left out: a player
        who logs in to an existing account keeps their anonymous row beside it."""
        with self._tx() as db:
            r = db.execute("SELECT COUNT(*) n, AVG(main) words, AVG(letters) letters "
                           "FROM on_day WHERE date = ? AND main > 0 AND player_id LIKE 'user:%'",
                           (date,)).fetchone()
        return {"players": r["n"], "words": r["words"] or 0, "letters": r["letters"] or 0}

    def on_day(self, date: str) -> list[dict]:
        """Every player's row for `date`."""
        with self._tx() as db:
            rows = db.execute("SELECT player_id, main, bonus, done_at FROM on_day WHERE date = ? AND main > 0",
                              (date,)).fetchall()
        return [dict(r) for r in rows]

    def days_played(self, players: list[str]) -> dict[str, set[str]]:
        """For each of `players`, the dates they found a main word on the day itself."""
        out: dict[str, set[str]] = {p: set() for p in players}
        with self._tx() as db:
            for i in range(0, len(players), 500):       # SQLite caps the parameters of one query
                chunk = players[i:i + 500]
                for r in db.execute(f"SELECT player_id, date FROM on_day WHERE main > 0 AND player_id IN "
                                    f"({','.join('?' * len(chunk))})", chunk):
                    out[r["player_id"]].add(r["date"])
        return out

    def days_done(self, players: list[str]) -> dict[str, set[str]]:
        """For each of `players`, the dates they found every main word on the day itself."""
        out: dict[str, set[str]] = {p: set() for p in players}
        with self._tx() as db:
            for i in range(0, len(players), 500):
                chunk = players[i:i + 500]
                for r in db.execute(f"SELECT player_id, date FROM on_day WHERE done_at IS NOT NULL AND player_id IN "
                                    f"({','.join('?' * len(chunk))})", chunk):
                    out[r["player_id"]].add(r["date"])
        return out

    @staticmethod
    def _get(db: sqlite3.Connection, player: str, date: str) -> dict | None:
        row = db.execute("SELECT found, rot FROM progress WHERE player_id = ? AND date = ?",
                         (player, date)).fetchone()
        return {"found": json.loads(row["found"]), "rot": row["rot"]} if row else None

    @staticmethod
    def _put(db: sqlite3.Connection, player: str, date: str, found: list[dict], rot: int) -> None:
        db.execute(
            """INSERT INTO progress (player_id, date, found, rot) VALUES (?, ?, ?, ?)
               ON CONFLICT (player_id, date) DO UPDATE SET
                 found = excluded.found, rot = excluded.rot, updated_at = datetime('now')""",
            (player, date, json.dumps(found, ensure_ascii=False), rot))
