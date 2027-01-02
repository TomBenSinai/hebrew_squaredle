"""ריבועון API.

  GET  /api/health                      board counts and the last day of each game, for a monitor
  GET  /api/days                        playable days (newest last) with totals, and today's
                                        ריבועוני's id ("mini-<date>"), if there is one, and the
                                        shelter boards ("mamad-<n>"), if they're on,
                                        and whether shared boards are (`rooms`)
  GET  /api/boards/{date}               letters, shape, counts, and the words hashed (never in the clear)
  POST /api/boards/{date}/check         {path: [cells]} -> main / bonus / not_a_word ... (for clients
                                        that can't check locally)
  POST /api/boards/{date}/live-cells    {found: [words]} -> cells some unfound main word still uses,
                                        and, once unlocked by progress, per cell how many
                                        unfound main words start at / use it, plus the
                                        part-spelled words still missing
  POST /api/boards/{date}/gift          {found, n?, at?} -> the day's free main word (דמי חנוכה),
                                        once per player and board, on days whose skin gives one:
                                        a reveal slot they chose, or a random one; asked again,
                                        the same word
  POST /api/boards/{date}/misses        {paths} -> counts wrong guesses, with no player (admin.py shows them)
  POST /api/boards/{date}/reports       {path} a word that's missing, or {word} one that shouldn't be
                                        there, with an optional {note} saying why -> counts it,
                                        with no player (admin.py shows them); {thank}: a logged-in
                                        player is kept beside it, to be thanked
  GET  /api/progress                    this player's progress on every day
  GET  /api/progress/{date}
  PUT  /api/progress/{date}             {found, rot}; merged with what's stored, words re-checked
  GET  /api/define/{word}               short definition from Milog
  GET  /api/leaderboard/{date}          the day's ranking and the streaks (leaderboard.py)
  GET  /api/leaderboard/{date}/stats    how everyone did on the day, for the progress bar
  /api/rooms/...                        shared boards: a code, and one board for all (rooms.py)
  /api/auth/...                         optional login (auth.py)
  /api/admin/...                        the admin panel's numbers, for one account (admin.py)

A board's {date} is a date, or "mini-<date>" for ריבועוני, the small board only
logged-in players get (401 login_required otherwise); only today's is offered,
but a past one still takes the progress saved late. "mamad-<n>" is a shelter board:
open to everyone, on no day, never ranked. So is "together-...", a room's board.

Progress is the logged-in user's when the request carries a session cookie,
else the anonymous X-Player-Id's.
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from wordgame import normalize

from . import admin, auth, config, geo, leaderboard, make_boards, milog, rooms
from .boards import Day, all_dates, load_day, mamad_boards, mini_today, playable_dates
from .deps import current_player, current_user, day, player_key, repo
from .deps import rooms as room_repo

log = logging.getLogger("uvicorn.error")


async def _tidy_rooms() -> None:
    """Old rooms go, names and all, even if no one opens a new one or rooms are off."""
    while True:
        try:
            await asyncio.to_thread(room_repo().purge)
        except Exception as e:
            log.error("could not delete old rooms: %s", e)
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if rooms.rooms_on():
        make_boards.stock.top_up(room_repo())        # ready before the first room asks
    tidy = asyncio.create_task(_tidy_rooms())
    yield
    tidy.cancel()


app = FastAPI(title="Ribuon API", lifespan=lifespan)
if config.CORS_ORIGINS:
    app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS,
                       allow_methods=["*"], allow_headers=["*"])
app.include_router(auth.router)
app.include_router(leaderboard.router)
app.include_router(admin.router)
app.include_router(rooms.router)

UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


@app.middleware("http")
async def json_writes_only(request: Request, call_next):
    """Every write must be JSON. A page on another site can only send JSON after a
    CORS preflight, which it won't pass, so it can't use a player's session cookie
    to change their progress or account (on top of SameSite=Lax)."""
    ctype = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if request.method in UNSAFE and ctype != "application/json":
        return JSONResponse({"detail": "Send JSON"}, status_code=415)
    return await call_next(request)


class CheckIn(BaseModel):
    path: list[int] = Field(max_length=64)


class MissesIn(BaseModel):
    paths: list[Annotated[list[int], Field(max_length=64)]] = Field(max_length=40)


class ReportIn(BaseModel):
    """One of the two: the swipe that spelled a missing word, or a word of the board that's odd."""
    path: list[int] | None = Field(default=None, max_length=64)
    word: str | None = Field(default=None, max_length=64)
    note: str = Field(default="", max_length=200)
    # keep who I am with it, to thank me (logged-in players only)
    thank: bool = False


class FoundIn(BaseModel):
    found: list[str] = Field(default_factory=list, max_length=5000)


class GiftIn(BaseModel):
    found: list[str] = Field(default_factory=list, max_length=5000)
    # a reveal slot (its letters and its place in the group's a-b order); none: any word
    n: int | None = Field(default=None, ge=1, le=40)
    at: int | None = Field(default=None, ge=0, le=5000)


class FoundWord(BaseModel):
    w: str
    cat: str
    theme: bool = False


class ProgressIn(BaseModel):
    found: list[FoundWord] = Field(default_factory=list, max_length=5000)
    rot: int = Field(default=0, ge=0, le=3)


@app.get("/api/health")
def health():
    """For a monitor: how many boards of each game are stored, and the last day
    each reaches, so it can warn before either runs out."""
    daily = all_dates()
    mini = sorted(f.stem for f in config.MINI_DIR.glob("*.json"))
    return {"ok": True, "today": config.today(), "boards": len(daily), "miniBoards": len(mini),
            "lastBoard": daily[-1] if daily else None, "lastMini": mini[-1] if mini else None}


@app.get("/api/days")
def days():
    dates = playable_dates()          # one scan of boards/daily for the whole list
    return {"today": config.today(), "days": [load_day(d).summary(dates[0]) for d in dates],
            "mini": mini_today(), "mamad": [d.summary() for d in mamad_boards()],
            "rooms": rooms.rooms_on()}


@app.get("/api/boards/{date}")
def board(d: Day = Depends(day)):
    return d.public()


@app.post("/api/boards/{date}/check")
def check(body: CheckIn, d: Day = Depends(day)):
    return d.check_path(body.path)


# the address is only held in memory, to stop a flood; a whole mobile network can share one
miss_limit = auth.RateLimit(600, 3600)


@app.post("/api/boards/{date}/misses")
def misses(body: MissesIn, request: Request, d: Day = Depends(day)):
    """Wrong guesses the client already turned down, for the admin panel. Who sent
    them isn't looked at (ריבועוני checks for a login, as everywhere) or kept."""
    if miss_limit.hit(request.client.host if request.client else "?"):
        words = {w for p in body.paths if (w := d.missed(p))}
        if words:
            repo().add_misses(d.date, words)
    return {"ok": True}


report_limit = auth.RateLimit(120, 3600)


@app.post("/api/boards/{date}/reports")
def reports(body: ReportIn, request: Request, d: Day = Depends(day), user: dict | None = Depends(current_user)):
    """A player says a word is missing, or doesn't belong. As with `misses`, who
    sent it isn't kept, unless they're logged in and asked to be thanked; the client sends each word once. Only what can be true is
    counted: a missing word is one this board spells and doesn't have, an odd one is on it."""
    if (body.path is None) == (body.word is None):
        raise HTTPException(422, "path_or_word")
    if body.path is not None:
        kind, word = "missing", d.missed(body.path)
    else:
        key = normalize(body.word)
        kind, word = "odd", key if key in d.index else None
    if not word:
        raise HTTPException(422, "bad_word")
    if not report_limit.hit(request.client.host if request.client else "?"):
        raise HTTPException(429, "too_many")
    repo().add_report(d.date, word, kind, config.today(), " ".join(body.note.split()))
    if body.thank and user:
        repo().add_reporter(player_key(user), word, kind)
    return {"ok": True}


@app.post("/api/boards/{date}/live-cells")
def live_cells(body: FoundIn, d: Day = Depends(day)):
    return d.live_cells(body.found)


@app.post("/api/boards/{date}/gift")
def gift(body: GiftIn, d: Day = Depends(day), player: str = Depends(current_player)):
    """The day's free word. The word is only handed out here: the client adds it
    to its finds and saves them as usual, so it counts like any word found."""
    if not d.gives_gift:
        raise HTTPException(404, "no_gift")
    again = repo().gift(player, d.date)
    if again is None:
        try:
            word = d.pick_gift(body.found, body.n, body.at)
        except ValueError as e:
            raise HTTPException(409, str(e))
        word = repo().give(player, d.date, word)
    else:
        word = again
    return {**d.check_key(normalize(word)), "again": again is not None}


@app.get("/api/progress")
def progress_all(player: str = Depends(current_player)):
    return repo().all(player)


@app.get("/api/progress/{date}")
def progress_get(d: Day = Depends(day), player: str = Depends(current_player)):
    return repo().get(player, d.date) or {"found": [], "rot": 0}


@app.put("/api/progress/{date}")
def progress_put(body: ProgressIn, request: Request, d: Day = Depends(day), player: str = Depends(current_player)):
    """Union of stored and sent words (a word once found stays found), re-checked
    against the board so only real words are kept. Saved on the board's own day,
    it also counts for the leaderboard."""
    started = False                             # this save brings their first main word

    def merge(stored: dict | None) -> dict:
        nonlocal started
        words = [f["w"] for f in (stored or {"found": []})["found"]] + [f.w for f in body.found]
        found = d.classify(words)
        has_main = lambda fs: any(f["cat"] == "main" for f in fs)
        started = has_main(found) and not (stored and has_main(stored["found"]))
        return {"found": found, "rot": body.rot}

    new = repo().update(player, d.date, merge)
    if d.on_its_day():
        main = [f["w"] for f in new["found"] if f["cat"] == "main"]
        repo().record_on_day(player, d.date, len(main), len(new["found"]) - len(main), len(main) == len(d.board.main),
                             letters=sum(len(normalize(w)) for w in main))
        if started:
            repo().add_place(d.date, geo.place(request.client.host if request.client else None))
    return new


@app.get("/api/define/{word}")
async def define(word: str):
    return await milog.define(word.strip()[:40])
