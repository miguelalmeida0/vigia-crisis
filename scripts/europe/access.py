"""Rebuild VIGIA's public Portugal facility reference (offline at runtime).

From the repository root run python3 scripts/europe/access.py. The optional
--cache DIRECTORY retains the two HOT archives and Lisbon municipal GeoJSON.
Only public names, broad categories, place labels and map references survive.
The resulting database is distributed under ODbL 1.0.
"""

import argparse
import hashlib
import json
import math
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

DEST = (
    Path(__file__).resolve().parents[2]
    / "apps/operator-console/assets/europe/access.json"
)
HOT = "https://production-raw-data-api.s3.amazonaws.com/ISO3/PRT/{0}/hotosm_prt_{0}_osm_geojson.zip"
LISBON = "https://services.arcgis.com/1dSrzEWVQn5kHHyK/arcgis/rest/services/POISocorro/FeatureServer/1/query?outFields=*&where=1%3D1&f=geojson"
CITY = "Município de Lisboa"
OSM = "© OpenStreetMap contributors"
ATTRIBUTION = "ODbL 1.0 • https://www.openstreetmap.org/copyright"
BOUNDS = [
    (-9.65, 36.8, -6.12, 42.18),
    (-31.4, 36.85, -24.95, 39.85),
    (-17.4, 32.33, -16.2, 33.2),
]


def anchor(geometry):
    """Approximate label point, never a building entrance or access route."""
    if not geometry:
        return None
    coords = geometry.get("coordinates")
    kind = geometry.get("type")
    if not coords:
        return None
    if kind == "Point":
        point = coords
    elif kind in ("Polygon", "MultiPolygon"):
        outer = coords[0] if kind == "Polygon" else coords[0][0]
        if len(outer) < 4:
            return None
        point = [(min(axis) + max(axis)) / 2 for axis in zip(*outer)]
    else:
        return None
    if len(point) != 2 or not all(
        isinstance(v, (float, int)) and math.isfinite(v) for v in point
    ):
        return None
    x, y = point
    if any(w <= x <= e and s <= y <= n for w, s, e, n in BOUNDS):
        return [round(x, 5), round(y, 5)]
    return None


def classify(name, props):
    if re.search(
        r"veterin|animal|antigo |desativad|antiga |em construção|laborat[óo]rio",
        name,
        re.IGNORECASE,
    ):
        return None
    if props.get("amenity") == "fire_station":
        return "fire_station"
    if props.get("amenity") in (None, "clinic", "hospital", "doctors") and re.search(
        r"centro de sa[uú]de|unidade de sa[uú]de familiar", name, re.IGNORECASE
    ):
        return "health_centre"
    if (
        "hospital" in name.lower()
        and "clínica" not in name.lower()
        and props.get("amenity") == "hospital"
        and props.get("healthcare")
        in (
            "hospital",
            None,
        )
    ):
        return "hospital"
    return None


def clean(text):
    if "Ã" in text:
        try:
            text = text.encode("latin-1").decode("utf-8")
        except UnicodeError:
            pass
    return " ".join(text.split())


def obtain(directory, name, url):
    path = directory / name
    if not path.exists():
        tmp = path.with_suffix(".part")
        subprocess.run(
            [
                "curl",
                "-fsSL",
                "--proto",
                "=https",
                "--max-time",
                "120",
                "--max-filesize",
                "90000000",
                url,
                "-o",
                str(tmp),
            ],
            check=True,
        )
        tmp.replace(path)
    return path, hashlib.sha256(path.read_bytes()).hexdigest()


def build(directory):
    directory.mkdir(exist_ok=True, parents=True)
    file, digest = obtain(directory, "lisbon.geojson", LISBON)
    sources = [
        {
            "name": CITY,
            "url": "https://dados.gov.pt/datasets/bombeiros",
            "licence": "CC0",
            "asOf": "2026-10-30",
            "sha256": digest,
        }
    ]
    result = []
    for f in json.loads(file.read_bytes())["features"]:
        xy = anchor(f["geometry"])
        p = f["properties"]
        if xy and p.get("NOME"):
            result.append(
                {
                    "name": clean(p["NOME"]),
                    "place": p["FREGUESIA"] + ", Lisboa",
                    "kind": "fire_station",
                    "source": CITY,
                    "xy": xy,
                    "link": LISBON.replace(
                        "1%3D1", "OBJECTID%3D" + str(int(p["OBJECTID"]))
                    ),
                }
            )
    if not result:
        raise ValueError("Lisbon fire directory missing")
    municipal = list(result)
    seen = set()
    for dataset in ("health_facilities", "points_of_interest"):
        file, digest = obtain(directory, dataset + ".zip", HOT.format(dataset))
        key = OSM + " · HOT " + dataset.replace("_", " ")
        with zipfile.ZipFile(file) as package:
            date = re.search(
                r"Snapshot:\s+([0-9-]+)", package.read("README.txt").decode()
            ).group(1)
            sources.append(
                {
                    "name": key,
                    "url": "https://data.humdata.org/dataset/hotosm_prt_" + dataset,
                    "asOf": date,
                    "licence": ATTRIBUTION,
                    "sha256": digest,
                }
            )
            # HOT exports one feature per line. Stream rather than loading the full national POI file.
            count = len(result)
            for raw in package.open(dataset + ".geojson"):
                if not raw.lstrip().startswith(b"{") or b'"properties"' not in raw:
                    continue
                if dataset == "points_of_interest" and b'"fire_station"' not in raw:
                    continue
                f = json.loads(raw.strip().rstrip(b","))
                a = f["properties"]
                name = clean(a.get("name_pt") or a.get("name") or "")
                kind = classify(name, a)
                oid = a["id"]
                if (
                    not name
                    or not kind
                    or oid in seen
                    or not re.fullmatch(r"(node|way|relation)/[0-9]+", oid)
                ):
                    continue
                if a.get("adm0_name") != "Portugal":
                    continue
                xy = anchor(f["geometry"])
                if not xy:
                    continue
                # Prefer named municipal sites in overlapping Lisbon coverage.
                if kind == "fire_station" and any(
                    math.hypot((xy[0] - m["xy"][0]) * 87, (xy[1] - m["xy"][1]) * 111)
                    < 0.15
                    for m in municipal
                ):
                    continue
                place = clean(
                    a.get("addr_city")
                    or a.get("adm2_name")
                    or a.get("adm1_name")
                    or "Portugal"
                )
                result.append(
                    {
                        "name": name,
                        "kind": kind,
                        "place": place,
                        "xy": xy,
                        "link": "https://www.openstreetmap.org/" + oid,
                        "source": key,
                    }
                )
                seen.add(oid)
            if len(result) == count:
                raise ValueError("No matching records for " + dataset)
    return {
        "licence": ATTRIBUTION,
        "sources": sources,
        "facilities": sorted(result, key=lambda r: (r["place"], r["name"], r["link"])),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        data = build(args.cache or Path(tmp))
        DEST.write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        print(len(data["facilities"]), "mapped references")
