import unittest
from unittest.mock import patch
import monitor


class TransitTests(unittest.TestCase):
    def test_upcoming_weather_has_distinct_issue_and_onset(self):
        feed = b"""<feed><entry><status>Actual</status><sent>2099-01-01T10:00Z</sent>
        <onset>2099-01-02T10:00Z</onset><expires>2099-01-03T10:00Z</expires>
        <event>Wind</event><severity>Moderate</severity><areaDesc>Paris</areaDesc></entry></feed>"""
        with patch.object(monitor, "fetch", return_value=feed):
            (row,) = monitor.collect("Meteoalarm · France")
        self.assertEqual(row["onset"], "2099-01-02T10:00Z")
        self.assertEqual(row["date"], "2099-01-01T10:00Z")

    def test_periods_and_scope(self):
        item = dict(
            effect="DETOUR",
            header_text=dict(
                translation=[dict(language="pt", text="Sintra | 1252: Desvio")]
            ),
            active_period=[
                dict(start=1, end=2),
                dict(start=4070908800, end=4070995200),
            ],
            informed_entity=[dict(stop_id="111")],
        )
        with (
            patch.object(
                monitor,
                "get",
                return_value=[item, dict(item, effect="ADDITIONAL_SERVICE")],
            ),
            patch.object(
                monitor,
                "stop_index",
                return_value={"111": dict(lon=-9.2, lat=38.7, long_name="Example")},
            ),
        ):
            (row,) = monitor.collect("Carris Metropolitana")
        self.assertEqual(row["country"], "Portugal")
        self.assertIn("Sintra", row["place"])
        self.assertEqual(row["xy"], [-9.2, 38.7])
        self.assertEqual(row["status"], "Detour")
        self.assertEqual(row["onset"], "2099-01-01T00:00:00+00:00")
        self.assertEqual(row["until"], "2099-01-02T00:00:00+00:00")
