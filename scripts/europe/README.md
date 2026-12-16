# VIGIA local operator console

Use Node 22+, Python 3.10+ and curl. In the repository root run

```sh
npm ci
npm run local
```

Open http://127.0.0.1:4193/#/command-overview. Override the loopback port with PORT. The console builds in memory. Allow a minute for the first collection. Stop with Ctrl+C. This read-only profile needs no Docker, database, release evidence generation or operational credentials.

Command Overview ranks current reports by hazard. Incidents includes notices, warnings, fires, earthquakes and GDACS assessments. Choose All records & archives to include bulletins, sensor readings, models and history. Crisis Monitor and Reports & Analytics show the full record pool, which may contain overlapping reports. Counts measure source records. See Coverage for unavailable feeds. A successful request can return zero records.

Open a report to carry its identifier into Incident Detail and Response & Access. Missing IDs show an unavailable state. Without a selection the console prioritises a Portuguese report. National Awareness covers Portugal. Fire Activity distinguishes closing reports from active and historical ones. Grey markers in the regional maps denote history. Facility distances are straight-line estimates to mapped sites in Portugal. The directory cannot establish site readiness, route safety or dispatch status. Traffic notices may be regional or network-wide. Locations may be representative. Check originals before acting.

The collector writes .tmp/europe/situation.json atomically every 15 minutes. A missing file returns 503 from GET /backend/api/europe/reports while the console waits. Pre-upgrade files without report IDs are ignored. A snapshot older than 20 minutes is marked stale. Run python3 scripts/europe/monitor.py --once for a manual refresh with the worker stopped. The optional Street map requests OpenStreetMap tiles for the viewed area. Casebook notes stay in browser storage.

## Exercise

For the isolated synthetic exercise use `npm run exercise` in a dedicated checkout with Docker Desktop, Linux AMD64 emulation and OpenSSL. This starts disposable PostGIS and regenerates local release evidence. Avoid committing generated files as certification. Only Crisis Monitor uses public reports in exercise mode. The production API and its release checks are separate from the public profile.

## Sources and checks

For optional access set RELIEFWEB_APPNAME to your approved application name or ENTSOE_TOKEN to an ENTSO-E transparency token in the environment. The feed list and CSV exclude credentials. These connectors are disabled without credentials. Verify provider terms before redistribution. No direct EMSA restricted feed, individual vessel tracking, commercial freight tracking or airline operations access is included. See apps/operator-console/assets/europe/coverage.txt for sources and interpretation.

Run python3 -B -m unittest discover -s scripts/europe and npm --prefix apps/operator-console run test:syntax for focused checks.

Run `node --test apps/operator-console/tests/public-routes.test.mjs` to check the shared view model. With the public console running and Playwright installed for Python, run `python3 scripts/europe/test_routes.py --chromium /path/to/chromium --artifacts .tmp/route-evidence` to exercise the full route and viewport matrix.
