"""שמונה נרות: every Hanukkah board solved.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from tests.test_auth import ANON_A, ANON_B, Base  # sets up config first

from app import achievements, config, deps, leaderboard  # noqa: E402

HANUKKAH = [f"2026-12-{d:02d}" for d in range(5, 13)]
REPO_BOARDS = config.REPO_ROOT / "boards" / "daily"


class TestEightCandles(Base):
    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for d in [*HANUKKAH, "2026-09-03"]:
            shutil.copy(REPO_BOARDS / f"{d}.json", Path(tmp.name) / f"{d}.json")
        patcher = mock.patch.object(config, "BOARDS_DIR", Path(tmp.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.main = {d: list(json.loads((REPO_BOARDS / f"{d}.json").read_text(encoding="utf-8"))["main"])
                     for d in HANUKKAH}

    def solve(self, player: str, dates: list[str], short: int = 0):
        for d in dates:
            words = self.main[d][: len(self.main[d]) - short]
            deps.repo().put(player, d, [{"w": w, "cat": "main"} for w in words], 0)

    def test_the_hanukkah_days_come_from_the_skin(self):
        self.assertEqual(achievements.skin_dates("hanukkah"), HANUKKAH)

    def test_all_eight_solved_earns_it(self):
        self.solve(ANON_A, HANUKKAH)
        self.solve(ANON_B, HANUKKAH[:7])
        self.assertEqual(achievements.badges([ANON_A, ANON_B]), {ANON_A: ["hanukkah"]})

    def test_a_board_not_quite_solved_doesnt_count(self):
        self.solve(ANON_A, HANUKKAH[:7])
        self.solve(ANON_A, HANUKKAH[7:], short=1)
        self.assertEqual(achievements.badges([ANON_A]), {})

    def test_the_leaderboard_shows_it_beside_the_name(self):
        self.solve("user:7", HANUKKAH)
        listed = {7: {"name": "מכבי", "picture": None}, 8: {"name": "יהודית", "picture": None}}
        with mock.patch.object(deps.accounts(), "listed", lambda: listed):
            got = leaderboard._listed()
        self.assertEqual((got["user:7"]["badges"], got["user:8"]["badges"]), (["hanukkah"], []))
