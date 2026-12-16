#!/usr/bin/env bash
# The public profile has no connection to a training or operational database.
set -euo pipefail
cd "$(dirname "$0")/../.."
node -e 'if (+process.versions.node.split(".")[0]<22) throw Error("Node 22 or later required")'
python3 -c 'import sys; assert sys.version_info >= (3,10), "Python 3.10 or later required"'
command -v curl >/dev/null
unset VIGIA_EU_DIR
exec node apps/operator-console/public-server.mjs
