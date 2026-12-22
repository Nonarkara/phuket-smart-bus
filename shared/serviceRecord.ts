/**
 * What the record can say about a day's service beyond its trips: the runs
 * that stopped short, and the published departures no tracker recorded.
 *
 * Both come from the same analysis the service endpoint already projects
 * (shared/research.ts, rules v3) and from the official timetable. The rules
 * are the paper's, moved into shared/serviceQuality.ts so the console and the
 * paper read one definition.
 *
 * WORDING THAT MUST SURVIVE: a departure with no record is "no departure
 * recorded", never "did not run". A tracker that goes quiet looks the same as
 * a bus that never left, and nothing here can tell them apart.
 */
import airportToRawai from "../src/data/timetables/airport-to-rawai.json" with { type: "json" };
import rawaiToAirport from "../src/data/timetables/rawai-to-airport.json" with { type: "json" };
import { serviceDayWindow, serviceMinute, type LineDay, type ResearchDay } from "./research.js";
import { classifyRun, matchToSchedule } from "./serviceQuality.js";

/** A published slot and a recorded departure pair only inside this window — the paper's MATCH_WINDOW_MIN. */
export const MATCH_WINDOW_MIN = 15;
/** A bus seen this long after leaving, with no next departure, has had time to arrive: Rawai trips run ≤ 199 min. */
export const SETTLED_MIN = 210;
export const AIRPORT_ROUTE = "rawai-airport";

type Timetable = { stops: unknown[]; departures: { trip: number; times: (string | null)[] }[] };

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h! * 60 + m!; };

/** Published departures from the line's own terminal, in service minutes (00:15 is 1455). */
function fromTerminal(tt: Timetable): number[] {
  const out: number[] = [];
  for (const dep of tt.departures) {
    if (!dep.times[0]) continue; // a trip that starts mid-line (Kata Palm) is not a terminal departure
    const m = toMin(dep.times[0]);
    out.push(m < 180 ? m + 1440 : m);
  }
  return out.sort((a, b) => a - b);
}

export const PUBLISHED_DEPARTURES = {
  fwd: fromTerminal(airportToRawai as Timetable),
  rev: fromTerminal(rawaiToAirport as Timetable),
};

export type ShortRun = { plate: string; departMin: number; maxKm: number };

export type ServiceLineExtras = {
  /** Airport departures that went 40 km or more and stopped short of Rawai, once the bus has had time to arrive. */
  shortRuns: ShortRun[];
  /** Published departure minutes (service minutes) with no departure recorded within the window; null when the line reported nothing that day. */
  unrecorded: { fwd: number[]; rev: number[]; windowMin: number } | null;
};

const round1 = (v: number) => Math.round(v * 10) / 10;

export function shortRunsOf(line: LineDay, dayStartMs: number, finished: boolean): ShortRun[] {
  const endKm = line.lengthM / 1000 - 1;
  const out: ShortRun[] = [];
  for (const dep of line.departures.filter((d) => d.dir === "fwd")) {
    const completed = line.trips.some((t) => t.plate === dep.plate && t.dir === "fwd" && Math.abs(t.departMs - dep.departMs) < 12_000);
    if (completed) continue;
    const depMin = serviceMinute(dep.departMs, dayStartMs);
    const next = line.departures
      .filter((d) => d.plate === dep.plate && d.departMs > dep.departMs)
      .map((d) => serviceMinute(d.departMs, dayStartMs))
      .sort((a, b) => a - b)[0] ?? Infinity;
    const points = line.buses.find((b) => b.plate === dep.plate)?.points ?? [];
    const lastSeen = points.reduce((m, p) => Math.max(m, p[0]), -Infinity);
    // A bus still on its way is not a short run yet.
    if (!finished && next === Infinity && lastSeen - depMin < SETTLED_MIN) continue;
    const maxKm = points.filter((p) => p[0] >= depMin && p[0] < next).reduce((m, p) => Math.max(m, p[1]), 0);
    if (classifyRun(maxKm, endKm) === "short-working") out.push({ plate: dep.plate, departMin: depMin, maxKm: round1(maxKm) });
  }
  return out.sort((a, b) => a.departMin - b.departMin);
}

export function unrecordedOf(line: LineDay, dayStartMs: number, finished: boolean, nowMs: number): ServiceLineExtras["unrecorded"] {
  if (line.buses.length === 0) return null;
  const nowMin = serviceMinute(nowMs, dayStartMs);
  const result = { fwd: [] as number[], rev: [] as number[], windowMin: MATCH_WINDOW_MIN };
  for (const dir of ["fwd", "rev"] as const) {
    const observed = line.departures.filter((d) => d.dir === dir).map((d) => serviceMinute(d.departMs, dayStartMs));
    const m = matchToSchedule(observed, PUBLISHED_DEPARTURES[dir], MATCH_WINDOW_MIN);
    // A slot whose window has not closed yet is still ahead, not missing.
    result[dir] = m.unmatchedScheduled.filter((s) => finished || s + MATCH_WINDOW_MIN <= nowMin);
  }
  return result;
}

/** Extras for the lines that have a published per-trip timetable. Today that is the Airport line only. */
export function serviceExtras(day: ResearchDay, finished: boolean, nowMs: number): Record<string, ServiceLineExtras> {
  const dayStartMs = serviceDayWindow(day.date)?.[0];
  const out: Record<string, ServiceLineExtras> = {};
  if (dayStartMs === undefined) return out;
  const line = day.lines.find((l) => l.routeId === AIRPORT_ROUTE);
  if (line) out[AIRPORT_ROUTE] = { shortRuns: shortRunsOf(line, dayStartMs, finished), unrecorded: unrecordedOf(line, dayStartMs, finished, nowMs) };
  return out;
}
