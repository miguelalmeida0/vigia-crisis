"""VIGIA Europe • read-only public source monitor. Python 3.10+ and curl."""

from functools import lru_cache
import hashlib
import html
import re
import io
import gzip
import concurrent.futures as cf
import datetime as dt
import json
import subprocess
import time
import sys
import os
from xml.etree import ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path

root = Path(__file__).resolve().parent


def fetch(url):
    return subprocess.check_output(
        [
            "curl",
            "-fsSL",
            "--retry",
            "1",
            "--retry-max-time",
            "12",
            "--proto",
            "=https",
            "--max-time",
            "16",
            "--max-filesize",
            "12000000",
            url,
        ],
        timeout=20,
    )


def get(url):
    return json.loads(fetch(url))


def utc():
    return dt.datetime.now(dt.timezone.utc)


def stamp():
    return utc().isoformat(timespec="seconds")


def inside(x, y):
    return -32 < x < 46 and 34 < y < 73


def fields(el):
    return {child.tag.split("}")[-1]: child.text or "" for child in el}


cities = {
    "Lisbon": (-9.14, 38.72),
    "Porto": (-8.61, 41.15),
    "Madrid": (-3.7, 40.42),
    "Barcelona": (2.17, 41.39),
    "London": (-0.13, 51.51),
    "Dublin": (-6.26, 53.35),
    "Paris": (2.35, 48.86),
    "Brussels": (4.35, 50.85),
    "Amsterdam": (4.9, 52.37),
    "Berlin": (13.4, 52.52),
    "Warsaw": (21.01, 52.23),
    "Prague": (14.42, 50.08),
    "Vienna": (16.37, 48.21),
    "Budapest": (19.04, 47.5),
    "Milan": (9.19, 45.46),
    "Rome": (12.5, 41.9),
    "Athens": (23.73, 37.98),
    "Sofia": (23.32, 42.7),
    "Bucharest": (26.1, 44.43),
    "Stockholm": (18.07, 59.33),
    "Oslo": (10.75, 59.91),
    "Helsinki": (24.94, 60.17),
    "Kyiv": (30.52, 50.45),
    "Istanbul": (28.98, 41.01),
}
urls = dict(
    line.rsplit(maxsplit=1)
    for line in (root / "feeds.txt").read_text().splitlines()
    if line.strip()
)
for c in "france spain italy greece germany austria poland netherlands belgium ireland norway finland sweden croatia romania slovenia switzerland hungary".split():
    urls["Meteoalarm · " + c.title()] = (
        "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-" + c
    )
urls["CAMS"] = (
    "https://air-quality-api.open-meteo.com/v1/air-quality?latitude="
    + ",".join(str(y) for x, y in cities.values())
    + "&longitude="
    + ",".join(str(x) for x, y in cities.values())
    + "&current=european_aqi,pm2_5"
)
if os.getenv("RELIEFWEB_APPNAME"):
    urls["ReliefWeb"] = "https://api.reliefweb.int/v2/disasters"


if os.getenv("ENTSOE_TOKEN"):
    urls["ENTSO-E"] = "https://web-api.tp.entsoe.eu/api"


def last_load(doc, now):
    points = []
    for period in doc.findall(".//{*}Period"):
        start = dt.datetime.fromisoformat(
            period.findtext("{*}timeInterval/{*}start").replace("Z", "+00:00")
        )
        step = {"PT60M": 60, "PT30M": 30, "PT15M": 15, "PT1H": 60}.get(
            period.findtext("{*}resolution")
        )
        if not step:
            continue
        for p in period.findall("{*}Point"):
            when = start + dt.timedelta(
                minutes=step * (int(p.findtext("{*}position")) - 1)
            )
            if when <= now:
                points.append((when, float(p.findtext("{*}quantity"))))
    return max(points)


def fire_timestamp(obj):
    seconds = (obj or {}).get("sec")
    return (
        dt.datetime.fromtimestamp(seconds, dt.timezone.utc).isoformat()
        if seconds is not None
        else ""
    )


def fire_records(url, archive, add):
    data = get(url)
    if data.get("success") is False:
        raise ValueError("Fogos.pt lookup failed")
    expected_active = not archive
    for a in data["data"]:
        # Search contains live incidents too. Inactive rows can retain a last
        # operational status such as Em Curso, which must not imply a live fire.
        if not a.get("isFire") or a.get("active") is not expected_active:
            continue
        incident = str(a.get("id", ""))
        if not re.fullmatch(r"[0-9]+", incident):
            continue
        status = a.get("status") or "Status unavailable"
        code = str(a.get("statusCode"))
        if code == "8" or status.casefold() == "conclusão":
            phase = "closed" if archive else "closing"
        elif archive:
            phase = "archived"
        elif code == "5" or status.casefold() == "em curso":
            phase = "active"
        else:
            phase = "reported"
        station = a.get("weather") or {}
        weather = (
            dict(
                station=station.get("stationLocation"),
                date=station.get("date"),
                temperature=station.get("temperatura"),
                humidity=station.get("humidade"),
                windKmh=station.get("intensidadeVentoKM"),
                direction=station.get("direccVento"),
            )
            if station.get("date")
            else None
        )
        note = {
            "closed": "Archived report. Final listed status was Conclusão.",
            "closing": "Conclusion phase. Still listed by Fogos.pt, not confirmed burning.",
            "active": "Reported in progress by Fogos.pt.",
            "reported": "Current listing. See the reported status before inferring fire activity.",
            "archived": "Archived report. The last reported status is historical.",
        }[phase]
        add(
            "Fire",
            a.get("natureza") or "Fire report",
            (a.get("location") or a.get("district") or "Location unavailable")
            + " · Portugal",
            status,
            fire_timestamp(a.get("dateTime")),
            note,
            [a["lng"], a["lat"]]
            if a.get("coords") and a.get("lng") is not None and a.get("lat") is not None
            else None,
            "https://fogos.pt/pt/fogo/" + incident,
            "Archive" if archive else "Report",
            priority=int(phase == "active"),
            key="fogos-" + incident,
            incidentId=incident,
            phase=phase,
            updated=fire_timestamp(a.get("updated")),
            resources=dict(
                personnel=a.get("man"),
                vehicles=a.get("terrain"),
                aircraft=a.get("aerial"),
            ),
            district=a.get("district"),
            municipality=a.get("concelho"),
            weather=weather,
        )


def stop_index():
    return daily_stops(utc().date())


@lru_cache(maxsize=1)
def daily_stops(day):
    # The static stop directory is several MB. Refresh once per UTC day.
    return {str(s["id"]): s for s in get("https://api.carrismetropolitana.pt/v2/stops")}


def portuguese_label(alert, field):
    options = (alert.get(field) or {}).get("translation") or []
    return next(
        (
            t["text"].strip()
            for t in options
            if t.get("language", "").startswith("pt") and t.get("text")
        ),
        (options[0].get("text") or "").strip() if options else "",
    )


def transit_records(url, add):
    alerts = get(url)
    try:
        stops = stop_index()
    except (ValueError, KeyError, TypeError, subprocess.SubprocessError):
        # Without the optional directory the alerts remain useful as text.
        stops = {}
    now = utc().timestamp()
    for a in alerts:
        effect = a.get("effect")
        if effect not in {
            "DETOUR",
            "REDUCED_SERVICE",
            "SIGNIFICANT_DELAYS",
            "MODIFIED_SERVICE",
            "NO_SERVICE",
            "STOP_MOVED",
            "ACCESSIBILITY_ISSUE",
        }:
            continue
        title = portuguese_label(a, "header_text")
        area, sep, _ = title.partition("|")
        if not sep or not area.strip() or any(c.isdigit() for c in area):
            area = "Lisbon metropolitan area"
        note = portuguese_label(a, "description_text")
        point = None
        for entity in a.get("informed_entity", []):
            stop = stops.get(str(entity.get("stop_id")))
            if stop and stop.get("lon") and stop.get("lat"):
                point = [stop["lon"], stop["lat"]]
                note += (
                    " · Reference stop: "
                    + (stop.get("long_name") or str(entity["stop_id"]))
                    + ". The pin is a listed stop, not the disruption boundary."
                )
                break
        for period in a.get("active_period", []):
            if period.get("end") is not None and period["end"] <= now:
                continue

            def timestamp(key):
                return (
                    dt.datetime.fromtimestamp(period[key], dt.timezone.utc).isoformat()
                    if period.get(key) is not None
                    else ""
                )

            start = timestamp("start")
            status = effect.replace("_", " ").capitalize()
            add(
                "Transit",
                title or status,
                area.strip() + " · Portugal",
                status,
                start,
                note,
                point,
                "https://carrismetropolitana.pt/alerts",
                "Notice",
                timestamp("end"),
                onset=start,
            )


def country_for(source, place):
    if source.startswith("Meteoalarm · "):
        return source.split(" · ")[1]
    if source in (
        "IPMA",
        "Carris Metropolitana",
        "Fogos.pt",
        "Fogos.pt · recent",
        "Energy-Charts",
        "ENTSO-E",
        "ENTSOG",
        "Sentinel-2",
        "PortWatch",
    ) or place in ("Lisbon", "Porto", "Lisbon approaches", "Portugal"):
        return "Portugal"
    if source == "METAR" and place.endswith(", PT"):
        return "Portugal"
    return {
        "NDW": "Netherlands",
        "NINA": "Germany",
        "Autobahn": "Germany",
        "EA": "United Kingdom",
        "HDX": "Ukraine",
    }.get(source, "")


def collect(s):
    url = urls[s]
    out = []

    def add(
        cat,
        title,
        place,
        status,
        date,
        note="",
        xy=None,
        link=None,
        kind="Report",
        until="",
        priority=0,
        *,
        key=None,
        **extra,
    ):
        if xy:
            xy = [float(v) for v in xy]
            if len(xy) != 2 or not (-180 <= xy[0] <= 180 and -90 <= xy[1] <= 90):
                xy = None
        if not isinstance(date, str) or not date:
            date = "Time unavailable"
        # Domain identifiers survive source updates. For providers without an
        # identifier, preserve the identity of each distinct published record.
        if not (link and link.startswith("https://")):
            link = url
        identity = json.dumps(
            [s, title, place, date, until, link, xy], separators=(",", ":")
        )
        out.append(
            dict(
                source=s,
                id=key or hashlib.sha256(identity.encode()).hexdigest()[:24],
                country=country_for(s, place),
                **extra,
                cat=cat,
                title=title,
                place=place,
                status=status,
                date=date,
                note=note,
                xy=xy,
                link=link or url,
                kind=kind,
                until=until,
                priority=priority,
            )
        )

    if s.startswith("Meteoalarm"):
        for el in ET.fromstring(fetch(url)).findall("{*}entry"):
            d = fields(el)
            if d.get("status") != "Actual" or d.get("message_type") == "Cancel":
                continue
            if dt.datetime.fromisoformat(d["expires"].replace("Z", "+00:00")) <= utc():
                continue
            area = d["areaDesc"]
            loc = next(
                (
                    nuts.get(fields(i).get("value"))
                    for i in el.findall("{*}geocode")
                    if fields(i).get("valueName") == "NUTS3"
                    and fields(i).get("value") in nuts
                ),
                None,
            )
            link = next(
                (
                    i.get("href")
                    for i in el.findall("{*}link")
                    if i.get("title") == area
                ),
                "https://meteoalarm.org/",
            )
            sev = d["severity"]
            add(
                "Weather",
                d["event"],
                area + " · " + s.split()[-1],
                sev,
                d["sent"],
                "Effective "
                + d.get("onset", d.get("effective", ""))
                + " · "
                + d.get("certainty", "")
                + " · Regional label point where available.",
                loc,
                link,
                "Warning",
                d["expires"],
                2 if sev in ["Extreme", "Severe"] else 0,
                onset=d.get("onset") or d.get("effective", ""),
            )
    elif s == "Carris Metropolitana":
        transit_records(url, add)
    elif s == "GDACS":
        for el in ET.fromstring(fetch(url)).iter("item"):
            d = fields(el)
            if "point" not in d:
                continue
            y, x = map(float, d["point"].split())
            if not inside(x, y):
                continue
            add(
                {
                    "EQ": "Seismic",
                    "WF": "Fire",
                    "FL": "Flood",
                    "TC": "Weather",
                    "VO": "Volcano",
                    "DR": "Drought",
                }.get(d["eventtype"], "Disaster"),
                d["title"],
                d.get("country", ""),
                d["alertlevel"],
                parsedate_to_datetime(d["datemodified"]).isoformat(),
                "GDACS impact assessment · updated time",
                [x, y],
                d["link"].replace("http:", "https:"),
                "Assessment",
                priority=2 if d["alertlevel"] in ["Orange", "Red"] else 0,
            )
    elif s == "IPMA":
        loc = {
            a["idAreaAviso"]: a
            for a in get("https://api.ipma.pt/open-data/distrits-islands.json")["data"]
        }
        for a in get(url):
            if (
                a["awarenessLevelID"] == "green"
                or a["endTime"][:19] < utc().isoformat()[:19]
            ):
                continue
            p = loc.get(a["idAreaAviso"])
            add(
                "Weather",
                a["awarenessTypeName"],
                (p["local"] if p else a["idAreaAviso"]) + " · Portugal",
                a["awarenessLevelID"],
                a["startTime"],
                a["text"] + " · District reference point. Time as supplied by IPMA.",
                [float(p["longitude"]), float(p["latitude"])] if p else None,
                "https://www.ipma.pt/en/otempo/prev-sam/",
                "Warning",
                a["endTime"],
                2 if a["awarenessLevelID"] in ["red", "orange"] else 0,
            )
    elif s in ("Fogos.pt", "Fogos.pt · recent"):
        fire_records(url, s != "Fogos.pt", add)
    elif s == "EMSC":
        for f in get(url)["features"]:
            a = f["properties"]
            if (
                a["evtype"] != "ke"
                or a["time"][:10] < (utc() - dt.timedelta(days=7)).date().isoformat()
            ):
                continue
            add(
                "Seismic",
                "M " + str(a["mag"]) + " earthquake",
                a["flynn_region"].title(),
                "Recorded",
                a["time"],
                str(a["depth"])
                + " km depth · "
                + a["auth"]
                + " · Preliminary catalogue, subject to revision.",
                [a["lon"], a["lat"]],
                "https://www.emsc-csem.org/Earthquake_information/earthquake.php?id="
                + str(a["source_id"]),
                "Observation",
                key="emsc-" + str(a["source_id"]),
            )
    elif s == "EA":
        for a in get(url)["items"]:
            if a["severityLevel"] < 4:
                add(
                    "Flood",
                    a["description"],
                    a["eaAreaName"] + " · England",
                    a["severity"],
                    a["timeMessageChanged"],
                    a["message"],
                    None,
                    "https://check-for-flooding.service.gov.uk/target-area/"
                    + a["floodAreaID"],
                    "Warning",
                    priority=2 if a["severityLevel"] < 3 else 0,
                )
    elif s == "NINA":
        for a in get(url):
            if a["type"] == "Cancel":
                continue
            title = a["i18nTitle"]
            add(
                "Civil",
                title.get("en") or title["de"],
                "Germany",
                a["severity"],
                a["startDate"],
                title["de"],
                None,
                "https://warnung.bund.de/meldungen/" + a["id"],
                "Warning",
                priority=2 if a["severity"] in ["Extreme", "Severe"] else 0,
            )
    elif s == "Copernicus":
        for a in get(url)["results"]:
            if not a.get("centroid"):
                continue
            x, y = map(float, a["centroid"].split("(")[1].strip(")").split())
            if inside(x, y):
                add(
                    "Mapping",
                    a["name"],
                    ", ".join(z["short_name"] for z in a["countries"]),
                    "Closed" if a["closed"] else "Activation",
                    a["activationTime"],
                    a["code"] + " · " + (a.get("search_snippet") or ""),
                    [x, y],
                    "https://mapping.emergency.copernicus.eu/activations/"
                    + a["code"]
                    + "/",
                    "Mapping",
                )
    elif s == "WHO":
        for a in get(url)["value"]:
            add(
                "Health",
                a["Title"],
                "Global bulletin",
                "Published",
                a["PublicationDate"],
                "WHO Disease Outbreak News · Global context, not a local alert.",
                None,
                "https://www.who.int/emergencies/disease-outbreak-news/item/"
                + a["ItemDefaultUrl"].strip("/"),
                "Bulletin",
            )
    elif s == "CAMS":
        data = get(url)
        if len(data) != len(cities):
            raise ValueError()
        for (city, xy), a in zip(cities.items(), data):
            d = a["current"]
            v = d["european_aqi"]
            if v is not None:
                add(
                    "Air",
                    "European AQI " + str(v),
                    city,
                    "Modelled",
                    d["time"] + "Z",
                    "PM₂.₅ "
                    + str(d["pm2_5"])
                    + " µg/m³ · CAMS via Open-Meteo. Model estimate at city reference point.",
                    xy,
                    "https://open-meteo.com/en/docs/air-quality-api",
                    "Model",
                )
    elif s == "EFAS":
        for layer in ET.fromstring(fetch(url)).findall(".//{*}Layer"):
            if layer.findtext("{*}Name") not in (
                "mapserver:RapidFloodMapping",
                "mapserver:gfm_observed_flood_extent_group_layer",
            ):
                continue
            for dim in layer.findall("{*}Dimension"):
                if dim.get("name") == "time" and dim.get("default"):
                    add(
                        "Flood",
                        layer.findtext("{*}Title"),
                        "Copernicus EFAS",
                        "Map layer",
                        dim.get("default"),
                        "WMS default time. Layer availability is not a local flood detection.",
                        None,
                        "https://european-flood.emergency.copernicus.eu/en/efas-viewer",
                        "Catalogue",
                    )
        if not out:
            raise ValueError("EFAS layer unavailable")
    elif s == "ENTSO-E":
        from urllib.parse import urlencode
        from urllib.request import urlopen

        now = utc()
        query = urlencode(
            dict(
                securityToken=os.environ["ENTSOE_TOKEN"],
                documentType="A65",
                processType="A16",
                outBiddingZone_Domain="10YPT-REN------W",
                periodStart=(now - dt.timedelta(days=1)).strftime("%Y%m%d%H00"),
                periodEnd=now.strftime("%Y%m%d%H00"),
            )
        )
        with urlopen(url + "?" + query, timeout=16) as response:
            xml = ET.fromstring(response.read(4000000))
        when, mw = last_load(xml, now)
        add(
            "Energy",
            str(mw) + " MW actual load",
            "Portugal",
            "Reported",
            when.isoformat(),
            "ENTSO-E transparency platform · start of the reported interval.",
            kind="Observation",
        )
    elif s == "ENISA":
        matches = re.findall(
            r'<h3><a href="(/news/[^"]+)"[^>]*>([^<]+)</a></h3>.{0,450}?<time datetime="([^"]+)"',
            fetch(url).decode(),
            re.S,
        )
        if not matches:
            raise ValueError("ENISA format changed")
        for path, title, date in matches:
            add(
                "Cyber",
                html.unescape(title.strip()),
                "ENISA",
                "Published",
                date,
                "Public news, no incident inferred.",
                None,
                "https://www.enisa.europa.eu" + path.strip(),
                "Bulletin",
            )
    elif s == "EUROCONTROL":
        reports = re.findall(
            r'<time datetime="([^"]+)"[^>]*>[^<]+</time>(?:(?!<time).){0,4500}?href="(/sites/default/files/[^"]*aviation-overview[^"]*\.pdf)"',
            fetch(url).decode(),
            re.S,
        )
        if not reports:
            raise ValueError("EUROCONTROL format changed")
        for date, path in reports[:4]:
            add(
                "Aviation",
                "European aviation overview",
                "EUROCONTROL",
                "Archive",
                date,
                "Historical traffic report, not airport status.",
                None,
                "https://www.eurocontrol.int" + path,
                "Bulletin",
            )
    elif s == "NDW":
        with gzip.GzipFile(fileobj=io.BytesIO(fetch(url))) as data:
            doc = ET.fromstring(data.read(12000000))
        for situation in doc.findall(".//{*}situation"):
            if situation.findtext(".//{*}informationStatus") != "real":
                continue
            record = situation.find("{*}situationRecord")
            if record is None:
                continue
            coords = record.findtext(".//{*}posList", "").split()
            xy = [float(coords[1]), float(coords[0])] if len(coords) >= 2 else None
            if xy and not (3 < xy[0] < 8 and 50 < xy[1] < 54):
                xy = None
            title = (
                record.findtext(".//{*}causeType")
                or record.get(
                    "{http://www.w3.org/2001/XMLSchema-instance}type", "Situation"
                ).split(":")[-1]
            )
            add(
                "Roads",
                re.sub(r"(?<=[a-z])([A-Z])", r" \1", title).capitalize(),
                "Netherlands · " + situation.get("id", ""),
                situation.findtext("{*}overallSeverity", "Reported"),
                situation.findtext("{*}situationVersionTime", "Time unavailable"),
                "NDW DATEX II notice · first reported road position, where supplied.",
                xy,
                "https://opendata.ndw.nu/",
                "Notice",
                record.findtext(".//{*}overallEndTime", ""),
                key="ndw-" + situation.get("id") if situation.get("id") else None,
            )
    elif s in ("CERT-EU", "ECDC", "EEA"):
        for el in list(ET.fromstring(fetch(url)).iter("item"))[:12]:
            d = fields(el)
            when = parsedate_to_datetime(
                d["pubDate"].replace(" CEST", " +0200").replace(" CET", " +0100")
            )
            add(
                {"CERT-EU": "Cyber", "EEA": "Environment", "ECDC": "Health"}[s],
                d["title"].strip(),
                "EU bulletin",
                "Published",
                when.isoformat(),
                "Public advisory. No local impact inferred.",
                None,
                d["link"].strip(),
                "Bulletin",
            )
    elif s == "Energy-Charts":
        data = get(url)
        load = next(t["data"] for t in data["production_types"] if t["name"] == "Load")
        for ts, v in reversed(list(zip(data["unix_seconds"], load))):
            if v is not None and ts <= time.time():
                add(
                    "Energy",
                    f"Grid load · {v:,.0f} MW",
                    "Portugal",
                    "Reported",
                    dt.datetime.fromtimestamp(ts, dt.timezone.utc).isoformat(),
                    "Fraunhofer ISE Energy-Charts · national load, not an outage report.",
                    kind="Observation",
                )
                break
    elif s == "ENTSOG":
        today = utc().date()
        start = today - dt.timedelta(days=1)
        for a in get(f"{url}&from={start}&to={today}")["operationaldatas"]:
            if a["value"] in ("", None) or a.get("isNA"):
                continue
            add(
                "Energy",
                f"Gas flow · {a['value']} {a['unit']}",
                a["operatorLabel"] + " · " + a["pointLabel"],
                a["directionKey"],
                a["periodFrom"],
                "Physical flow reporting interval. Limited operator sample.",
                kind="Observation",
                until=a["periodTo"],
            )
    elif s == "Autobahn":
        for a in get(url)["closure"]:
            c = a.get("coordinate") or {}
            add(
                "Roads",
                a["title"].strip(),
                "A3 · Germany " + a.get("subtitle", ""),
                "Scheduled" if a.get("future") else "Closure notice",
                a.get("startTimestamp", "Time unavailable"),
                " ".join(a["description"]),
                [c["long"], c["lat"]] if c.get("lat") else None,
                kind="Notice",
            )
    elif s == "METAR":
        for a in get(url):
            add(
                "Aviation",
                a["icaoId"] + " · airport weather",
                a["name"],
                a.get("fltCat", "METAR"),
                a["reportTime"],
                a["rawOb"]
                + " · Weather observation only. Check airport operations separately.",
                [a["lon"], a["lat"]],
                "https://aviationweather.gov/data/metar/?ids=" + a["icaoId"],
                "Observation",
            )
    elif s == "Marine":
        for place, a in zip(
            ["Lisbon approaches", "Rotterdam approaches", "Marseille approaches"],
            get(url),
        ):
            d = a["current"]
            if d["wave_height"] is not None:
                add(
                    "Marine",
                    str(d["wave_height"]) + " m wave height",
                    place,
                    "Modelled",
                    d["time"] + "Z",
                    "Wave period "
                    + str(d["wave_period"])
                    + " s · Open-Meteo marine model. Not for navigation.",
                    [a["longitude"], a["latitude"]],
                    kind="Model",
                )
    elif s == "PortWatch":
        for item in get(url)["features"]:
            a = item["attributes"]
            add(
                "Freight",
                str(a["portcalls"]) + " port calls",
                a["portname"] + " · Portugal",
                "Daily estimate",
                a["date"],
                "IMF PortWatch · AIS-derived shipping activity. Estimated imports "
                + str(a["import"])
                + " tonnes, exports "
                + str(a["export"])
                + " tonnes. Reporting lag applies.",
                None,
                "https://portwatch.imf.org/",
                "Assessment",
            )
    elif s == "HDX":
        for a in get(url)["result"]["results"]:
            add(
                "Humanitarian",
                a["title"],
                "Ukraine · OCHA HDX",
                "Dataset updated",
                a["metadata_modified"],
                "Catalogue metadata only. Publication does not establish a new emergency.",
                None,
                "https://data.humdata.org/dataset/" + a["name"],
                "Catalogue",
            )
    elif s == "ReliefWeb":
        from urllib.parse import urlencode

        for item in get(
            url
            + "?"
            + urlencode(
                {
                    "appname": os.environ["RELIEFWEB_APPNAME"],
                    "limit": 10,
                    "profile": "full",
                }
            )
        )["data"]:
            a = item["fields"]
            add(
                "Humanitarian",
                a["name"],
                "Global disaster bulletin",
                a["status"],
                a["date"]["created"],
                "OCHA ReliefWeb disaster record.",
                None,
                a["url"],
                "Bulletin",
            )
    elif s == "Sentinel-2":
        for item in get(url)["features"]:
            p = item["properties"]
            x, y, X, Y = item["bbox"]
            add(
                "Satellite",
                "Sentinel-2 · " + str(round(p["eo:cloud_cover"], 1)) + "% cloud",
                "Lisbon search extent",
                "Scene",
                p["datetime"],
                item["id"] + " · Tile centre. Catalogue metadata only.",
                [(x + X) / 2, (y + Y) / 2],
                next(l["href"] for l in item["links"] if l["rel"] == "self"),
                "Catalogue",
            )
    elif s == "GloFAS":
        for a in get(url):
            d = a["daily"]
            if d["river_discharge"][0] is not None:
                add(
                    "Flood",
                    "Discharge model · " + str(d["river_discharge"][0]) + " m³/s",
                    f"{a['latitude']:.2f}°, {a['longitude']:.2f}°",
                    "Forecast",
                    d["time"][0],
                    "GloFAS via Open-Meteo. Three-day discharge (m³/s) "
                    + str(d["river_discharge"])
                    + ". No flood threshold inferred.",
                    [a["longitude"], a["latitude"]],
                    kind="Model",
                )
    return list({i["id"]: i for i in out}.values())


nuts = {}


def refresh():
    global nuts
    if not nuts:
        for year in [2013, 2024]:
            try:
                nuts.update(
                    {
                        f["properties"]["NUTS_ID"]: f["geometry"]["coordinates"][:2]
                        for f in get(
                            f"https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_LB_{year}_4326_LEVL_3.geojson"
                        )["features"]
                    }
                )
            except Exception:
                pass

    def load(s):
        try:
            return dict(name=s, url=urls[s], items=collect(s), ok=True, checked=stamp())
        except Exception as e:
            print(s, type(e).__name__, flush=True)
            return dict(name=s, url=urls[s], items=[], ok=False, checked=stamp())

    with cf.ThreadPoolExecutor(6) as pool:
        sources = list(pool.map(load, urls))
    # Separate HTTP responses may straddle a status transition. Never count
    # the same Fogos ID twice when an incident moves out of the active set.
    known = {
        item["id"]
        for source in sources
        if source["name"] == "Fogos.pt"
        for item in source["items"]
    }
    for source in sources:
        if source["name"] == "Fogos.pt · recent":
            source["items"] = [
                item for item in source["items"] if item["id"] not in known
            ]
    print(stamp(), [(s["name"], len(s["items"])) for s in sources], flush=True)
    dest = (
        Path(os.environ.get("VIGIA_EU_DIR", root.parents[1] / ".tmp/europe"))
        / "situation.json"
    )
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(time=stamp(), sources=sources), ensure_ascii=False))
    tmp.replace(dest)


def loop():
    while True:
        refresh()
        time.sleep(900)


if __name__ == "__main__":
    if "--once" in sys.argv:
        refresh()
    else:
        loop()
