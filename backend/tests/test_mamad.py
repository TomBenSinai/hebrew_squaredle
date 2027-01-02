"""The shelter boards: seven boards on no day, open to everyone, never ranked.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

from unittest import mock

from tests.test_auth import ANON_A, Base, found  # sets up config first

from app import config  # noqa: E402
from app.boards import get_day  # noqa: E402

IDS = [f"mamad-{n}" for n in range(1, 8)]


class TestMamad(Base):
    def test_days_lists_them_in_order(self):
        boards = self.client().get("/api/days").json()["mamad"]
        self.assertEqual([(b["date"], b["number"]) for b in boards], list(zip(IDS, range(1, 8))))
        self.assertEqual({b["theme"] for b in boards}, {"יחד ננצח"})
        self.assertEqual({b["skin"]["name"] for b in boards}, {"mamad"})

    def test_each_is_open_without_login(self):
        for i in IDS:
            self.assertEqual(self.client().get(f"/api/boards/{i}").json()["date"], i)

    def test_bonus_words_do_not_flood_them(self):
        for i in IDS:
            board = get_day(i).board
            self.assertLessEqual(len(board.bonus), 1.7 * len(board.main), i)

    def test_progress_saves_but_is_not_ranked(self):
        c, words = self.client(), list(get_day(IDS[0]).board.main)[:2]
        r = c.put(f"/api/progress/{IDS[0]}", json={"found": found(words), "rot": 1}, headers={"X-Player-Id": ANON_A})
        self.assertEqual([f["w"] for f in r.json()["found"]], words)
        self.assertEqual(list(c.get("/api/progress", headers={"X-Player-Id": ANON_A}).json()), [IDS[0]])
        self.assertIsNone(c.get(f"/api/leaderboard/{IDS[0]}", headers={"X-Player-Id": ANON_A}).json()["day"]["me"])

    def test_switched_off_they_leave_the_list_but_still_save(self):
        with mock.patch.object(config, "MAMAD_ON", False):
            self.assertEqual(self.client().get("/api/days").json()["mamad"], [])
            self.assertEqual(self.client().get(f"/api/boards/{IDS[0]}").status_code, 200)

    def test_unknown_ones_are_404(self):
        for gone in ("mamad-0", "mamad-8", "mamad-01", "mamad-..", "mamad-"):
            self.assertEqual(self.client().get(f"/api/boards/{gone}").status_code, 404, gone)
