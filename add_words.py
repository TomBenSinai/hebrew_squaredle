#!/usr/bin/env python3
"""
Add the words of data/player_words.txt to boards already made, from tomorrow on,
wherever their letters spell them. The letters and the other words stay as they are,
and a board takes no more bonus words than the cap allows. Dry run unless --write.

    RIBUON_BOARDS_DIR=../ribuon-boards python add_words.py [--start YYYY-MM-DD] [--write]
"""

from __future__ import annotations

import argparse
import json
import os
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from wordgame import Board, neighbors, normalize, save_board

HERE = Path(__file__).parent
MAX_BONUS_RATIO, MINI_MAX_BONUS = 1.7, 30        # CLAUDE.md, "Ground rules"


def find_path(grid: list[str], nbrs, key: str) -> list[int] | None:
    def extend(path: list[int]) -> list[int] | None:
        if len(path) == len(key):
            return path
        for c in nbrs[path[-1]] if path else range(len(grid)):
            if c not in path and grid[c] == key[len(path)] and (full := extend(path + [c])):
                return full
        return None
    return extend([])


def add_words(board: Board, words: dict[str, str], mini: bool) -> list[str]:
    """Put on `board` the `words` (spelling -> main/bonus) it spells and lacks; which they were.
    Bonus words stop, in the order given, where the board would have too many."""
    have = {normalize(w) for w in (*board.main, *board.bonus)}
    nbrs = neighbors(board.shape)
    new = {w: tuple(p) for w in words if normalize(w) not in have
           and (p := find_path(board.grid, nbrs, normalize(w)))}
    board.main = {**board.main, **{w: p for w, p in new.items() if words[w] == "main"}}
    room = int(MINI_MAX_BONUS if mini else MAX_BONUS_RATIO * len(board.main)) - len(board.bonus)
    bonus = [w for w in new if words[w] == "bonus"][:max(0, room)]
    board.bonus = {**board.bonus, **{w: new[w] for w in bonus}}
    return [w for w in new if words[w] == "main" or w in bonus]


def main() -> None:
    today = datetime.now(ZoneInfo("Asia/Jerusalem")).date()     # a board goes live at midnight there
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--start", type=date.fromisoformat, default=today + timedelta(days=1))
    p.add_argument("--write", action="store_true")
    a = p.parse_args()
    if a.start <= today:
        p.error("only boards of future days may change")
    lines = (HERE / "data" / "player_words.txt").read_text(encoding="utf-8").splitlines()
    words = dict(line.split() for line in lines if line.strip() and not line.startswith("#"))
    root = Path(os.environ.get("RIBUON_BOARDS_DIR") or HERE / "boards")
    changed = 0
    for kind in ("daily", "mini"):
        for f in sorted((root / kind).glob("*.json")):
            if f.stem < a.start.isoformat():
                continue
            board = Board.from_json(json.loads(f.read_text(encoding="utf-8")))
            if added := add_words(board, words, kind == "mini"):
                changed += 1
                print(f"{kind} {f.stem}: +{len(added)}, now {len(board.main)} main, {len(board.bonus)} bonus")
                if a.write:
                    save_board(board, f)
    print(f"{changed} boards {'changed' if a.write else 'would change'}")


if __name__ == "__main__":
    main()
