from __future__ import annotations

import re
from functools import lru_cache

from fastapi import Cookie, Depends, Header, HTTPException

from . import config
from .accounts import AccountRepo
from .boards import BoardNotFound, Day, get_day, is_mini
from .progress import ProgressRepo
from .room_repo import RoomRepo

_PLAYER_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")
SESSION_COOKIE = "ribuon_session"


@lru_cache(maxsize=1)
def repo() -> ProgressRepo:
    return ProgressRepo(config.DB_PATH)


@lru_cache(maxsize=1)
def accounts() -> AccountRepo:
    return AccountRepo(config.DB_PATH)


@lru_cache(maxsize=1)
def rooms() -> RoomRepo:
    return RoomRepo(config.DB_PATH)


def current_user(ribuon_session: str | None = Cookie(default=None)) -> dict | None:
    """The logged-in user, or None (no session, or an expired or revoked one)."""
    return accounts().session_user(ribuon_session) if ribuon_session else None


def day(date: str, ribuon_session: str | None = Cookie(default=None)) -> Day:
    """The board `date` names. ריבועוני ("mini-<date>") is for logged-in players
    only: without a session it's 401 login_required, and with one that no longer
    works 401 session_ended, as `current_player` says it. The session is looked
    up for ריבועוני only, so the big board's requests (a check per swipe) don't
    pay for it."""
    if is_mini(date) and not (ribuon_session and accounts().session_user(ribuon_session)):
        raise HTTPException(401, "session_ended" if ribuon_session else "login_required")
    try:
        return get_day(date)
    except BoardNotFound:
        raise HTTPException(404, "No board for this date")


def require_user(user: dict | None = Depends(current_user)) -> dict:
    if user is None:
        raise HTTPException(401, "Not logged in")
    return user


def is_admin(user: dict | None) -> bool:
    """Accounts only ever hold a verified email (accounts.py), so this can't be claimed."""
    return bool(user and user["email"] and user["email"] == config.ADMIN_EMAIL)


def anon_player(x_player_id: str | None = Header(default=None)) -> str:
    """The anonymous id the browser made up for itself."""
    if not x_player_id or not _PLAYER_ID.match(x_player_id):
        raise HTTPException(401, "Missing or bad X-Player-Id")
    return x_player_id


def player_key(user: dict) -> str:
    # ':' can't occur in an anonymous id, so the two never collide
    return f"user:{user['id']}"


def current_player(user: dict | None = Depends(current_user),
                   x_player_id: str | None = Header(default=None),
                   ribuon_session: str | None = Cookie(default=None)) -> str:
    """Whose progress the request is about: the logged-in user's, else the browser's
    anonymous id. A session cookie that no longer works (expired, or the account
    was deleted on another device) is refused rather than read as anonymous: the
    device still holds the account's progress and would file it under its
    anonymous id. /api/auth/me clears such a cookie."""
    if user:
        return player_key(user)
    if ribuon_session:
        raise HTTPException(401, "session_ended")
    return anon_player(x_player_id)
