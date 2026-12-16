import unittest
from unittest.mock import patch
import monitor

FIRE = {
    "id": "20261771942",
    "status": "Conclusão",
    "statusCode": 8,
    "active": True,
    "isFire": True,
    "natureza": "Mato",
    "dateTime": {"sec": 1797444240},
    "location": "Castelo Branco, Covilhã, Casegas",
    "district": "Castelo Branco",
    "concelho": "Covilhã",
    "coords": True,
    "lat": 40.18139,
    "lng": -7.69499,
    "man": 4,
    "terrain": 2,
    "aerial": 0,
    "updated": {"sec": 1797444247},
    "weather": {
        "stationLocation": "Fundão",
        "temperatura": 7.7,
        "date": "2026-12-16T18:00:00Z",
    },
}


def fire_rows(source, *items):
    with patch.object(monitor, "get", return_value={"success": True, "data": items}):
        return monitor.collect(source)


class FireTests(unittest.TestCase):
    def test_closing_not_active(self):
        (row,) = fire_rows("Fogos.pt", FIRE)
        self.assertEqual(row["phase"], "closing")
        self.assertEqual(row["priority"], 0)
        self.assertEqual(row["resources"], dict(personnel=4, vehicles=2, aircraft=0))
        self.assertEqual(row["country"], "Portugal")
        self.assertEqual(row["updated"], "2026-12-16T18:04:07+00:00")
        self.assertEqual(row["weather"]["station"], "Fundão")
        self.assertEqual(row["link"], "https://fogos.pt/pt/fogo/20261771942")

    def test_active_becomes_archived_with_same_id(self):
        running = dict(FIRE, statusCode=5, status="Em Curso")
        (current,) = fire_rows("Fogos.pt", running)
        self.assertEqual(current["phase"], "active")
        self.assertEqual(current["priority"], 1)
        (archived,) = fire_rows(
            "Fogos.pt · recent", running, dict(running, active=False, man=None)
        )
        self.assertEqual(archived["kind"], "Archive")
        self.assertIsNone(archived["resources"]["personnel"])
        self.assertEqual(archived["phase"], "archived")
        self.assertEqual(archived["id"], current["id"])

    def test_non_fire_omitted(self):
        self.assertEqual(fire_rows("Fogos.pt", dict(FIRE, isFire=False)), [])

    def test_source_error(self):
        with patch.object(monitor, "get", return_value={"success": False, "data": []}):
            with self.assertRaises(ValueError):
                monitor.collect("Fogos.pt")

    def test_distinct_incidents_same_time_and_place(self):
        self.assertEqual(
            len(fire_rows("Fogos.pt", FIRE, dict(FIRE, id="20261771943"))), 2
        )
