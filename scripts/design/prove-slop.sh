#!/usr/bin/env bash
# Proves tools/slop-check.mjs BITES on planted defects and STAYS QUIET on a clean control.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

TMP_OUT="$(mktemp -d)"
SERVER_PID=""
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  rm -rf "$TMP_OUT"
}
trap cleanup EXIT

PORT=43971
node -e "
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.resolve('tools/__fixtures__');
http.createServer((req, res) => {
  const file = path.join(dir, path.basename(req.url.split('?')[0] || 'clean-fixture.html'));
  if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  fs.createReadStream(file).pipe(res);
}).listen(${PORT}, '127.0.0.1');
" &
SERVER_PID=$!
sleep 0.6

echo "── 1. Defect fixture (must catch planted S0/S1 patterns) ──"
DEFECT_CODE=0
node tools/slop-check.mjs "http://127.0.0.1:${PORT}/slop-fixture.html" --out "$TMP_OUT/defect" > "$TMP_OUT/defect.log" 2>&1 || DEFECT_CODE=$?
if [ "$DEFECT_CODE" -ne 2 ]; then
  echo "FAIL: expected exit code 2 (S0 present) on slop-fixture.html, got $DEFECT_CODE" >&2
  cat "$TMP_OUT/defect.log" >&2
  exit 1
fi

for pat in SP-01 CH-01 LG-01 TH-02 AX-02 FM-01 MSH-03 SP-03 MO-07; do
  if ! grep -q "$pat" "$TMP_OUT/defect.log"; then
    echo "FAIL: slop-check.mjs missed planted defect $pat" >&2
    cat "$TMP_OUT/defect.log" >&2
    exit 1
  fi
done
echo "ok: all 9 planted defect patterns caught (SP-01, CH-01, LG-01, TH-02, AX-02, FM-01, MSH-03, SP-03, MO-07)"

echo "── 2. Clean control fixture (must stay quiet: exit 0) ──"
CLEAN_CODE=0
node tools/slop-check.mjs "http://127.0.0.1:${PORT}/clean-fixture.html" --inventory-out "$TMP_OUT/inv.json" --out "$TMP_OUT/clean" > "$TMP_OUT/clean.log" 2>&1 || CLEAN_CODE=$?
if [ "$CLEAN_CODE" -ne 0 ]; then
  echo "FAIL: expected exit code 0 on clean-fixture.html, got $CLEAN_CODE" >&2
  cat "$TMP_OUT/clean.log" >&2
  exit 1
fi
echo "ok: clean control reported 0 S0 and 0 S1"

echo "── 3. Preservation diff (must catch deleted heading MSH-10) ──"
echo '{"headings":["Phuket Airport to Rawai","Deleted Earned Heading"]}' > "$TMP_OUT/before.json"
PRES_CODE=0
node tools/slop-check.mjs "http://127.0.0.1:${PORT}/clean-fixture.html" --preservation-diff "$TMP_OUT/before.json" --out "$TMP_OUT/pres" > "$TMP_OUT/pres.log" 2>&1 || PRES_CODE=$?
if [ "$PRES_CODE" -ne 1 ] || ! grep -q "MSH-10" "$TMP_OUT/pres.log"; then
  echo "FAIL: preservation diff failed to catch MSH-10 deleted heading (exit $PRES_CODE)" >&2
  cat "$TMP_OUT/pres.log" >&2
  exit 1
fi
echo "ok: preservation diff caught MSH-10 deleted heading"
echo "✓ prove-slop.sh passed"
