"""New boards for the rooms, made while they play.

    python -m app.make_boards 5        # five boards, a line of JSON each

Making a board is pure computation, half a second or more of it on the server, and would
hold up every other request. So it runs here, in a process of its own at low priority,
and ahead of time: `Stock` keeps some boards ready in the database (room_repo.py), a room
takes one at once, and when few are left this is started to make more. It ends when it's
done, so the word lists don't stay in memory.

They're made by the rules of themes/together.json, as the stored pack is; a room gets one
of that pack only if the stock ran out.
"""

from __future__ import annotations

import json
import logging
import os
import random
import secrets
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import config

log = logging.getLogger("uvicorn.error")

PACK = "together"
FULL = 24                 # boards kept ready
LOW = 16                  # this few left: make more
TRIES = 20                # seeds for one board before going on to another shape
RETRY = 60                # seconds to wait after a run that failed
# a run that takes this long is stuck
TIMEOUT = 300


def new_id() -> str:
    """"together-x" and a random tail: no one can ask for a board they weren't given."""
    return f"{PACK}-x{secrets.token_hex(6)}"


def make(count: int):
    """`count` boards, each of a shape picked from the theme's list."""
    from generate_days import load_pack, pack_board
    from wordgame import Lexicon
    lex = Lexicon.load(str(config.WORDS_DIR))
    raw = load_pack(PACK)
    made = failed = 0
    while made < count and failed < count + 5:
        seeds = (secrets.randbits(63) for _ in range(TRIES))
        board, _ = pack_board(PACK, raw, random.choice(raw["boards"]), lex, new_id(), seeds)
        # nobody looks a live board over, so one that needed looser rules isn't kept
        if board is None or board.relaxed:
            failed += 1
            continue
        made += 1
        yield board


class Stock:
    """Keeps the database's ready boards topped up, one run at a time."""

    def __init__(self):
        self._lock = threading.Lock()
        self._running = False
        self._not_before = 0.0

    def top_up(self, repo) -> None:
        """Start making boards if few are left. Returns at once."""
        if not config.LIVE_BOARDS or repo.stock() > LOW:
            return
        with self._lock:
            if self._running or time.monotonic() < self._not_before:
                return
            self._running = True
        threading.Thread(target=self._run, args=(repo,), daemon=True, name="make-boards").start()

    def _run(self, repo) -> None:
        try:
            while (missing := FULL - repo.stock()) > 0:
                if not self._make(repo, missing):
                    raise RuntimeError("no boards came")
        except Exception as e:                       # rooms play the stored pack meanwhile
            log.error("could not make boards for rooms: %s", e)
            self._not_before = time.monotonic() + RETRY
        finally:
            with self._lock:
                self._running = False

    @staticmethod
    def _make(repo, count: int) -> int:
        env = {**os.environ, "PYTHONPATH": str(config.REPO_ROOT)}
        proc = subprocess.Popen([sys.executable, "-m", "app.make_boards", str(count)], stdout=subprocess.PIPE,
                                text=True, encoding="utf-8", env=env, cwd=Path(__file__).resolve().parents[1])
        stuck = threading.Timer(TIMEOUT, proc.kill)
        stuck.start()
        try:
            made = 0
            for line in proc.stdout:                 # each is ready to play as soon as it comes
                repo.add_stock(json.loads(line))
                made += 1
            return made
        finally:
            stuck.cancel()
            proc.kill()                              # does nothing to one that ended
            proc.wait()
            proc.stdout.close()


stock = Stock()


if __name__ == "__main__":
    os.nice(10)
    for b in make(int(sys.argv[1])):
        print(json.dumps(b.to_json(), ensure_ascii=False), flush=True)
