#!/bin/bash
# Starts the Phuket Smart Bus server and worker on the Mac Studio.
# Refuses to run when the 7 TB drive is not mounted, so nothing is ever written to the internal SSD.
set -u
ROOT="/Volumes/Data/Projects/phuket/smart-bus"
if [ ! -d "$ROOT/.git" ]; then
  echo "The 7 TB drive is not mounted (no $ROOT). Not starting." >&2
  exit 1
fi
cd "$ROOT" || exit 1
mkdir -p "$ROOT/studio-data" "$ROOT/studio-logs"
[ -f "$ROOT/.env" ] && { set -a; . "$ROOT/.env"; set +a; }
export NODE_ENV=production
export PORT="${PORT:-3001}"
export PKSB_DB_PATH="$ROOT/studio-data/pksb.sqlite3"
if [ ! -f dist/server/server/index.js ]; then
  echo "Not built yet. Run: npm run build" >&2
  exit 1
fi
node dist/server/server/worker.js >> "$ROOT/studio-logs/worker.log" 2>&1 &
WORKER=$!
trap 'kill $WORKER 2>/dev/null' EXIT
node dist/server/server/index.js >> "$ROOT/studio-logs/web.log" 2>&1
