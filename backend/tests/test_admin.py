"""The admin panel: who may see it, and that it counts right. From backend/:

    python -m unittest tests.test_admin -v
"""

from __future__ import annotations

import tempfile
from pathlib import Path
from unittest import mock

from app import admin, config, geo, main as api, progress
from app.boards import get_day
from app.deps import repo

from wordgame import normalize

from tests.test_auth import ANON_A, ANON_B, words
from tests.test_leaderboard import D1, D2, D3, LeaderboardBase

BOSS = "boss@example.com"


class AdminBase(LeaderboardBase):
    def setUp(self):
        super().setUp()
        patcher = mock.patch.object(config, "ADMIN_EMAIL", BOSS)
        patcher.start()
        self.addCleanup(patcher.stop)

    def stats(self, **q) -> dict:
        r = self.boss.get("/api/admin/stats", params=q)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def day(self, date: str) -> dict:
        r = self.boss.get(f"/api/admin/day/{date}")
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()


class TestAccess(AdminBase):
    def test_only_the_admin_gets_in(self):
        boss, other, guest = self.player("Boss@Example.com", None), self.player("a@example.com", "boss"), self.client()
        for path in ("/api/admin/stats", f"/api/admin/day/{D1}"):
            self.assertEqual([c.get(path).status_code for c in (boss, other, guest)], [200, 404, 404])
        self.assertTrue(boss.get("/api/auth/me").json()["user"]["admin"])
        self.assertNotIn("admin", other.get("/api/auth/me").json()["user"])

    def test_an_unverified_google_email_is_not_the_admin(self):
        c = self.client()
        self.google_callback(c, *self.google_start(c), email=BOSS, email_verified=False)
        self.assertIsNotNone(c.get("/api/auth/me").json()["user"])
        self.assertEqual(c.get("/api/admin/stats").status_code, 404)

    def test_no_admin_email_means_no_admin(self):
        c = self.client()
        self.google_callback(c, *self.google_start(c), email=BOSS, email_verified=False)
        with mock.patch.object(config, "ADMIN_EMAIL", ""):
            self.assertEqual(c.get("/api/admin/stats").status_code, 404)

    def test_future_boards_stay_hidden(self):
        boss = self.player(BOSS, None)
        self.assertEqual(boss.get(f"/api/admin/day/{D2}").status_code, 404)


class TestNumbers(AdminBase):
    def setUp(self):
        super().setUp()
        self.boss = self.player(BOSS, None)

    def test_empty(self):
        s = self.stats()
        self.assertEqual([r["players"] for r in s["series"]], [0])
        self.assertIsNone(s["series"][0]["avgShare"])
        self.assertEqual(self.day(D1)["players"], 0)
        self.assertEqual(self.stats(mini=True)["active"]["week"]["players"], 0)

    def test_days_archive_play_and_retention(self):
        a = self.player("a@example.com", "alef")
        self.put(a, D1, words(D1, 3))
        self.today = D2
        self.put(a, D2, words(D2, 999))
        self.put(self.client(), D2, words(D2, 2), ANON_A)     # new on D2, back on D3
        self.put(self.client(), D2, words(D2, 1), ANON_B)     # new on D2, never back
        self.put(self.client(), D2, [], "anon-cccc-3333")     # only opened it
        self.today = D3
        self.put(self.client(), D3, words(D3, 1), ANON_A)
        self.put(self.client(), D2, words(D2, 1), "anon-dddd-4444")   # from the archive
        s = self.stats()
        self.assertEqual([(r["users"], r["guests"], r["newPlayers"], r["done"], r["later"]) for r in s["series"]],
                         [(1, 0, 1, 0, None), (1, 2, 2, 1, 1), (0, 1, 0, 0, None)])
        self.assertEqual(s["active"]["week"], {"players": 3, "users": 1})
        self.assertEqual(s["crowd"], [{"user": False, "share": round(1 / len(words(D3, 999)), 4)}])
        # D3 isn't over, so it's too soon to say who came back on it
        self.assertEqual(s["retention"]["day"], {"of": 0, "back": 0})
        self.today = "2026-09-06"
        self.assertEqual(self.stats()["retention"]["day"], {"of": 2, "back": 1})
        self.assertEqual((s["accounts"]["total"], s["accounts"]["listed"], s["accounts"]["active"]), (2, 1, 1))

    def test_one_day(self):
        main, bonus = words(D1, 999), list(get_day(D1).board.bonus)
        a = self.player("a@example.com", "alef")
        self.put(a, D1, [main[1], *main])
        self.put(self.client(), D1, [main[1], bonus[0]], ANON_A)
        repo().give(ANON_B, D1, main[2])
        self.put(self.client(), D1, [main[2], main[1]], ANON_B)
        d = self.day(D1)
        found = {r["w"]: r["found"] for r in d["main"]}
        self.assertEqual((found[main[0]], found[main[1]]), (1, 3))
        self.assertEqual(found[main[2]], 1)                   # ANON_B was given it
        self.assertEqual(d["main"][0], {"w": main[1], "found": 3})
        self.assertEqual(d["firstWords"], [{"w": main[1], "found": 3}])
        self.assertEqual(d["bonus"], [{"w": bonus[0], "found": 1}])
        self.assertEqual((d["spread"][0], d["spread"][10], sum(d["spread"])), (2, 1, 3))
        self.assertEqual((d["finishedOnDay"], d["firstFinish"]["name"]), (1, "alef"))
        self.assertFalse(d["solved"])
        self.put(self.boss, D1, main)
        self.assertTrue(self.day(D1)["solved"])

    def test_standout_words_leave_today_out(self):
        main, bonus = words(D1, 999), list(get_day(D1).board.bonus)
        self.put(self.client(), D1, [main[0], bonus[0]], ANON_A)
        self.put(self.client(), D1, [main[0], main[1]], ANON_B)
        with mock.patch.object(admin, "MIN_SEEN", 2):
            self.assertEqual(self.stats()["words"], {"most": [], "hardest": [], "bonus": []})
            self.today = D2
            w = self.stats()["words"]
        self.assertEqual(w["most"][0], {"w": main[0], "found": 2, "seen": 2})
        self.assertEqual(w["hardest"][0]["found"], 0)
        self.assertEqual(w["bonus"], [{"w": bonus[0], "found": 1, "seen": 2}])

    def test_wrong_guesses_are_counted_without_the_player(self):
        d = get_day(D1)
        paths = lambda: ([a, b, c, e] for a in range(len(d.board.grid)) for b in d.nbrs[a] for c in d.nbrs[b]
                         for e in d.nbrs[c] if len({a, b, c, e}) == 4)
        wrong = [p for p in paths() if d.missed(p)][:2]
        right = next((p for p in paths() if d.check_path(p)["status"] == "main"), [0])
        send = lambda ps: self.client().post(f"/api/boards/{D1}/misses", json={"paths": ps}).status_code
        self.assertEqual(send([wrong[0], wrong[0], right, [0, 0, 0, 0], [0], [999] * 4]), 200)
        self.assertEqual(send(wrong), 200)
        self.assertEqual(send([wrong[0]] * 41), 422)
        got = self.day(D1)["misses"]
        self.assertEqual([(m["tries"], m["boards"]) for m in got], [(2, 1), (1, 1)])
        self.assertEqual(self.stats()["misses"], got)
        with mock.patch.object(progress, "MAX_MISSES", 2):
            repo().add_misses(D1, {"אבגד", normalize(got[1]["w"])})
        self.assertEqual([m["tries"] for m in self.day(D1)["misses"]], [2, 2])

    def test_reports(self):
        d = get_day(D1)
        wrong = next(p for a in range(len(d.board.grid)) for b in d.nbrs[a] for c in d.nbrs[b] for e in d.nbrs[c]
                     if len(p := [a, b, c, e]) == len(set(p)) and d.missed(p))
        main, bonus = list(d.board.main)[0], list(d.board.bonus)[0]
        send = lambda **body: self.client().post(f"/api/boards/{D1}/reports", json=body).status_code
        self.assertEqual([send(path=wrong), send(path=wrong), send(word=main), send(word=bonus), send(word=bonus)],
                         [200] * 5)
        # nothing to report: no word, both, a word the board lacks, a swipe that's no word
        self.assertEqual([send(), send(path=wrong, word=main), send(word="אבגדהו"), send(path=[0])], [422] * 4)
        r = self.stats()["reports"]
        self.assertEqual([(m["tries"], m["boards"]) for m in r["missing"]], [(2, 1)])
        self.assertEqual(normalize(r["missing"][0]["w"]), d.missed(wrong))
        self.assertEqual(r["odd"], [])                        # today's words stay covered
        self.today = D2
        odd = self.stats()["reports"]["odd"]
        self.assertEqual([(normalize(o["w"]), o["tries"], o["main"]) for o in odd],
                         [(normalize(bonus), 2, False), (normalize(main), 1, True)])
        self.assertEqual(self.stats(mini=True)["reports"], {"missing": [], "odd": []})
        # an old board's report shows by the day it was sent, not the board's
        self.today = "2026-12-20"
        self.assertEqual(self.stats(days=7)["reports"]["odd"], [])
        self.assertEqual(send(word=main), 200)
        self.assertEqual([o["tries"] for o in self.stats(days=7)["reports"]["odd"]], [2])

    def test_candidates(self):
        """A real word the game lacks shows once enough of those who had it tried it, until it's answered."""
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(config, "WORDS_DIR", Path(tmp)), \
                mock.patch.object(admin, "MIN_TRIED", 2):
            Path(tmp, "unlisted.tsv").write_text("אבגד\tאבגד\t2.50\tused\nאבגה\tאבגה\t0.00\trare\n"
                                                 "אבגמ\tאבגם\t0.00\trare\n", encoding="utf-8")
            accepted = Path(tmp, "player_words.txt")
            accepted.write_text("# note\n", encoding="utf-8")
            self.put(self.client(), D1, words(D1, 1))
            for ws in ({"אבגד", "אבגה", "גדהו"}, {"אבגד", "אבגמ", "גדהו"}, {"אבגד", "אבגמ"}):
                repo().add_misses(D1, ws)
            self.assertEqual(self.stats()["candidates"], [])          # today's board stays covered
            self.today = D2
            got = lambda: [(c["w"], c["tries"], c["rare"]) for c in self.stats()["candidates"]]
            self.assertEqual(got(), [("אבגד", 3, False), ("אבגם", 2, True)])
            # tried by too few of those who had it
            with mock.patch.object(admin, "_finds", lambda ids: {i: dict.fromkeys(range(10), []) for i in ids}):
                self.assertEqual(got(), [("אבגד", 3, False)])
            say = lambda c, words, choice: c.post("/api/admin/words", json={"words": words, "choice": choice}).status_code
            self.assertEqual(say(self.client(), ["אבגד"], "main"), 404)
            self.assertEqual(say(self.boss, ["אבגד"], "maybe"), 422)
            self.assertEqual([say(self.boss, ["אבגד"], "main"), say(self.boss, ["אבגם"], "no")], [200, 200])
            self.assertEqual(got(), [])
            self.assertEqual(self.stats()["accepted"], [{"w": "אבגד", "choice": "main"}])
            self.assertEqual(say(self.boss, ["אבגם"], None), 200)
            self.assertEqual(got(), [("אבגם", 2, True)])
            accepted.write_text("אבגד main\n", encoding="utf-8")      # it made the game
            self.assertEqual(self.stats()["accepted"], [])

    def test_report_notes(self):
        w = list(get_day(D1).board.main)[0]
        send = lambda note: self.client().post(f"/api/boards/{D1}/reports", json={"word": w, "note": note}).status_code
        with mock.patch.object(progress, "MAX_NOTES", 2):
            self.assertEqual([send(n) for n in ("  לא\n מילה ", "   ", "גסה", "אחת יותר מדי")], [200] * 4)
        self.assertEqual(send("א" * 201), 422)
        self.today = D2
        row = self.stats()["reports"]["odd"][0]
        self.assertEqual((row["tries"], row["notes"]), (4, ["גסה", "לא מילה"]))

    def test_thanks(self):
        w = list(get_day(D1).board.main)[0]
        send = lambda c, **b: self.assertEqual(c.post(f"/api/boards/{D1}/reports", json={"word": w, **b}).status_code, 200)
        a, b = self.player("a@example.com", "alef"), self.player("b@example.com", "bet")
        send(a, thank=True)
        send(b)                                               # chose not to be known
        send(self.client(), thank=True)                       # a guest can't be
        for c in (a, b):
            self.put(c, D1, words(D1, 1))
        badges = lambda: {r["name"]: r["badges"] for r in self.board(a)["day"]["top"]}
        thanks = lambda c: c.get("/api/auth/me").json()["user"].get("thanks", [])
        self.assertEqual((badges(), thanks(a)), ({"alef": [], "bet": []}, []))
        by = lambda: self.stats()["reports"]["odd"][0]["by"]
        self.today = D2
        self.assertEqual(by(), [{"name": "alef", "email": "a@example.com", "thanked": False}])
        say = lambda c: c.post("/api/admin/thank", json={"word": w, "kind": "odd"})
        self.assertEqual(say(a).status_code, 404)             # only the admin's thanks count
        self.assertEqual([say(self.boss).json()["thanked"] for _ in range(2)], [1, 0])
        self.today = D1
        self.assertEqual((badges(), thanks(a), thanks(b)), ({"alef": ["words"], "bet": []}, [w], []))
        helped = lambda: {r["name"]: r.get("helped") for r in self.board(a)["streaks"]["top"]}
        self.assertEqual(helped(), {"alef": None, "bet": None})     # it's on today's board
        self.today = D2
        self.assertEqual(helped(), {"alef": {"odd": [w]}, "bet": None})
        self.today = D1
        self.assertEqual(a.post("/api/auth/thanks/seen", json={"words": [w]}).status_code, 200)
        self.assertEqual((badges()["alef"], thanks(a)), (["words"], []))
        a.request("DELETE", "/api/auth/me", json={})
        self.today = D2
        self.assertEqual(by(), [])
        self.assertEqual(repo().thanked(), {})

    def test_reports_are_limited(self):
        d = get_day(D1)
        send = lambda w: self.client().post(f"/api/boards/{D1}/reports", json={"word": w}).status_code
        with mock.patch.object(progress, "MAX_REPORTS", 1):
            self.assertEqual([send(w) for w in list(d.board.main)[:2]], [200, 200])
        self.today = D2
        self.assertEqual(len(self.stats()["reports"]["odd"]), 1)
        with mock.patch.object(api.report_limit, "limit", 0):
            self.assertEqual(send(list(d.board.main)[0]), 429)

    def test_places_count_each_player_once_a_day(self):
        with mock.patch.object(geo, "place", lambda ip: "IL/Haifa"):
            c = self.client()
            self.put(c, D1, [], ANON_A)                       # opened it, found nothing
            self.assertEqual(self.stats()["places"], [])
            self.put(c, D1, words(D1, 1), ANON_A)
            self.put(c, D1, words(D1, 3), ANON_A)
            self.put(c, D1, words(D1, 1), ANON_B)
            self.today = D2
            self.put(c, D1, words(D1, 1), "anon-cccc-3333")   # the archive doesn't count
        self.assertEqual(self.stats()["places"], [{"place": "IL/Haifa", "n": 2}])

    def test_place_of_an_address(self):
        self.assertEqual([geo.place(a) for a in ("8.8.8.8", "10.0.0.1", "::1", "testclient", None)],
                         ["US", "", "", "", ""])
