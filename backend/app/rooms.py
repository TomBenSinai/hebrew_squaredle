"""A shared board: whoever is in the shelter plays one board together.

One player opens a room and gets a five-digit code; the rest type it in. Everyone
swipes on their own phone, and a word any of them finds is found for all.

  POST /api/rooms                 {name} -> opens a room, and the room; logged-in players only
  POST /api/rooms/{code}/join     {name} -> the room; again: comes back, or changes the name
  GET  /api/rooms/{code}?rev=     the room, or just {rev, online} when `rev` is still the latest
  POST /api/rooms/{code}/found    {round, words} -> the room, with them in it
  POST /api/rooms/{code}/next     {round} -> the room on a new board
  POST /api/rooms/{code}/leave

Playing in one needs no login; opening one does (401 login_required). A guest who logs
in keeps their seat: joining again under the account takes it over, finds and all.

404 no_room, 403 not_in_room (join first) or left (they left it, maybe on another device),
409 room_full, 503 no_boards (none is ready yet). Clients poll: reception in a
shelter comes and goes, and a request every few seconds survives that where a held
connection doesn't.

The boards are made while they play (make_boards.py), so no two rooms share one and none
comes back; "together-<n>" (generate_days.py --pack together) are there for when none is
ready. Like the shelter boards they belong to no day and never reach the leaderboard, and a room's finds stay
in the room: no one's own progress changes.
"""

from __future__ import annotations

import unicodedata

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field

from . import config
from .auth import RateLimit
from .boards import get_day, room_boards
from .deps import anon_player, current_player, current_user, rooms
from .make_boards import stock
from .room_repo import LeftRoom, NoBoards, NoRoom, NotInRoom, RoomFull

MAX_NAME = 20

# by address, in memory. A whole shelter can share one, so they only stop a flood;
# only wrong codes count towards `guess_limit`, so joining never uses it up.
create_limit = RateLimit(60, 3600)
guess_limit = RateLimit(60, 3600)
# by room: past it a room still moves on, to stored boards. Nobody plays this many, and
# each live one costs the server work.
live_limit = RateLimit(40, 3600)


def rooms_on() -> bool:
    return config.ROOMS_ON and (config.LIVE_BOARDS or bool(room_boards()))


def _switched_on() -> None:
    if not rooms_on():
        raise HTTPException(404, "rooms_off")


router = APIRouter(prefix="/api/rooms", tags=["rooms"], dependencies=[Depends(_switched_on)])

Code = Path(pattern=r"^\d{5}$")


class NameIn(BaseModel):
    name: str = Field(max_length=100)


class FoundIn(BaseModel):
    round: int = Field(ge=1)
    words: list[str] = Field(max_length=500)


class RoundIn(BaseModel):
    round: int = Field(ge=1)


def _name(raw: str) -> str:
    """Any name with something to read in it. Control and direction marks go: one
    of those could turn the whole list of names around."""
    text = "".join(ch for ch in unicodedata.normalize("NFC", raw) if unicodedata.category(ch)[0] != "C" or ch == "\t")
    name = " ".join(text.split())
    if not (1 <= len(name) <= MAX_NAME and any(ch.isalnum() for ch in name)):
        raise HTTPException(422, "bad_name")
    return name


def _address(request: Request) -> str:
    return request.client.host if request.client else "?"


def _ask(fn, *args):
    try:
        return fn(*args)
    except NoRoom:
        raise HTTPException(404, "no_room")
    except LeftRoom:
        raise HTTPException(403, "left")
    except NotInRoom:
        raise HTTPException(403, "not_in_room")
    except RoomFull:
        raise HTTPException(409, "room_full")
    except NoBoards:
        stock.top_up(rooms())
        raise HTTPException(503, "no_boards")


@router.post("")
def create(body: NameIn, request: Request, player: str = Depends(current_player),
           user: dict | None = Depends(current_user)):
    if user is None:
        raise HTTPException(401, "login_required")
    name = _name(body.name)
    if not create_limit.hit(_address(request)):
        raise HTTPException(429, "too_many")
    room = _ask(rooms().create, player, name, room_boards(), config.LIVE_BOARDS)
    stock.top_up(rooms())
    return room


@router.post("/{code}/join")
def join(body: NameIn, request: Request, code: str = Code, player: str = Depends(current_player),
         user: dict | None = Depends(current_user), x_player_id: str | None = Header(default=None)):
    name = _name(body.name)
    # logged in: this browser may have been in the room before, as a guest
    guest = anon_player(x_player_id) if user and x_player_id else None
    if guess_limit.full(_address(request)):
        raise HTTPException(429, "too_many")
    try:
        return _ask(rooms().join, code, player, name, guest)
    except HTTPException as e:
        if e.status_code == 404:
            guess_limit.hit(_address(request))
        raise


@router.get("/{code}")
def room(code: str = Code, rev: int | None = Query(default=None), player: str = Depends(current_player)):
    return _ask(rooms().view, code, player, rev)


@router.post("/{code}/found")
def found(body: FoundIn, code: str = Code, player: str = Depends(current_player)):
    """Only real words of the room's board are kept."""
    board, round_ = _ask(rooms().board, code, player)
    d = get_day(board)
    good = d.classify(body.words) if round_ == body.round else []
    return _ask(rooms().add_found, code, player, round_, good, len(d.board.main))


@router.post("/{code}/next")
def next_board(body: RoundIn, code: str = Code, player: str = Depends(current_player)):
    # counted only when this request is the one that moves the room on
    live = lambda: config.LIVE_BOARDS and live_limit.hit(code)
    room = _ask(rooms().next_board, code, player, body.round, room_boards(), live)
    stock.top_up(rooms())
    return room


@router.post("/{code}/leave")
def leave(code: str = Code, player: str = Depends(current_player)):
    rooms().leave(code, player)
    return {"ok": True}
