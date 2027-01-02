"""News by email to every account, one campaign at a time. From backend/
(in production: docker exec -w /repo/backend ribuon-api python -m app.broadcast ...):

    python -m app.broadcast list                      the campaigns, and who each would reach
    python -m app.broadcast preview hanukkah > a.html the email as it will look
    python -m app.broadcast send hanukkah             a dry run: who would get it, nothing sent
    python -m app.broadcast send hanukkah --really    sends it
    python -m app.broadcast optout someone@mail.com   never send them news again

Each address gets a campaign once (`news_sent`), so a send cut short can just
be run again. Every message goes to one address alone, never a list. Replies go
to RIBUON_MAIL_REPLY_TO: someone answering "stop" is opted out by hand.
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
import time
from dataclasses import dataclass
from email.message import EmailMessage
from html import escape

from . import config, mailer

SCHEMA = """
CREATE TABLE IF NOT EXISTS news_sent (
    campaign TEXT NOT NULL,
    email    TEXT NOT NULL,
    sent_at  TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (campaign, email)
);
CREATE TABLE IF NOT EXISTS news_optout (
    email TEXT PRIMARY KEY,
    at    TEXT NOT NULL DEFAULT (datetime('now'))
);
"""

PAUSE = 1.5          # seconds between messages: well under any relay's rate limit


@dataclass(frozen=True)
class Campaign:
    subject: str
    lead: str                       # the first paragraph
    points: list[tuple[str, str]]   # (bold title, text)
    after: str                      # the paragraph after the points
    button: str
    mark: str = ""                  # beside the name at the top
    line: str = "#E8A82A"           # the rule under the name
    accent: str = "#9A6400"         # the points' titles


CAMPAIGNS = {
    "hanukkah": Campaign(
        subject="ריבועון חוגג חנוכה: שמונה לוחות, שמונה נרות 🕎",
        lead="חג אורים שמח! לכבוד חנוכה יש בריבועון שמונה לוחות חגיגיים, אחד לכל נר: "
             "מילים מהחג, לוחות בצורת סביבון וחנוכייה, ומראה חדש בכחול וזהב.",
        points=[
            ("דמי חנוכה", "בכל יום של החג מחכה לכם מילה אחת במתנה, ברשימת המילים. "
                          "ומי שכבר פתח את רמז האותיות בוחר בעצמו איזו מילה לקבל."),
            ("סביבון", "כפתור הסיבוב של הלוח הפך לסביבון: נ, ג, ה, פ."),
            ("אות שמונה נרות", "כל לוח חנוכה שתסיימו מדליק נר בחנוכייה שלכם. מי שמשלים את כל שמונת "
                               "הלוחות מקבל אות מיוחד ליד השם בטבלת המובילים."),
        ],
        after="פספסתם יום? הלוחות הקודמים מחכים בארכיון, ואפשר להשלים אותם ולהדליק את הנרות שחסרים.",
        button="לשחק עכשיו",
        mark="🕎",
    ),
    "mamad": Campaign(
        subject="יחד ננצח: לוחות ממ״ד חדשים בריבועון 🇮🇱",
        lead="בזמנים אלו ריבועון כאן כדי להעביר לכם את הזמן בממ״ד. הוספנו לוחות מיוחדים, בכל מיני צורות, "
             "שפתוחים בכל שעה, לצד הלוח היומי.",
        points=[
            ("גם בלי קליטה", "פתחו את האתר מראש, לפני שנכנסים לממ״ד. הלוחות נטענים יחד איתו, "
                              "ואפשר להמשיך לשחק כל עוד הדף פתוח."),
            ("בקרוב", "לוח משותף, למשחק ביחד עם כל יושבי הממ״ד."),
        ],
        after="שמרו על עצמכם, ומאחלים לכולנו זמנים שקטים.",
        button="ללוחות הממ״ד",
        mark="🇮🇱",
        line="#0038B8",
        accent="#0038B8",
    ),
}

FOOT = "קיבלתם את המייל כי יש לכם משתמש בריבועון. לא רוצים עוד מיילים כאלה? השיבו למייל הזה ונסיר אתכם."

# like the login email (mailer.py): Gmail drops <html> and <body> attributes, so
# the direction and the alignment are set again on the table and every cell
HTML = """<!doctype html>
<html lang="he" dir="rtl"><body dir="rtl" style="margin:0;padding:24px;background:#E9EEF8;font-family:Arial,sans-serif;color:#10225A">
<div dir="rtl" style="direction:rtl;text-align:right">
<table role="presentation" dir="rtl" width="100%" style="direction:rtl;max-width:480px;margin:0 auto;background:#fff;border:1.5px solid #10225A;border-radius:6px">
<tr><td dir="rtl" align="right" style="direction:rtl;text-align:right;padding:20px 24px 12px;border-bottom:2px solid {line}">
  <div style="font-size:28px;font-weight:800;line-height:1">ריבועון {mark}</div>
</td></tr>
<tr><td dir="rtl" align="right" style="direction:rtl;text-align:right;padding:20px 24px 26px;font-size:16px;line-height:1.55">
  <p style="margin:0 0 16px">{lead}</p>
  {points}
  <p style="margin:0 0 20px">{after}</p>
  <p style="margin:0 0 22px"><a href="{link}" style="display:inline-block;padding:11px 22px;background:#1C3F9E;color:#fff;
    border-radius:10px;text-decoration:none;font-weight:700">{button}</a></p>
  <p style="margin:0;color:#56628A;font-size:13px">{foot}</p>
</td></tr>
</table>
</div>
</body></html>
"""
POINT = ('<p style="margin:0 0 12px"><b style="color:{accent}">{title}:</b> {text}</p>')


def render(c: Campaign) -> tuple[str, str]:
    """The message as (plain text, HTML)."""
    link = config.PUBLIC_URL + "/"
    # ‏ (RLM) starts each line right-to-left in clients that show the plain text
    text = "\n\n".join(["‏" + c.lead, *(f"‏{t}: {x}" for t, x in c.points), "‏" + c.after, link, "‏" + FOOT]) + "\n"
    html = HTML.format(lead=escape(c.lead), after=escape(c.after), button=escape(c.button), foot=escape(FOOT),
                       link=escape(link, quote=True), mark=c.mark, line=c.line,
                       points="\n  ".join(POINT.format(title=escape(t), text=escape(x), accent=c.accent) for t, x in c.points))
    return text, html


def connect() -> sqlite3.Connection:
    db = sqlite3.connect(config.DB_PATH, timeout=10)
    db.executescript(SCHEMA)
    return db


def recipients(db: sqlite3.Connection, campaign: str) -> list[str]:
    """Every account's address, less those opted out and those already sent this one."""
    rows = db.execute(
        """SELECT DISTINCT lower(email) FROM users WHERE email IS NOT NULL AND email != ''
           AND lower(email) NOT IN (SELECT email FROM news_optout)
           AND lower(email) NOT IN (SELECT email FROM news_sent WHERE campaign = ?)
           ORDER BY 1""", (campaign,)).fetchall()
    return [r[0] for r in rows]


def message(c: Campaign, to: str) -> EmailMessage:
    text, html = render(c)
    msg = EmailMessage()
    msg["Subject"] = c.subject
    msg["From"] = config.MAIL_FROM
    msg["To"] = to
    if config.MAIL_REPLY_TO:
        msg["Reply-To"] = config.MAIL_REPLY_TO
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    return msg


def send(db: sqlite3.Connection, name: str, really: bool, out=sys.stdout) -> int:
    c = CAMPAIGNS[name]
    to = recipients(db, name)
    if not really:
        print(f"dry run: '{c.subject}' would go to {len(to)} addresses. Add --really to send.", file=out)
        return 0
    if not config.SMTP_HOST:
        raise SystemExit("no RIBUON_SMTP_HOST: nothing can be sent from here")
    sent = 0
    for i, addr in enumerate(to):
        try:
            mailer.send(message(c, addr))
        except Exception as e:          # noqa: BLE001 - one bad address mustn't stop the rest
            print(f"failed: {addr}: {e}", file=out)
            continue
        db.execute("INSERT OR IGNORE INTO news_sent (campaign, email) VALUES (?, ?)", (name, addr))
        db.commit()
        sent += 1
        print(f"{sent}/{len(to)} sent", file=out)
        if i + 1 < len(to):
            time.sleep(PAUSE)
    return sent


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="python -m app.broadcast", description="news by email to every account")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    sub.add_parser("preview").add_argument("campaign", choices=CAMPAIGNS)
    s = sub.add_parser("send")
    s.add_argument("campaign", choices=CAMPAIGNS)
    s.add_argument("--really", action="store_true", help="send it (without: a dry run)")
    sub.add_parser("optout").add_argument("email")
    a = p.parse_args(argv)
    if a.cmd == "preview":
        print(render(CAMPAIGNS[a.campaign])[1])
        return
    db = connect()
    if a.cmd == "list":
        for name, c in CAMPAIGNS.items():
            print(f"{name}: '{c.subject}', {len(recipients(db, name))} still to send")
    elif a.cmd == "send":
        send(db, a.campaign, a.really)
    elif a.cmd == "optout":
        db.execute("INSERT OR IGNORE INTO news_optout (email) VALUES (?)", (a.email.strip().lower(),))
        db.commit()
        print(f"{a.email} won't get news again")


if __name__ == "__main__":
    main()
