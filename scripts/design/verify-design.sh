#!/usr/bin/env bash
# The design gate, run against a DEPLOYED site.
#
# WHY THIS EXISTS
#   The toolkit view once rendered every text element at 13, 15 or 28px,
#   because sixteen of its type declarations named a token the view's scope
#   did not define. A declaration whose var() has no value is invalid at
#   computed-value time: the property silently inherits, so the page lost
#   the hierarchy it had been designed with and NOTHING failed. The same
#   page had three left margins — the header at 24px, the body at 104px —
#   so the top of the page and the page under it looked like two teams'
#   work.
#
#   Those defects are invisible to a screenshot review and invisible to an
#   instrument that only counts RENDERED sizes. These are the checks that
#   see them:
#
#     tokenscope  — no rule may name a type token its scope does not define,
#                   and every scope that defines tokens defines all eight
#     guttercheck — every band of a page starts on the same line
#     offscale    — every size a page renders is a size the scale names
#     typeaudit2  — the ≤8 ramp law, the 11px floor, and no heavy grotesque
#                   posing as type
#
#   Each one is proven to FAIL: tokenscope named 17 dead declarations and
#   guttercheck reported 80px of disagreement against the build that had
#   the bug. An instrument that cannot fail is decoration.
#
#   AND EACH ONE MUST CHECK SOMETHING. The first version of this gate
#   passed the routes to offscale as `--fleet/raw --fleet --study` — flags,
#   not arguments — and offscale drops anything that starts with `--`. It
#   therefore received ZERO routes, reported "total off-scale elements: 0",
#   and the gate printed "ok" for a check that had never run. A green light
#   on a check that checked nothing is the worst outcome a gate can have,
#   because it looks like evidence.
#
#   Usage: scripts/design/verify-design.sh [baseUrl]
set -uo pipefail

BASE="${1:-https://bus.nonarkara.org}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

# The six instruments each pay the settle floor (5s, and up to 9s when the
# network never goes quiet) on every route. Run one after another, that is
# the ~23 minutes inside the deploy job — the step that looks hung. They do
# not depend on each other, so they run together. Each still measures the
# same pages with the same floor; the wall clock is the slowest one, and the
# logs are printed in the same order as the list below.
failed=0
pids=()
logs=()

start() {
  local name="$1"; shift
  local log
  log="$(mktemp)"
  logs+=("$log")
  (
    echo ""
    echo "── $name ──"
    if "$@"; then
      echo "ok: $name"
    else
      echo "FAIL: $name"
      exit 1
    fi
  ) >"$log" 2>&1 &
  pids+=("$!")
}

# The routes the type checks cover. Every route the app serves, so a rule
# that holds on seven of nineteen is not a rule.
#
# The /v2 toolkit VIEW is in the list as well as /v2 itself: the console is
# one route, but the toolkit briefing is a different surface with different
# geometry, and a check that only ever saw the console had never seen it.
ROUTES=(
  "/" "/ops" "/fleet" "/fleet/raw" "/study" "/study/walk" "/study/road" "/research" "/research/day" "/opsim" "/opsim/day" "/opsim/replay" "/opsim/case" "/opsim/drive"
  "/toolkit" "/toolkit#phuket" "/toolkit#evidence" "/toolkit#build"
  "/toolkit#fieldnotes" "/toolkit#paper"
  "/roi" "/driver" "/v2" "/v2?view=toolkit"
  "/governor" "/info" "/more" "/stops" "/pass" "/ride" "/compare"
)

start "type tokens resolve where they are used" \
  node scripts/design/tokenscope.mjs --render --base "$BASE"

start "one left edge per page" \
  node scripts/design/guttercheck.mjs --base "$BASE"

# The routes go as ARGUMENTS. A route that begins with "--" is a flag, and
# offscale drops flags — that is how this check spent a week passing
# nothing at all.
start "every rendered size is on the scale" \
  node scripts/design/offscale.mjs "${ROUTES[@]}" --base "$BASE"

start "nothing hangs off the edge of the screen" \
  node scripts/design/overflow.mjs "${ROUTES[@]}" --base "$BASE"

start "the ramp law, and no grotesque posing as type" \
  env BASE="$BASE" node scripts/design/typeaudit2.mjs

# The spatial-hallucination gate. A layout can be on the type scale, on one
# gutter and inside the viewport and still not explain its own geometry:
# space stretched to fill a container, an element stranded in an empty row,
# a peer set with no leader, a row that breaks where it runs out of room, a
# region that is three screens deep. The instrument measures all of it.
start "the geometry explains itself" \
  node scripts/design/space.mjs "${ROUTES[@]}" --base "$BASE"

for i in "${!pids[@]}"; do
  if ! wait "${pids[$i]}"; then
    failed=$((failed + 1))
  fi
  cat "${logs[$i]}"
  rm -f "${logs[$i]}"
done

echo ""
if [ "$failed" -gt 0 ]; then
  echo "design gate: $failed check(s) FAILED against $BASE" >&2
  exit 1
fi
echo "design gate: all checks pass against $BASE"
