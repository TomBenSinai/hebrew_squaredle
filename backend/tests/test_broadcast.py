"""News by email: every account once, never the opted out.

    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import io
from unittest import mock

from tests.test_auth import Base  # sets up config first

from app import broadcast, config, deps, mailer  # noqa: E402


class TestBroadcast(Base):
    def setUp(self):
        super().setUp()
        for addr in ("a@x.com", "B@x.com", "c@x.com"):
            deps.accounts().login("email", addr.lower(), addr)
        self.db = broadcast.connect()
        self.addCleanup(self.db.close)
        self.out: list[str] = []
        patcher = mock.patch.object(mailer, "send", lambda msg: self.out.append(msg["To"]))
        patcher.start()
        self.addCleanup(patcher.stop)
        for name, value in (("SMTP_HOST", "relay"), ("PUBLIC_URL", "https://ribuon.com")):
            p = mock.patch.object(config, name, value)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(broadcast, "PAUSE", 0)
        p.start()
        self.addCleanup(p.stop)

    def run_send(self, really: bool) -> int:
        return broadcast.send(self.db, "hanukkah", really, out=io.StringIO())

    def test_a_dry_run_sends_nothing(self):
        self.run_send(False)
        self.assertEqual(self.out, [])

    def test_each_account_once_and_alone(self):
        self.assertEqual(self.run_send(True), 3)
        self.assertEqual(sorted(self.out), ["a@x.com", "b@x.com", "c@x.com"])
        # run again (say it was cut short): nobody gets it twice
        self.assertEqual(self.run_send(True), 0)

    def test_opted_out_are_skipped(self):
        with mock.patch("sys.stdout", io.StringIO()):
            broadcast.main(["optout", "C@x.com"])
        self.run_send(True)
        self.assertNotIn("c@x.com", self.out)

    def test_each_campaign_keeps_its_own_look(self):
        hanukkah, mamad = (str(broadcast.render(broadcast.CAMPAIGNS[c])) for c in ("hanukkah", "mamad"))
        self.assertIn("🕎", hanukkah)
        self.assertIn("#E8A82A", hanukkah)
        self.assertNotIn("🕎", mamad)
        self.assertIn("#0038B8", mamad)

    def test_the_email_reads_right_to_left_with_a_link(self):
        text, html = broadcast.render(broadcast.CAMPAIGNS["hanukkah"])
        self.assertIn('dir="rtl"', html)
        self.assertIn("https://ribuon.com/", html)
        self.assertIn("דמי חנוכה", text)
