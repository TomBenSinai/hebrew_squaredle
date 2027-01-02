"""Achievements shown beside a name on the leaderboard (frontend/src/features/Award.tsx
draws and explains them).

"words", מילה טובה: the admin thanked them for a word they reported (admin.py); its
card says which words (`helped`).

"hanukkah", שמונה נרות: every Hanukkah board solved (all its main words). A board counts whenever it was solved, on
its day or from the archive later, so a missed day can still be made up.

The Hanukkah boards are the days whose theme wears the "hanukkah" skin
(themes/hanukkah*.json), so next year's count without a change here.
"""

from __future__ import annotations

from . import config
from .boards import MINI, BoardNotFound, all_dates, get_day, load_day, with_final
from .deps import repo

HANUKKAH = "hanukkah"
WORDS = "words"


def skin_dates(skin: str) -> list[str]:
    """Every stored board (future ones too) whose skin is `skin`, oldest first."""
    return [d for d in all_dates() if (load_day(d).skin or {}).get("name") == skin]


def solved(players: list[str], dates: list[str]) -> dict[str, set[str]]:
    """For each player, which of `dates` they found every main word of."""
    totals = {d: len(load_day(d).board.main) for d in dates}
    out: dict[str, set[str]] = {p: set() for p in players}
    for p, days in repo().found_on(players, dates).items():
        out[p] = {d for d, found in days.items()
                  if len({f["w"] for f in found if f.get("cat") == "main"}) >= totals[d]}
    return out


def hanukkah_years(dates: list[str]) -> dict[str, list[str]]:
    """The Hanukkah boards by year: the badge is for one Hanukkah's eight."""
    years: dict[str, list[str]] = {}
    for d in dates:
        years.setdefault(d[:4], []).append(d)
    return years


def badges(players: list[str]) -> dict[str, list[str]]:
    """player -> the badges they hold, e.g. ["hanukkah"] (players with none left out)."""
    out: dict[str, list[str]] = {}
    for days in hanukkah_years(skin_dates(HANUKKAH)).values():
        if len(days) < 8:
            continue
        for p, done in solved(players, days).items():
            if done >= set(days) and HANUKKAH not in out.get(p, []):
                out.setdefault(p, []).append(HANUKKAH)
    thanked = repo().thanked()
    for p in players:
        if p in thanked:
            out.setdefault(p, []).append(WORDS)
    return out


def helped() -> dict[str, dict[str, list[str]]]:
    """player -> the words they were thanked for, by what they said of them: {"missing":
    [...], "odd": [...]}. A word on today's board waits for tomorrow: everyone sees this."""
    today = set()
    for board_id in (config.today(), MINI + config.today()):
        try:
            today |= get_day(board_id).index.keys()
        except BoardNotFound:
            pass
    out: dict[str, dict[str, list[str]]] = {}
    for p, words in repo().thanked().items():
        for word, kind in words:
            if word not in today:
                out.setdefault(p, {}).setdefault(kind, []).append(with_final(word))
    return out
