import datetime as dt
import json
import os
import tempfile
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET
import monitor


class MonitorTest(unittest.TestCase):
    def test_entsoe_period_positions(self):
        doc = ET.fromstring("""<doc xmlns="urn:sample"><Period><timeInterval>
        <start>2026-01-01T00:00Z</start></timeInterval><resolution>PT15M</resolution>
        <Point><position>3</position><quantity>20</quantity></Point>
        <Point><position>4</position><quantity>22</quantity></Point></Period></doc>""")
        now = dt.datetime(2026, 1, 1, 0, 31, tzinfo=dt.timezone.utc)
        self.assertEqual(
            monitor.last_load(doc, now), (now - dt.timedelta(minutes=1), 20)
        )

    def test_exclude_cancelled_or_expired(self):
        with patch.object(
            monitor,
            "fetch",
            return_value=b"""<feed><entry>
        <status>Actual</status><message_type>Cancel</message_type></entry>
        <entry><status>Actual</status><expires>2020-01-01T00:00Z</expires></entry></feed>""",
        ):
            self.assertEqual(monitor.collect("Meteoalarm · France"), [])

    def test_distinguish_outage_and_empty(self):
        def collect(source):
            if source == "bad":
                raise TimeoutError()
            return []

        with (
            tempfile.TemporaryDirectory() as d,
            patch.dict(os.environ, VIGIA_EU_DIR=d),
            patch.object(monitor, "nuts", {"cached": True}),
            patch.object(
                monitor,
                "urls",
                {"bad": "https://example.org", "empty": "https://example.org"},
            ),
            patch.object(monitor, "collect", collect),
        ):
            monitor.refresh()
            result = json.loads((monitor.Path(d) / "situation.json").read_text())
            self.assertEqual([s["ok"] for s in result["sources"]], [False, True])

    def test_publication_is_not_incident(self):
        with patch.object(
            monitor,
            "fetch",
            return_value=b"""<rss><channel><item>
        <title>Announcement</title><link>https://www.eea.europa.eu/</link>
        <pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>""",
        ):
            (item,) = monitor.collect("EEA")
            self.assertEqual(item["kind"], "Bulletin")
            self.assertIsNone(item["xy"])
