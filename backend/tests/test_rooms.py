"""Shared boards: a room, its code, and one board everyone in it plays.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import time
from unittest import mock

from tests.test_auth import ANON_A, ANON_B, Base  # sets up config first

from app import config, deps, make_boards, room_repo, rooms as rooms_api  # noqa: E402
from app.boards import get_day, room_boards  # noqa: E402

ANON_C = "anon-cccc-3333"


class TestRooms(Base):
    def setUp(self):
        super().setUp()
        rooms_api.create_limit.reset()
        rooms_api.guess_limit.reset()
        rooms_api.live_limit.reset()
        # no boards made in the background: each test says which are ready
        off = mock.patch.object(config, "LIVE_BOARDS", False)
        off.start()
        self.addCleanup(off.stop)
        # A is logged in, so they can open rooms; B and C are guests
        self.account = self.client()
        self.email_login(self.account, "a@example.com")

    def call(self, who, method, path="", body=None, status=200, c=None):
        r = (c or (self.account if who == ANON_A else self.client())).request(method, f"/api/rooms{path}", json=body, headers={"X-Player-Id": who})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def open(self, who=ANON_A, name="דנה"):
        return self.call(who, "POST", "", {"name": name})

    def join(self, code, who=ANON_B, name="יואב", status=200):
        return self.call(who, "POST", f"/{code}/join", {"name": name}, status)

    def send(self, room, who, words, round_=None, status=200):
        return self.call(who, "POST", f"/{room['code']}/found", {"round": round_ or room["round"], "words": words}, status)

    @staticmethod
    def words(room, n, skip=0):
        return list(get_day(room["board"]).board.main)[skip:skip + n]

    def test_boards_are_there_and_not_flooded(self):
        self.assertGreaterEqual(len(room_boards()), 30)
        for i in room_boards():
            b = get_day(i).board
            self.assertEqual(b.date, i)
            self.assertLessEqual(len(b.bonus), 1.7 * len(b.main), i)
        self.assertTrue(self.client().get("/api/days").json()["rooms"])
        public = self.client().get(f"/api/boards/{room_boards()[0]}").json()
        self.assertEqual((public["number"], public["theme"], public["skin"]["name"]), (1, None, "mamad"))

    def test_a_word_found_by_one_is_found_for_all(self):
        room = self.open()
        self.assertRegex(room["code"], r"^[1-9]\d{4}$")
        there = self.join(room["code"])
        self.assertEqual((room["me"], there["me"]), (1, 2))
        self.assertEqual([p["name"] for p in there["players"]], ["דנה", "יואב"])
        a, b = self.words(room, 2)
        self.send(room, ANON_A, [a])
        self.send(room, ANON_B, [a, b, "קשקוש"])
        seen = self.call(ANON_A, "GET", f"/{room['code']}")
        self.assertEqual([(f["w"], f["by"]) for f in seen["found"]], [(a, 1), (b, 2)])
        self.assertEqual([p["main"] for p in seen["players"]], [1, 1])

    def test_a_poll_with_nothing_new_is_short(self):
        room = self.open()
        same = self.call(ANON_A, "GET", f"/{room['code']}?rev={room['rev']}")
        self.assertEqual(same, {"rev": room["rev"], "online": [1]})
        self.join(room["code"])
        self.assertEqual(len(self.call(ANON_A, "GET", f"/{room['code']}?rev={room['rev']}")["players"]), 2)

    def test_player_ids_stay_on_the_server(self):
        room = self.open()
        self.assertNotIn(ANON_A, str(self.join(room["code"])))

    def test_only_those_in_the_room_get_it(self):
        room = self.open()
        for method, path, body in (("GET", "", None), ("POST", "/next", {"round": 1}),
                                   ("POST", "/found", {"round": 1, "words": []})):
            self.assertEqual(self.call(ANON_B, method, f"/{room['code']}{path}", body, 403)["detail"], "not_in_room")

    def test_wrong_codes(self):
        room = self.open()
        other = "99999" if room["code"] != "99999" else "99998"
        self.assertEqual(self.join(other, status=404)["detail"], "no_room")
        self.join("12", status=422)
        with mock.patch.object(rooms_api.guess_limit, "limit", 1):
            self.join(room["code"], status=429)
        self.join(room["code"])

    def test_names(self):
        for bad in ("", "   ", "...", "א" * 21, "‮"):
            self.call(ANON_A, "POST", "", {"name": bad}, 422)
        self.assertEqual(self.open(name="  סבתא‮   רותי ")["players"][0]["name"], "סבתא רותי")

    def test_one_new_board_however_many_ask(self):
        room = self.open()
        self.join(room["code"])
        word = self.words(room, 1)
        self.send(room, ANON_A, word)
        a = self.call(ANON_A, "POST", f"/{room['code']}/next", {"round": 1})
        b = self.call(ANON_B, "POST", f"/{room['code']}/next", {"round": 1})
        self.assertEqual((a["round"], b["round"]), (2, 2))
        self.assertEqual(a["board"], b["board"])
        self.assertNotEqual(a["board"], room["board"])
        self.assertEqual(a["found"], [])
        # a find of the last board that only got through now doesn't land on this one
        self.assertEqual(self.send(room, ANON_B, word, round_=1)["found"], [])

    def test_boards_come_back_only_when_all_were_played(self):
        room = self.open()
        seen = [room["board"]]
        for n in range(1, len(room_boards())):
            seen.append(self.call(ANON_A, "POST", f"/{room['code']}/next", {"round": n})["board"])
        self.assertEqual(sorted(seen), sorted(room_boards()))
        again = self.call(ANON_A, "POST", f"/{room['code']}/next", {"round": len(seen)})["board"]
        self.assertEqual(again, seen[0])

    def test_a_new_room_gets_a_board_its_player_did_not_play(self):
        two = room_boards()[:2]
        with mock.patch.object(rooms_api, "room_boards", lambda: two):
            first = self.open()
            self.send(first, ANON_A, self.words(first, 1))
            for _ in range(8):
                self.assertNotEqual(self.open()["board"], first["board"])

    def test_leaving_and_coming_back(self):
        room = self.open()
        self.join(room["code"])
        word = self.words(room, 1)
        self.send(room, ANON_B, word)
        self.call(ANON_B, "POST", f"/{room['code']}/leave", {})
        self.assertEqual([(p["name"], p["here"], p["main"]) for p in self.call(ANON_A, "GET", f"/{room['code']}")["players"]],
                         [("דנה", True, 0), ("יואב", False, 1)])
        self.call(ANON_B, "GET", f"/{room['code']}", status=403)
        back = self.join(room["code"], name="יואבי")
        self.assertEqual((back["me"], back["players"][1]["name"], back["players"][1]["main"]), (2, "יואבי", 1))

    def test_a_full_room(self):
        with mock.patch.object(room_repo, "MAX_PLAYERS", 2):
            room = self.open()
            self.join(room["code"])
            self.assertEqual(self.join(room["code"], ANON_C, status=409)["detail"], "room_full")
            self.join(room["code"], name="עדיין פה")       # those in it still come back

    def test_offline_players_show_as_away_and_old_rooms_go(self):
        now = room_repo.RoomRepo.now()
        room = self.open()
        with mock.patch.object(room_repo.RoomRepo, "now", staticmethod(lambda: now + 60)):
            self.assertEqual(self.join(room["code"])["online"], [2])
        with mock.patch.object(room_repo.RoomRepo, "now", staticmethod(lambda: now + 60 + room_repo.ROOM_TTL + 1)):
            self.assertEqual(self.join(room["code"], status=404)["detail"], "no_room")
            self.open()
            with deps.rooms()._tx() as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM room_players").fetchone()[0], 1)

    def test_opening_a_room_takes_an_account_and_playing_in_it_does_not(self):
        self.assertEqual(self.call(ANON_B, "POST", "", {"name": "יואב"}, 401)["detail"], "login_required")
        room = self.open()
        self.join(room["code"])
        self.send(room, ANON_B, self.words(room, 1))
        self.assertEqual(self.call(ANON_B, "POST", f"/{room['code']}/next", {"round": 1})["round"], 2)

    def test_a_new_account_keeps_the_guests_place_and_deleting_it_drops_the_name(self):
        room = self.open()
        c = self.client()
        self.call(ANON_B, "POST", f"/{room['code']}/join", {"name": "יואב"}, c=c)
        word = self.words(room, 1)
        self.send(room, ANON_B, word)
        self.email_login(c, "yoav@example.com")
        c.post("/api/auth/claim", json={}, headers={"X-Player-Id": ANON_B})
        self.assertEqual(self.call(ANON_B, "GET", f"/{room['code']}", c=c)["me"], 2)
        c.request("DELETE", "/api/auth/me", json={})
        left = self.call(ANON_A, "GET", f"/{room['code']}")
        self.assertEqual([p["name"] for p in left["players"]], ["דנה"])
        self.assertEqual([f["w"] for f in left["found"]], word)

    def test_logging_in_to_an_account_that_was_there_takes_the_guests_place(self):
        room = self.open()
        a, b = self.words(room, 2)
        self.email_login(self.client(), "yoav@example.com")      # made before, elsewhere
        c = self.client()
        self.call(ANON_B, "POST", f"/{room['code']}/join", {"name": "יואב"}, c=c)
        self.call(ANON_B, "POST", f"/{room['code']}/found", {"round": 1, "words": [a]}, c=c)
        self.email_login(c, "yoav@example.com")
        self.call(ANON_B, "GET", f"/{room['code']}", status=403, c=c)
        back = self.call(ANON_B, "POST", f"/{room['code']}/join", {"name": "יואב"}, c=c)
        self.assertEqual((back["me"], len(back["players"]), back["players"][1]["main"]), (2, 2, 1))
        # the same account, on a phone that was in the room as another guest: one seat, all the finds
        d = self.client()
        self.call(ANON_C, "POST", f"/{room['code']}/join", {"name": "יואב בטלפון"}, c=d)
        self.call(ANON_C, "POST", f"/{room['code']}/found", {"round": 1, "words": [b]}, c=d)
        self.email_login(d, "yoav@example.com")
        both = self.call(ANON_C, "POST", f"/{room['code']}/join", {"name": "יואב"}, c=d)
        self.assertEqual((both["me"], len(both["players"]), both["players"][1]["main"]), (2, 2, 2))

    def test_counts_over_all_the_rooms_boards(self):
        room = self.open()
        self.send(room, ANON_A, self.words(room, 2))
        room = self.call(ANON_A, "POST", f"/{room['code']}/next", {"round": 1})
        odd = list(get_day(room["board"]).board.bonus)[:1]
        me = self.send(room, ANON_A, self.words(room, 1) + odd)["players"][0]
        self.assertEqual((me["main"], me["bonus"], me["ever"]), (1, 1, {"main": 3, "bonus": 1}))

    def test_finds_stay_out_of_personal_progress(self):
        room = self.open()
        self.send(room, ANON_A, self.words(room, 2))
        self.assertEqual(self.client().get("/api/progress", headers={"X-Player-Id": ANON_A}).json(), {})

    # --- boards made live ---

    @staticmethod
    def ready(*numbers):
        """Boards in stock, as make_boards would put them: stored ones under new ids."""
        ids = []
        for n in numbers:
            ids.append(make_boards.new_id())
            deps.rooms().add_stock({**get_day(f"together-{n}").board.to_json(), "date": ids[-1]})
        return ids

    def test_a_room_plays_boards_made_for_it(self):
        a, same, other = self.ready(1, 7, 2)                 # 1 and 7 are 5x5, 2 is a star
        room = self.open()
        self.assertEqual(room["board"], a)
        public = self.client().get(f"/api/boards/{a}").json()
        self.assertEqual((public["date"], public["number"], public["skin"]["name"]), (a, 0, "mamad"))
        word = self.words(room, 1)
        self.assertEqual([f["w"] for f in self.send(room, ANON_A, word)["found"]], word)
        # another shape first, then whatever is left, then the stored ones
        boards = [self.call(ANON_A, "POST", f"/{room['code']}/next", {"round": n})["board"] for n in (1, 2, 3)]
        self.assertEqual(boards[:2], [other, same])
        self.assertIn(boards[2], room_boards())
        self.assertEqual(self.client().get(f"/api/boards/{make_boards.new_id()}").status_code, 404)

    def test_a_room_that_skips_on_and_on_gets_stored_boards(self):
        self.ready(1, 2, 3)
        room = self.open()
        with mock.patch.object(rooms_api.live_limit, "limit", 1):
            boards = [self.call(ANON_A, "POST", f"/{room['code']}/next", {"round": n})["board"] for n in (1, 2)]
        self.assertEqual([b in room_boards() for b in boards], [False, True])
        self.assertEqual(deps.rooms().stock(), 1)

    def test_old_rooms_take_their_boards_with_them(self):
        now = room_repo.RoomRepo.now()
        ids = self.ready(1, 2)
        self.open()
        with mock.patch.object(room_repo.RoomRepo, "now", staticmethod(lambda: now + room_repo.ROOM_TTL + 60)):
            self.open()
        self.assertIsNone(deps.rooms().live_board(ids[0]))
        self.assertIsNotNone(deps.rooms().live_board(ids[1]))

    def test_the_stock_fills_itself(self):
        """The real thing: a process of its own makes them."""
        repo = deps.rooms()
        with mock.patch.object(config, "LIVE_BOARDS", True), mock.patch.object(make_boards, "FULL", 3), \
                mock.patch.object(make_boards, "LOW", 1):
            stock = make_boards.Stock()
            stock.top_up(repo)
            stock.top_up(repo)                               # one run at a time
            end = time.monotonic() + 60
            while stock._running and time.monotonic() < end:
                time.sleep(.05)
            self.assertEqual(repo.stock(), 3)
            stock.top_up(repo)
            self.assertFalse(stock._running)                 # enough are left
        board = get_day(self.open()["board"]).board
        self.assertRegex(board.date, r"^together-x")
        self.assertLessEqual(len(board.bonus), 1.7 * len(board.main))
        self.assertEqual(board.relaxed, [])

    def test_a_run_that_fails_leaves_the_rooms_playing(self):
        with mock.patch.object(config, "LIVE_BOARDS", True), \
                mock.patch.object(make_boards.Stock, "_make", side_effect=OSError("no memory")), \
                self.assertLogs("uvicorn.error", "ERROR"):
            stock = make_boards.Stock()
            stock.top_up(deps.rooms())
            while stock._running:
                time.sleep(.01)
            stock.top_up(deps.rooms())
            self.assertFalse(stock._running)                 # not again right away
        self.assertIn(self.open()["board"], room_boards())

    def test_switched_off(self):
        with mock.patch.object(config, "ROOMS_ON", False):
            self.assertFalse(self.client().get("/api/days").json()["rooms"])
            self.call(ANON_A, "POST", "", {"name": "דנה"}, 404)
