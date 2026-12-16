import json
import unittest

import access


class DirectoryTests(unittest.TestCase):
    def test_invalid_or_outside_points_do_not_default_to_portugal(self):
        for point in ([], [0, 0], [38, -9], [float("nan"), 38], [-5, 42], [None, None]):
            self.assertIsNone(access.anchor({"type": "Point", "coordinates": point}))

    def test_polygon_reference_point(self):
        ring = [[-8, 40], [-8, 41], [-7, 41], [-7, 40], [-8, 40]]
        self.assertEqual(
            access.anchor({"type": "Polygon", "coordinates": [ring]}), [-7.5, 40.5]
        )

    def test_public_directory_contract(self):
        data = json.loads(access.DEST.read_text())
        self.assertGreater(len(data["facilities"]), 500)
        names = {s["name"] for s in data["sources"]}
        links = set()
        for f in data["facilities"]:
            self.assertIn(f["source"], names)
            self.assertIn(f["kind"], {"hospital", "fire_station", "health_centre"})
            self.assertTrue(f["name"].strip())
            self.assertTrue(f["link"].startswith("https://"))
            self.assertEqual(
                f["xy"], access.anchor({"type": "Point", "coordinates": f["xy"]})
            )
            self.assertFalse(
                {"availability", "capacity", "responseTime", "dispatch"} & f.keys()
            )
            self.assertNotIn(f["link"], links)
            links.add(f["link"])

    def test_clinics_are_not_inferred_to_be_hospitals(self):
        self.assertIsNone(
            access.classify("Hospital Veterinário", {"amenity": "hospital"})
        )
        self.assertIsNone(
            access.classify(
                "Private clinic", {"amenity": "clinic", "healthcare": "hospital"}
            )
        )
        self.assertEqual(
            access.classify("Centro de Saúde de Cascais", {"amenity": "hospital"}),
            "health_centre",
        )
