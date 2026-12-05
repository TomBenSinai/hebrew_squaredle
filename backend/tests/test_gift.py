"""Hanukkah's דמי חנוכה: one free main word per player and board.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from unittest import mock

from tests.test_auth import ANON_A, ANON_B, Base  # sets up config first

from app import config, deps  # noqa: E402
from app.boards import get_day  # noqa: E402

GIFT_DAY = "2026-09-08"        # a copy of Hanukkah's first board, filed under a playable date
PLAIN_DAY = "2026-09-03"
REPO_BOARDS = config.REPO_ROOT / "boards" / "daily"


class TestGift(Base):
    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for src, day in (("2026-12-05", GIFT_DAY), (PLAIN_DAY, PLAIN_DAY)):
            board = json.loads((REPO_BOARDS / f"{src}.json").read_text(encoding="utf-8"))
            board["date"] = day
            (Path(tmp.name) / f"{day}.json").write_text(json.dumps(board, ensure_ascii=False), encoding="utf-8")
        patcher = mock.patch.object(config, "BOARDS_DIR", Path(tmp.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.day = get_day(GIFT_DAY)
        self.main = list(self.day.board.main)

    def ask(self, anon: str = ANON_A, date: str = GIFT_DAY, **body):
        return self.client().post(f"/api/boards/{date}/gift", json=body, headers={"X-Player-Id": anon})

    def test_the_board_says_whether_it_gives_one(self):
        c = self.client()
        self.assertTrue(c.get(f"/api/boards/{GIFT_DAY}").json()["gift"])
        self.assertFalse(c.get(f"/api/boards/{PLAIN_DAY}").json()["gift"])
        self.assertEqual(self.ask(date=PLAIN_DAY).status_code, 404)

    def test_a_random_word_not_yet_found_once_a_day(self):
        found = self.main[:-3]
        r = self.ask(found=found)
        self.assertEqual(r.status_code, 200, r.text)
        first = r.json()
        self.assertEqual(first["status"], "main")
        self.assertIn(first["word"], self.main[-3:])
        self.assertFalse(first["again"])
        # asked again (another device, a reload): the same word, not a second one
        again = self.ask(found=self.main[:5]).json()
        self.assertEqual((again["word"], again["again"]), (first["word"], True))
        # each player has their own
        self.assertFalse(self.ask(ANON_B).json()["again"])

    def test_nothing_left_to_give(self):
        self.assertEqual(self.ask(found=self.main).status_code, 409)

    def test_a_chosen_slot_needs_the_reveal_hint(self):
        word = self.main[-1]
        slot = next(r for r in self.day.live_cells(self.main[:-1])["reveals"])
        self.assertEqual(self.ask(found=self.main[:-1], n=slot["n"], at=slot["at"]).json()["word"], word)
        # with too little found the slots aren't shown, so none can be picked
        r = self.ask(ANON_B, found=self.main[:1], n=slot["n"], at=slot["at"])
        self.assertEqual((r.status_code, r.json()["detail"]), (409, "no_slots"))

    def test_every_slot_names_its_own_word(self):
        found = self.main[: len(self.main) * 2 // 3]
        missing = set(self.main) - set(found)
        reveals = self.day.live_cells(found)["reveals"]
        self.assertEqual({self.day.slot_word(r["n"], r["at"]) for r in reveals}, missing)

    def test_a_found_word_cant_be_picked(self):
        found = self.main[:-1]
        slot = self.day.live_cells(found)["reveals"][0]
        r = self.ask(found=self.main, n=slot["n"], at=slot["at"])
        self.assertEqual(r.status_code, 409)

    def test_logging_in_keeps_the_gift(self):
        word = self.ask(found=self.main[:-2]).json()["word"]
        repo = deps.repo()
        repo.move(ANON_A, "user:1", lambda date, src, dst: src)
        self.assertEqual(repo.gift("user:1", GIFT_DAY), word)
        self.assertIsNone(repo.gift(ANON_A, GIFT_DAY))
