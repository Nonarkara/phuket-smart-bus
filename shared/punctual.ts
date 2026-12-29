/**
 * The airport line against its printed timetable, stop by stop. Pure: raw fixes
 * of one bus-day in, the runs it made and the minute it passed each stop out.
 * scripts/build-punctual.mts reads the whole record through it.
 *
 * Rules, each said on the page:
 *   run      from leaving one terminal's 1 km zone, or first being seen on the
 *            road, to the other terminal's zone. Broken by 15 silent minutes.
 *   passed   the moment a bus is 150 m beyond the stop, between two fixes at
 *            most 5 minutes apart. A bus that waits at the stop has not passed.
 *            The coast road never doubles back in latitude at these stops, so
 *            the crossing is one of latitude; Patong's two one-way streets are
 *            then one place.
 *   printed  a run that left its terminal within 10 minutes of a printed
 *            departure is that trip. Its record starts at the zone's edge,
 *            about 2 minutes after the kerb.
 */
export type Fix = { ms: number; lat: number; lng: number };
export type Way = "fwd" | "rev";

export const AIRPORT = { lat: 8.108179, lng: 98.306599 };
export const RAWAI = { lat: 7.772325, lng: 98.321846 };
const ZONE_M = 1000;
const SILENT_MS = 15 * 60_000;
const BRACKET_MS = 5 * 60_000;
const LONGEST_MS = 6 * 3_600_000;
const BEYOND_DEG = 150 / 110_570;
export const MATCH_MIN = 10;
export const ZONE_LAG_MIN = 2;

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 110_570, (a.lng - b.lng) * 110_250);

export type Run = {
  way: Way;
  /** Last fix in the terminal it left; null when it was first seen on the road (five trips a day start at Kata Palm). */
  leftMs: number | null;
  /** First fix within 1 km of the terminal it reached; null when it was lost or turned back before that. */
  reachedMs: number | null;
  fixes: Fix[];
};

/** Cut one bus-day, in time order, at the terminals and at silences. */
export function runsOf(fixes: readonly Fix[]): Run[] {
  const at = (f: Fix): Way | null => (metres(f, AIRPORT) < ZONE_M ? "fwd" : metres(f, RAWAI) < ZONE_M ? "rev" : null); // the way a bus standing here will leave
  const runs: Run[] = [];
  let from: { end: Way; fix: Fix } | null = null;
  let road: Fix[] = [];
  const close = (reached: { end: Way; fix: Fix } | null) => {
    const first = from?.fix ?? road[0], last = reached?.fix ?? road.at(-1);
    // A bus that came back to the terminal it left has not run the line.
    if (road.length && first && last && !(from && reached && from.end === reached.end) && last.ms - first.ms <= LONGEST_MS) {
      const way: Way = from ? from.end : reached ? (reached.end === "fwd" ? "rev" : "fwd") : last.lat < first.lat ? "fwd" : "rev";
      runs.push({ way, leftMs: from?.fix.ms ?? null, reachedMs: reached?.fix.ms ?? null, fixes: [...(from ? [from.fix] : []), ...road, ...(reached ? [reached.fix] : [])] });
    }
    road = [];
  };
  let before: Fix | null = null;
  for (const f of fixes) {
    if (before && f.ms - before.ms > SILENT_MS) { close(null); from = null; }
    const end = at(f);
    if (end) { close({ end, fix: f }); from = { end, fix: f }; } else road.push(f);
    before = f;
  }
  close(null);
  return runs;
}

/** When this run had passed the stop, or null when no two close fixes say so. */
export function passedMs(run: Run, stopLat: number): number | null {
  const gate = stopLat + (run.way === "rev" ? BEYOND_DEG : -BEYOND_DEG);
  const side = (f: Fix) => (run.way === "rev" ? f.lat >= gate : f.lat <= gate);
  for (let i = run.fixes.length - 1; i > 0; i--) {
    const a = run.fixes[i - 1]!, b = run.fixes[i]!;
    if (side(a) || !side(b)) continue;
    return b.ms - a.ms > BRACKET_MS ? null : a.ms + ((gate - a.lat) / (b.lat - a.lat)) * (b.ms - a.ms);
  }
  return null;
}

/** The printed departure this run made, by the minute its record starts. */
export function printedTrip<T extends { depart: number }>(trips: readonly T[], leftMin: number): T | null {
  const near = trips.reduce<T | null>((a, t) => (!a || Math.abs(t.depart + ZONE_LAG_MIN - leftMin) < Math.abs(a.depart + ZONE_LAG_MIN - leftMin) ? t : a), null);
  return near && Math.abs(near.depart + ZONE_LAG_MIN - leftMin) <= MATCH_MIN ? near : null;
}
