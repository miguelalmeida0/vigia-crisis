#!/usr/bin/env bash
# One console, public feeds and an isolated exercise database.
set -euo pipefail
cd "$(dirname "$0")/../.."
node -e 'if (+process.versions.node.split(".")[0]<22) throw Error("Node 22 or later required")'
python3 -c 'import sys; assert sys.version_info >= (3,10), "Python 3.10 or later required"'
command -v curl >/dev/null
docker info >/dev/null
export VIGIA_KEYCHAIN_DISABLED=1 VIGIA_EUROPE=1 VIGIA_LOCAL_SECRETS_DISABLED=1 VIGIA_AUTOMATIC_EVIDENCE_REQUESTS=0
export VIGIA_DEMO_CONFIRM=SYNTHETIC_DEMO_ONLY VIGIA_DEMO_DATABASE_MODE=ephemeral_local_postgis
unset DATABASE_URL VIGIA_DATABASE_URL VIGIA_DATABASE_URL_FILE VIGIA_EU_DIR
export PORT="${PORT:-4193}"
export VIGIA_OPERATOR_PUBLIC_AUTHORITY="127.0.0.1:$PORT" VIGIA_OPERATOR_PUBLIC_SCHEME=http
node --input-type=module -e "import {buildReleaseManifest} from './scripts/release/build_release_manifest.mjs'; await buildReleaseManifest()"
npm --prefix apps/operator-console run build
cleanup() {
  trap - EXIT INT TERM
  if [[ -n "${app:-}" ]]; then kill "$app" 2>/dev/null || true; fi
  if [[ -n "${worker:-}" ]]; then kill "$worker" 2>/dev/null || true; fi
  if [[ -n "${db:-}" ]]; then docker stop "$db" >/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
python3 scripts/europe/monitor.py &
worker=$!
pw=$(openssl rand -hex 24)
db=$(docker run --platform linux/amd64 --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$pw" -e POSTGRES_DB=vigia_demo postgis/postgis:16-3.5)
port=$(docker port "$db" 5432/tcp | cut -d: -f2)
until docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; do
  if ((SECONDS > 300)); then echo 'PostGIS startup timed out' >&2; exit 1; fi
  sleep 1
done
export VIGIA_DATABASE_URL="postgresql://postgres:$pw@127.0.0.1:$port/vigia_demo"
export VIGIA_LOCAL_EXERCISE_START="$(node -p 'new Date(Date.now()-600000).toISOString()')"
echo "Open http://127.0.0.1:$PORT/#/europe when the console is ready."
node infra/render-demo-start.mjs &
app=$!
wait "$app"
