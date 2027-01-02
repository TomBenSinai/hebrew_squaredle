"""Paths and settings, all overridable from the environment (see docker-compose.yml)."""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

# The repo root holds wordgame.py, boards/ and shapes.json.
REPO_ROOT = Path(os.environ.get("RIBUON_ROOT", Path(__file__).resolve().parents[2]))
BOARDS_DIR = Path(os.environ.get("RIBUON_BOARDS", REPO_ROOT / "boards" / "daily"))
# ריבועוני, the small daily board for logged-in players (generate_days.py --mini)
MINI_DIR = Path(os.environ.get("RIBUON_MINI_BOARDS", REPO_ROOT / "boards" / "mini"))
# the shelter boards (generate_days.py --pack mamad): in the public repo, since they
# aren't ranked. RIBUON_MAMAD=0 takes them off the site; what was played still saves.
MAMAD_DIR = Path(os.environ.get("RIBUON_MAMAD_BOARDS", REPO_ROOT / "boards" / "mamad"))
MAMAD_ON = (os.environ.get("RIBUON_MAMAD") or "1") != "0"
# the boards a room plays together (generate_days.py --pack together; rooms.py).
# RIBUON_ROOMS=0 takes shared boards off the site.
TOGETHER_DIR = Path(os.environ.get("RIBUON_TOGETHER_BOARDS", REPO_ROOT / "boards" / "together"))
ROOMS_ON = (os.environ.get("RIBUON_ROOMS") or "1") != "0"
# new boards for the rooms made as they play (make_boards.py). RIBUON_LIVE_BOARDS=0:
# only the stored ones above.
LIVE_BOARDS = (os.environ.get("RIBUON_LIVE_BOARDS") or "1") != "0"
SHAPES_FILE = REPO_ROOT / "shapes.json"
# themes/*.json: a theme may name a "skin", the look the game puts on for its days
THEMES_DIR = REPO_ROOT / "themes"
# the word lists (build_wordlists.py); only making boards for rooms reads them
WORDS_DIR = REPO_ROOT / "data"
DB_PATH = Path(os.environ.get("RIBUON_DB", REPO_ROOT / "backend" / "ribuon.db"))
CORS_ORIGINS = [o for o in os.environ.get("RIBUON_CORS", "").split(",") if o]


def _env(name: str, default: str = "") -> str:
    """Set but empty counts as unset: the compose files pass `${VAR:-}` through."""
    return os.environ.get(name) or default


# Login (optional; see docs/DEPLOY.md). The site's own address, as players open it:
# Google sends them back to it and the email links point at it.
PUBLIC_URL = _env("RIBUON_PUBLIC_URL", "http://localhost:5174").rstrip("/")
# Session cookies are Secure whenever the site is served over https.
COOKIE_SECURE = PUBLIC_URL.startswith("https://")

# Sign in with Google: an OAuth client of type "Web application" whose redirect
# URI is PUBLIC_URL + /api/auth/google/callback. Unset = no Google button.
GOOGLE_CLIENT_ID = _env("RIBUON_GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = _env("RIBUON_GOOGLE_CLIENT_SECRET")

# Email login links go out over SMTP (any relay: Resend, Brevo, SES, Gmail...).
# Ports 465 and 2465 are TLS from the start, anything else upgrades with STARTTLS.
# DigitalOcean blocks 25, 465 and 587 going out: use the relay's 2587 or 2465 there.
# Without a host email login is off, unless RIBUON_MAIL_TO_LOG=1 (development):
# then the links are only written to the log.
SMTP_HOST = _env("RIBUON_SMTP_HOST")
SMTP_PORT = int(_env("RIBUON_SMTP_PORT", "587"))
SMTP_USER = _env("RIBUON_SMTP_USER")
SMTP_PASSWORD = _env("RIBUON_SMTP_PASSWORD")
MAIL_FROM = _env("RIBUON_MAIL_FROM", "ריבועון <login@ribuon.com>")
# where a player's reply to a login email goes (the From address has no mailbox)
MAIL_REPLY_TO = _env("RIBUON_MAIL_REPLY_TO", "tom.bensinai@gmail.com")
MAIL_TO_LOG = _env("RIBUON_MAIL_TO_LOG") == "1"
EMAIL_LOGIN = bool(SMTP_HOST) or MAIL_TO_LOG

# The one account that gets the admin panel (admin.py), by its verified email.
ADMIN_EMAIL = _env("RIBUON_ADMIN_EMAIL", "tom.bensinai@gmail.com").lower()

ISRAEL = ZoneInfo("Asia/Jerusalem")


def today() -> str:
    """Today's date in Israel. RIBUON_TODAY pins it (handy for testing future boards)."""
    return os.environ.get("RIBUON_TODAY") or datetime.now(ISRAEL).date().isoformat()
