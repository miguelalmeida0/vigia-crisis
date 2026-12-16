# Integrated crisis monitor

Use a dedicated checkout. Requires Node 22+, Python 3.10+, curl, OpenSSL and Docker with Linux AMD64 support. On Apple silicon enable Docker Desktop's x86 emulation. Start Docker first.

```sh
npm ci
npm run local
```

Open http://127.0.0.1:4193/#/europe or choose Crisis Monitor from the original operator sidebar. The first run downloads PostGIS and builds the console. The API uses port 14178, PostgreSQL uses a random loopback port and the web server uses 4193. Override the latter with PORT. The launcher regenerates local release evidence under data/validation/release. Do not commit generated evidence as certification.

Crisis Monitor reads public reports independently. Command Overview and the Portugal operator routes use a separate synthetic training scenario. The exercise time is set once for the temporary database. No original incident database, historical records or operational credentials are required or restored. Stop with Ctrl+C to stop the server, worker and disposable database. Case notes stay in browser storage.

The worker updates .tmp/europe/situation.json atomically every 15 minutes. A missing file returns 503 from GET /backend/api/europe/reports while the console waits. Run python3 scripts/europe/monitor.py --once for a manual refresh with the worker stopped. On existing deployments run python3 scripts/europe/monitor.py alongside the operator gateway and share the same .tmp/europe directory. No browser data is sent to the sources.

For optional access set RELIEFWEB_APPNAME to your approved application name or ENTSOE_TOKEN to an ENTSO-E transparency token in the environment. The feed list and CSV exclude credentials. These connectors are disabled without credentials. Verify provider terms before redistribution. No direct EMSA restricted feed, individual vessel tracking, commercial freight tracking or airline operations access is included. See apps/operator-console/assets/europe/coverage.txt for sources and interpretation.

Run python3 -B -m unittest discover -s scripts/europe and npm --prefix apps/operator-console run test:syntax for focused checks.
