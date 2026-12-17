"""One writer. Keep source snapshots independently and publish atomically."""
import gzip
import json
import hashlib
import os
import time
import sys
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import sources as s

ROOT = Path(__file__).resolve().parents[2]/".tmp"/"cyber"
FEEDS = {
    "CISA": (s.catalog, 30), "Baseline": (s.baseline, 1440),
    "FIRST": (s.scores, 360), "Microsoft": (s.vendor, 360),
    "WA": (s.notifications, 360), "HIBP": (s.breaches, 180),
    "CERT-EU": (s.advisories, 180), "EU brief": (s.europe, 1440),
    "ISC": (s.network, 30), "Earlier EPSS": (lambda: s.scores(7), 360),
    "SEC": (s.filings, 120), "Radar": (s.radar, 15),
}
PRIMARY = ("CISA", "WA", "HIBP", "SEC", "CERT-EU", "EU brief")


def write(path, data):
    tmp = path.with_suffix(".part")
    tmp.write_bytes(data)
    tmp.replace(path)


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def compare(before, after):
    labels = {"title": "Name", "ransomware": "Ransomware use", "action": "Guidance",
              "due": "Federal deadline", "impact": "Reported impact", "label": "Classification",
              "occurred": "Event date", "date": "Source date", "classes": "Data categories",
              "detected": "Detection date", "sector": "Sector"}
    return [{"field": label, "before": before.get(key), "after": after.get(key)}
            for key, label in labels.items() if before.get(key) != after.get(key)]


def update(name, old):
    checked = s.now().isoformat()
    try:
        data, published, url = FEEDS[name][0]()
        if not data and name != "SEC":
            raise ValueError()
        previous = old.get("data", {})
        if name in ("CISA", "WA", "HIBP", "FIRST") and len(data) < .9*len(previous):
            raise ValueError("Unexpected loss of coverage")
        if name in ("CISA", "FIRST") and old.get("published", "") > published:
            raise ValueError("Older snapshot")
        digest = hashlib.sha256(encode(data)).hexdigest()
        history = old.get("history", {})
        if name in PRIMARY:
            for key in previous.keys() & data.keys():
                changes = compare(previous[key], data[key])
                if changes:
                    history.setdefault(key, []).append(dict(at=checked, changes=changes, digest=digest))
        result = dict(checked=checked, received=checked, published=published, digest=digest,
                      url=url, data=data, history=history)
    except Exception as exc:
        error = "Provider request failed" if isinstance(exc, subprocess.SubprocessError) else "Invalid or incomplete response"
        print(name, error, type(exc).__name__, flush=True)
        result = {**old, "checked": checked, "error": error}
    write(ROOT/(name+".gz"), gzip.compress(encode(result), compresslevel=2))
    return result


def project(cache):
    def data(name):
        return cache.get(name, {}).get("data", {})
    rows = []
    health = {}
    for name, (_, interval) in FEEDS.items():
        feed = cache.get(name, {})
        health[name] = {k: v for k, v in feed.items() if k not in ("data", "history")}
        health[name].update(interval=interval, count=len(data(name)) if name != "Radar" else len(data(name).get("values", [])))
    for name in PRIMARY:
        for key, raw in data(name).items():
            row = dict(raw)
            row["history"] = cache[name].get("history", {}).get(key, [])
            if name == "CISA":
                row["score"] = data("FIRST").get(key)
                if key in data("Earlier EPSS"):
                    row.update(previous=data("Earlier EPSS")[key], previousDate=cache["Earlier EPSS"]["published"])
                if key in data("Microsoft"):
                    row["ms"] = data("Microsoft")[key]
                if key in data("Baseline"):
                    row["baseline"] = compare(data("Baseline")[key], raw)
            rows.append(row)
    return dict(schema=1, generated=s.now().isoformat(), feeds=health,
                rows=rows, radar=data("Radar"), network=data("ISC"))


def publish(cache):
    write(ROOT/"snapshot.json", encode(project(cache)))


def main():
    ROOT.mkdir(exist_ok=True, parents=True)
    cache = {}
    due = {}
    once = "--once" in sys.argv
    for name in FEEDS:
        path = ROOT/(name+".gz")
        if name == "Radar" and not os.getenv("CLOUDFLARE_RADAR_TOKEN"):
            cache[name] = {"disabled": "Requires a Cloudflare Radar token"}
            continue
        if path.exists():
            try:
                cache[name] = json.loads(gzip.decompress(path.read_bytes()))
            except (OSError, EOFError, ValueError):
                pass
        due[name] = 0
    publish(cache)
    with ThreadPoolExecutor(5) as pool:
        while True:
            pending = {pool.submit(update, n, cache.get(n, {})): n for n in due if due[n] <= time.time()}
            for future in as_completed(pending):
                name = pending[future]
                result = cache[name] = future.result()
                due[name] = time.time() + 60*(15 if result.get("error") else FEEDS[name][1])
                print(name, len(result.get("data", {})), flush=True)
                publish(cache)
            if once:
                return
            time.sleep(30)


if __name__ == "__main__":
    main()
