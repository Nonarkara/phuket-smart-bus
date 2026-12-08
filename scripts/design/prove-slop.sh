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
  const route = req.url.split('?')[0];
  const name = ['/', '/toolkit'].includes(route) ? 'render-fixture.html' : path.basename(route);
  const file = path.join(dir, name);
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
echo "── 4. Route and map controls ──"
check_render() {
  local name="$1" expected_code="$2" url="$3" code=0
  shift 3
  node tools/slop-check.mjs "$url" --out "$TMP_OUT/$name" "$@" > "$TMP_OUT/$name.log" 2>&1 || code=$?
  if [ "$code" -ne "$expected_code" ]; then
    echo "FAIL: $name returned $code; expected $expected_code" >&2
    cat "$TMP_OUT/$name.log" >&2
    exit 1
  fi
}
check_render empty 2 "http://127.0.0.1:$PORT/render-fixture.html"
check_render wrong 2 "http://127.0.0.1:$PORT/render-fixture.html?case=map" --expect .expected-route
check_render obscured 1 "http://127.0.0.1:$PORT/render-fixture.html?case=obscured" --map
check_render active 0 "http://127.0.0.1:$PORT/render-fixture.html?case=map" --map --expect .route-content
check_render transparent 0 "http://127.0.0.1:$PORT/render-fixture.html?case=transparent" --map
check_render toolkit 1 "http://127.0.0.1:$PORT/toolkit?case=toolkit"
node -e '
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const dir = process.argv[1];
  const read = (name) => JSON.parse(fs.readFileSync(`${dir}/${name}/findings.json`));
  for (const name of ["empty", "wrong"]) {
    const report = read(name);
    assert.equal(report.findings.filter(f => f.pattern === "RENDER-01" && f.severity === "S0").length, 5);
  }
  const obscured = read("obscured").findings.filter(f => f.pattern === "MP-01");
  assert.equal(obscured.length, 5);
  assert.ok(obscured.every(f => f.evidence.firstScreenPct === 0 && f.evidence.coveredPct >= 75));
  for (const name of ["active", "transparent"]) {
    const active = read(name).advisory.filter(f => f.pattern === "MP-01");
    assert.equal(active.length, 5);
    assert.ok(active.every(f => f.evidence.firstScreenPct >= 75 && f.evidence.maps.length === 1 &&
      f.evidence.maps[0].includes(".active")));
  }
  const toolkit = read("toolkit").findings.filter(f => f.pattern === "CH-TOOLKIT");
  assert.equal(toolkit.length, 5);
  assert.ok(toolkit.some(f => f.viewport === 390 && f.evidence.height === 196));
  assert.ok(toolkit.some(f => f.viewport === 1440 && f.evidence.height === 96));
' "$TMP_OUT"
echo "ok: empty and wrong routes blocked; opaque overlay and original masthead rejected; active map passed"

echo "── 5. Rider map exception stays within its scope ──"
node -e '
  const waiver = require("./slop-allowlist.json").find(x => x.pattern === "MP-01");
  require("node:fs").writeFileSync(process.argv[1], JSON.stringify([{ ...waiver, hostname: "bus.localhost" }]));
' "$TMP_OUT/rider-waiver.json"
check_render rider 1 "http://bus.localhost:$PORT/?case=rider" --map --allowlist "$TMP_OUT/rider-waiver.json"
check_render other-route 1 "http://bus.localhost:$PORT/render-fixture.html?case=rider" --map --allowlist "$TMP_OUT/rider-waiver.json"
node -e '
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const report = name => JSON.parse(fs.readFileSync(`${process.argv[1]}/${name}/findings.json`));
  assert.deepEqual(report("rider").advisory.filter(f => f.pattern === "MP-01" && f.evidence.allowlisted).map(f => f.viewport), [320,390,768]);
  assert.deepEqual(report("rider").findings.filter(f => f.pattern === "MP-01").map(f => f.viewport), [1024,1440]);
  assert.equal(report("other-route").findings.filter(f => f.pattern === "MP-01").length, 5);
' "$TMP_OUT"
echo "ok: the rider exception applies only to its phone route and rendered home mode"
echo "✓ prove-slop.sh passed"
