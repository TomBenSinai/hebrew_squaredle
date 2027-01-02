"""Rooms in SQLite: who is in each, its board, and the words found on it together.

A player is kept by the same id their progress is (deps.current_player). It never
leaves the server: in a room they are a small number (`pid`) and the name they chose.
"""

from __future__ import annotations

import json
import random
import sqlite3
import threading
import time
from collections.abc import Callable
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS rooms (
    code       TEXT PRIMARY KEY,
    board      TEXT NOT NULL,                -- the board's id, "together-..."
    round      INTEGER NOT NULL DEFAULT 1,   -- goes up with each new board
    rev        INTEGER NOT NULL DEFAULT 1,   -- goes up with any change players should see
    played     TEXT NOT NULL,                -- JSON: every board the room had
    touched    INTEGER NOT NULL,             -- the last time anyone was in it (unix)
    opened     TEXT NOT NULL DEFAULT '',     -- the day it was opened
    done       INTEGER NOT NULL DEFAULT 0    -- how many boards they found every main word of
);
CREATE TABLE IF NOT EXISTS room_players (
    code       TEXT NOT NULL,
    pid        INTEGER NOT NULL,             -- who they are in the room: 1, 2...
    player_id  TEXT NOT NULL,
    name       TEXT NOT NULL,
    here       INTEGER NOT NULL DEFAULT 1,   -- 0: they left
    seen       INTEGER NOT NULL,
    PRIMARY KEY (code, pid),
    UNIQUE (code, player_id)
);
CREATE INDEX IF NOT EXISTS room_players_player ON room_players(player_id);
CREATE TABLE IF NOT EXISTS room_found (
    id         INTEGER PRIMARY KEY,          -- the order they were found in
    code       TEXT NOT NULL,
    round      INTEGER NOT NULL,
    board      TEXT NOT NULL,
    word       TEXT NOT NULL,
    cat        TEXT NOT NULL,
    pid        INTEGER NOT NULL,             -- whoever was first
    UNIQUE (code, round, word)
);
CREATE TABLE IF NOT EXISTS live_boards (
    id         TEXT PRIMARY KEY,             -- "together-x...", the board's id (make_boards.py)
    shape      TEXT NOT NULL,
    code       TEXT,                         -- the room it went to; NULL: ready for the next that asks
    board      TEXT NOT NULL                 -- JSON, as Board.to_json
);
CREATE INDEX IF NOT EXISTS live_boards_code ON live_boards(code);
CREATE TABLE IF NOT EXISTS room_log (        -- what's left of a deleted room, for the admin: numbers
    opened     TEXT NOT NULL,                -- only, with nothing to tell whose room it was
    done       INTEGER NOT NULL,
    boards     INTEGER NOT NULL,             -- boards they found a word on
    players    INTEGER NOT NULL,             -- who found a word, `guests` of them not logged in
    guests     INTEGER NOT NULL,
    words      INTEGER NOT NULL
);
"""

# each room as a row of `room_log`
TALLY = """SELECT r.opened, r.done, count(DISTINCT f.round) AS boards, count(DISTINCT f.pid) AS players,
    count(DISTINCT CASE WHEN p.player_id NOT LIKE 'user:%' THEN f.pid END) AS guests, count(f.id) AS words
  FROM rooms r LEFT JOIN room_found f ON f.code = r.code
  LEFT JOIN room_players p ON p.code = f.code AND p.pid = f.pid"""

MAX_PLAYERS = 30
# a room nobody came to for this long is deleted, names and all
ROOM_TTL = 7 * 86400
# seen within this long: they're in the room now. A client asks every few seconds.
ONLINE = 25
# how stale `seen` may get before a poll writes it, so most polls only read
SEEN_EVERY = 8
# five digits, never starting with 0: easy to call out across a shelter
CODES = range(10000, 100000)


class NoRoom(Exception):
    pass


class NotInRoom(Exception):
    pass


class LeftRoom(NotInRoom):
    """They were in it and left, maybe on another device."""


class NoBoards(Exception):
    """None made live is ready, and there are no stored ones."""


class RoomFull(Exception):
    pass


class RoomRepo:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False, timeout=10)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._tx() as db:
            db.executescript(SCHEMA)
            # sqlite3 opens no transaction for an ALTER: without this, stopping halfway would leave half of it
            db.execute("BEGIN IMMEDIATE")
            if "opened" not in {r["name"] for r in db.execute("PRAGMA table_info(rooms)")}:
                self._add_counts(db)

    @contextmanager
    def _tx(self):
        with self._lock, self._db:
            yield self._db

    @staticmethod
    def now() -> int:
        return int(time.time())

    # --- coming and going -----------------------------------------------------

    def purge(self) -> None:
        """Delete the rooms nobody came to for a week. Their numbers stay, in `room_log`."""
        with self._tx() as db:
            self._purge(db)

    def create(self, player: str, name: str, boards: list[str], live: bool = True) -> dict:
        """A new room with `player` in it, on a board made for it, or on one of `boards`
        if none is ready or `live` is false."""
        with self._tx() as db:
            self._purge(db)
            taken = {r["code"] for r in db.execute("SELECT code FROM rooms")}
            code = next(c for c in iter(lambda: str(random.choice(CODES)), None) if c not in taken)
            board = (self._take_live(db, code) if live else None) or self._pick(db, boards, [], [player])
            db.execute("INSERT INTO rooms (code, board, played, touched, opened) VALUES (?, ?, ?, ?, ?)",
                       (code, board, json.dumps([board]), self.now(), config.today()))
            self._enter(db, code, player, name)
            return self._view(db, code, player)

    def join(self, code: str, player: str, name: str, guest: str | None = None) -> dict:
        """`player` enters, comes back, or changes their name. `guest`: the id they
        had before logging in; a seat under it, and its finds, become theirs."""
        with self._tx() as db:
            self._room(db, code)
            if guest:
                self._take_over(db, code, guest, player)
            self._enter(db, code, player, name)
            return self._view(db, code, player)

    def leave(self, code: str, player: str) -> None:
        """Their finds, and the name on them, stay with the room."""
        with self._tx() as db:
            if db.execute("UPDATE room_players SET here = 0, seen = 0 WHERE code = ? AND player_id = ? AND here",
                          (code, player)).rowcount:
                self._bump(db, code)

    # --- playing --------------------------------------------------------------

    def view(self, code: str, player: str, rev: int | None = None) -> dict:
        """The room as `player` sees it. With the `rev` they have and nothing new
        since, only who is in it now: that's nearly every poll."""
        with self._tx() as db:
            room = self._room(db, code)
            me = self._member(db, code, player)
            now = self.now()
            if now - me["seen"] >= SEEN_EVERY:
                db.execute("UPDATE room_players SET seen = ? WHERE code = ? AND pid = ?", (now, code, me["pid"]))
                db.execute("UPDATE rooms SET touched = ? WHERE code = ?", (now, code))
            if rev == room["rev"]:
                return {"rev": rev, "online": self._online(db, code)}
            return self._view(db, code, player)

    def board(self, code: str, player: str) -> tuple[str, int]:
        """The room's board and round now."""
        with self._tx() as db:
            room = self._room(db, code)
            self._member(db, code, player)
            return room["board"], room["round"]

    def add_found(self, code: str, player: str, round_: int, found: list[dict], total: int) -> dict:
        """`found`: [{w, cat}], already checked against the board of `round_`, which has
        `total` main words. The first to send a word keeps it. Words of a round that's
        over are dropped."""
        with self._tx() as db:
            room, me = self._room(db, code), self._member(db, code, player)
            if room["round"] == round_:
                left = total - self._mains(db, code, round_)
                new = sum(db.execute(
                    "INSERT OR IGNORE INTO room_found (code, round, board, word, cat, pid) VALUES (?, ?, ?, ?, ?, ?)",
                    (code, round_, room["board"], f["w"], f["cat"], me["pid"])).rowcount for f in found)
                if new:
                    self._bump(db, code)
                if left > 0 and self._mains(db, code, round_) >= total:
                    db.execute("UPDATE rooms SET done = done + 1 WHERE code = ?", (code,))
            return self._view(db, code, player)

    def next_board(self, code: str, player: str, round_: int, boards: list[str],
                   live: Callable[[], bool] = lambda: True) -> dict:
        """A new board for everyone. Two players asking at once get one: only the
        first still names the current round. `live` is asked only when the room does
        move on; if it says no, it's one of `boards` even with a new one ready."""
        with self._tx() as db:
            room = self._room(db, code)
            self._member(db, code, player)
            if room["round"] == round_:
                played = json.loads(room["played"])
                board = ((self._take_live(db, code, room["board"]) if live() else None)
                         or self._pick(db, boards, played, self._here(db, code)))
                db.execute("UPDATE rooms SET board = ?, round = round + 1, played = ? WHERE code = ?",
                           (board, json.dumps([*played, board]), code))
                self._bump(db, code)
            return self._view(db, code, player)

    # --- boards made live -----------------------------------------------------

    def stock(self) -> int:
        """How many are ready for a room to take."""
        with self._tx() as db:
            return db.execute("SELECT count(*) FROM live_boards WHERE code IS NULL").fetchone()[0]

    def add_stock(self, board: dict) -> None:
        with self._tx() as db:
            db.execute("INSERT INTO live_boards (id, shape, board) VALUES (?, ?, ?)",
                       (board["date"], "/".join(board["shape"]["mask"]), json.dumps(board, ensure_ascii=False)))

    def live_board(self, board_id: str) -> dict | None:
        with self._tx() as db:
            row = db.execute("SELECT board FROM live_boards WHERE id = ?", (board_id,)).fetchone()
            return json.loads(row["board"]) if row else None

    # --- accounts -------------------------------------------------------------

    def move(self, src: str, dst: str) -> None:
        """A player logged in: in their rooms they're the account from now on."""
        with self._tx() as db:
            db.execute("UPDATE OR IGNORE room_players SET player_id = ? WHERE player_id = ?", (dst, src))

    def delete_player(self, player: str) -> None:
        with self._tx() as db:
            for r in db.execute("SELECT code FROM room_players WHERE player_id = ?", (player,)).fetchall():
                self._bump(db, r["code"])
            db.execute("DELETE FROM room_players WHERE player_id = ?", (player,))

    # --- inside a transaction -------------------------------------------------

    @staticmethod
    def _add_counts(db) -> None:
        """A database from before the admin's counts: the rooms in it get what can still be
        told (the last day someone was there, and the boards made live that were finished)."""
        db.execute("ALTER TABLE rooms ADD COLUMN opened TEXT NOT NULL DEFAULT ''")
        db.execute("ALTER TABLE rooms ADD COLUMN done INTEGER NOT NULL DEFAULT 0")
        for r in db.execute("SELECT code, touched FROM rooms").fetchall():
            db.execute("UPDATE rooms SET opened = ? WHERE code = ?",
                       (datetime.fromtimestamp(r["touched"], config.ISRAEL).date().isoformat(), r["code"]))
        db.execute("""UPDATE rooms SET done = (SELECT count(*) FROM live_boards b WHERE b.code = rooms.code
            AND (SELECT count(*) FROM room_found f WHERE f.code = b.code AND f.board = b.id AND f.cat = 'main')
                = (SELECT count(*) FROM json_each(b.board, '$.main')))""")

    @staticmethod
    def _mains(db, code: str, round_: int) -> int:
        return db.execute("SELECT count(*) FROM room_found WHERE code = ? AND round = ? AND cat = 'main'",
                          (code, round_)).fetchone()[0]

    def _purge(self, db) -> None:
        old = self.now() - ROOM_TTL
        db.execute(f"INSERT INTO room_log {TALLY} WHERE r.touched < ? GROUP BY r.code", (old,))
        for table in ("room_players", "room_found", "live_boards"):
            db.execute(f"DELETE FROM {table} WHERE code IN (SELECT code FROM rooms WHERE touched < ?)", (old,))
        db.execute("DELETE FROM rooms WHERE touched < ?", (old,))

    def _room(self, db, code: str) -> sqlite3.Row:
        room = db.execute("SELECT * FROM rooms WHERE code = ? AND touched >= ?",
                          (code, self.now() - ROOM_TTL)).fetchone()
        if room is None:
            raise NoRoom(code)
        return room

    @staticmethod
    def _member(db, code: str, player: str) -> sqlite3.Row:
        me = db.execute("SELECT * FROM room_players WHERE code = ? AND player_id = ?", (code, player)).fetchone()
        if me is None:
            raise NotInRoom(code)
        if not me["here"]:
            raise LeftRoom(code)
        return me

    def _enter(self, db, code: str, player: str, name: str) -> None:
        known = db.execute("SELECT here FROM room_players WHERE code = ? AND player_id = ?", (code, player)).fetchone()
        if not (known and known["here"]) and len(self._here(db, code)) >= MAX_PLAYERS:
            raise RoomFull(code)
        if known:
            db.execute("UPDATE room_players SET name = ?, here = 1, seen = ? WHERE code = ? AND player_id = ?",
                       (name, self.now(), code, player))
        else:
            # past the finds too: a deleted account's words mustn't pass to whoever comes next
            pid = db.execute("SELECT max((SELECT coalesce(max(pid), 0) FROM room_players WHERE code = ?), "
                             "(SELECT coalesce(max(pid), 0) FROM room_found WHERE code = ?)) + 1", (code, code)).fetchone()[0]
            db.execute("INSERT INTO room_players (code, pid, player_id, name, seen) VALUES (?, ?, ?, ?, ?)",
                       (code, pid, player, name, self.now()))
        self._bump(db, code)

    @staticmethod
    def _take_over(db, code: str, guest: str, player: str) -> None:
        pid = lambda who: next((r["pid"] for r in db.execute(
            "SELECT pid FROM room_players WHERE code = ? AND player_id = ?", (code, who))), None)
        old, mine = pid(guest), pid(player)
        if old is None:
            return
        if mine is None:
            db.execute("UPDATE room_players SET player_id = ? WHERE code = ? AND pid = ?", (player, code, old))
        else:                                    # in the room from another device too: one seat of the two
            db.execute("UPDATE room_found SET pid = ? WHERE code = ? AND pid = ?", (mine, code, old))
            db.execute("DELETE FROM room_players WHERE code = ? AND pid = ?", (code, old))

    def _bump(self, db, code: str) -> None:
        db.execute("UPDATE rooms SET rev = rev + 1, touched = ? WHERE code = ?", (self.now(), code))

    @staticmethod
    def _here(db, code: str) -> list[str]:
        return [r["player_id"] for r in db.execute("SELECT player_id FROM room_players WHERE code = ? AND here", (code,))]

    def _online(self, db, code: str) -> list[int]:
        return [r["pid"] for r in db.execute("SELECT pid FROM room_players WHERE code = ? AND here AND seen > ? ORDER BY pid",
                                             (code, self.now() - ONLINE))]

    @staticmethod
    def _take_live(db, code: str, last: str | None = None) -> str | None:
        """One of the ready boards, now this room's: of another shape than `last`, the
        board they just played, if there is one."""
        row = db.execute("SELECT id FROM live_boards WHERE code IS NULL "
                         "ORDER BY shape IS (SELECT shape FROM live_boards WHERE id = ?), rowid LIMIT 1", (last,)).fetchone()
        if row is None:
            return None
        db.execute("UPDATE live_boards SET code = ? WHERE id = ?", (code, row["id"]))
        return row["id"]

    @staticmethod
    def _pick(db, boards: list[str], played: list[str], players: list[str]) -> str:
        """A board new to the room, and if there is one, to everybody in it: one
        none of them found a word on in another room. All played: the one longest ago."""
        if not boards:
            raise NoBoards
        new = [b for b in boards if b not in played]
        if not new:
            last = {b: i for i, b in enumerate(played)}
            return min(boards, key=lambda b: last.get(b, -1))
        marks = ",".join("?" * len(players))
        known = {r["board"] for r in db.execute(
            f"SELECT DISTINCT f.board FROM room_found f JOIN room_players p ON p.code = f.code AND p.pid = f.pid "
            f"WHERE p.player_id IN ({marks})", players)}
        return random.choice([b for b in new if b not in known] or new)

    def _view(self, db, code: str, player: str) -> dict:
        room = self._room(db, code)
        found = db.execute("SELECT word, cat, pid FROM room_found WHERE code = ? AND round = ? ORDER BY id",
                           (code, room["round"])).fetchall()
        count = lambda pid, cat: sum(1 for f in found if f["pid"] == pid and f["cat"] == cat)
        # on all the room's boards together, this one included
        ever = {r["pid"]: {"main": r["main"], "bonus": r["n"] - r["main"]} for r in db.execute(
            "SELECT pid, count(*) AS n, sum(cat = 'main') AS main FROM room_found WHERE code = ? GROUP BY pid", (code,))}
        players = db.execute("SELECT pid, name, here, player_id FROM room_players WHERE code = ? ORDER BY pid",
                             (code,)).fetchall()
        return {
            "code": code, "rev": room["rev"], "round": room["round"], "board": room["board"],
            "me": next((p["pid"] for p in players if p["player_id"] == player), None),
            "players": [{"id": p["pid"], "name": p["name"], "here": bool(p["here"]),
                         "main": count(p["pid"], "main"), "bonus": count(p["pid"], "bonus"),
                         "ever": ever.get(p["pid"], {"main": 0, "bonus": 0})} for p in players],
            "online": self._online(db, code),
            "found": [{"w": f["word"], "cat": f["cat"], "by": f["pid"]} for f in found],
        }
