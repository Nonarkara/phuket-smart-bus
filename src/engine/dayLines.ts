/**
 * The airport line's day as lines: one line per bus run, where the bus was at
 * each minute. The Now screen draws them beside the road.
 *
 * LIVE reads them from the research archive, so every line is made of
 * positions the bus sent. The archive keeps only positions on the line's own
 * road, so a hole is either a silent tracker or a bus on another street (every
 * airport-bound bus has one at Patong). The hole is kept as a hole. REPLAY samples the same simulated buses that the
 * map shows, so the lines and the map cannot disagree.
 */
import type { Departure, LineDay, Trip } from "@shared/research";
import { projectOnLine, serviceDayWindow, serviceMinute } from "@shared/research";
import { LINES } from "../components/v2/fleetRows";
import { researchPath } from "../lib/paths";
import { getSupplyVersion, getVehiclesNow, SERVICE_START } from "./fleetSimulator";
import { getSimulationDay } from "./opsFlightSchedule";
import { bangkokServiceDate } from "./time";

/** [minute of the service day, metres along the line] */
export type DayPoint = [number, number];
export type BusRun = {
  key: string;
  plate: string;
  dir: "fwd" | "rev";
  /** Stretches seen on the line's road. */
  seen: DayPoint[][];
  /** From the last position before a hole to the first after it. */
  silent: [DayPoint, DayPoint][];
};

export const AIRPORT_LINE = LINES.find((l) => l.routeId === "rawai-airport")!;

/** A tracker sends about once a minute. Past this, and this far, the road between was not seen. */
const SILENT_MIN = 6;
const SILENT_M = 800;

function split(key: string, plate: string, dir: BusRun["dir"], points: DayPoint[]): BusRun | null {
  const run: BusRun = { key, plate, dir, seen: [], silent: [] };
  let part: DayPoint[] = [];
  for (const p of points) {
    const last = part[part.length - 1];
    if (last && p[0] - last[0] > SILENT_MIN && Math.abs(p[1] - last[1]) > SILENT_M) {
      run.seen.push(part);
      run.silent.push([last, p]);
      part = [];
    }
    part.push(p);
  }
  if (part.length) run.seen.push(part);
  return points.length > 1 ? run : null;
}

type AirportDay = Pick<LineDay, "buses" | "lengthM"> & { trips: Trip[]; departures: Departure[] };

/** Every airport-line run in one recorded day. A run still on the road ends at its furthest point. */
export function runsOf(day: AirportDay, dayStartMs: number): BusRun[] {
  const toMetres = (1000 * AIRPORT_LINE.lengthM) / day.lengthM;
  const runs: BusRun[] = [];
  for (const bus of day.buses) {
    const left = new Map<number, { dir: BusRun["dir"]; from: number; to: number | null }>();
    for (const d of day.departures) if (d.plate === bus.plate) left.set(d.departMs, { dir: d.dir, from: serviceMinute(d.departMs, dayStartMs), to: null });
    for (const t of day.trips) if (t.plate === bus.plate && t.dir !== "lap") left.set(t.departMs, { dir: t.dir, from: serviceMinute(t.departMs, dayStartMs), to: serviceMinute(t.arriveMs, dayStartMs) });
    const starts = [...left.values()].sort((a, b) => a.from - b.from);
    starts.forEach((run, i) => {
      const end = run.to ?? starts[i + 1]?.from ?? Infinity;
      let points: DayPoint[] = bus.points.filter(([m]) => m >= run.from - 1 && m <= end + 1).map(([m, km]) => [m, km * toMetres]);
      if (run.to === null && points.length) {
        const ahead = (p: DayPoint) => (run.dir === "fwd" ? p[1] : -p[1]);
        const furthest = points.reduce((best, p, j) => (ahead(p) > ahead(points[best]!) + 50 ? j : best), 0);
        points = points.slice(0, furthest + 1);
      }
      const drawn = split(`${bus.plate} ${run.from}`, bus.plate, run.dir, points);
      if (drawn) runs.push(drawn);
    });
  }
  return runs;
}

/** Today's runs, or null when the archive does not answer for today. */
export async function loadTodayRuns(nowMs = Date.now()): Promise<BusRun[] | null> {
  const date = bangkokServiceDate(nowMs);
  const window = serviceDayWindow(date);
  if (!window) return null;
  try {
    const res = await fetch(`${researchPath("/api/research/day")}?date=${date}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { date?: string; lines?: LineDay[] };
    const line = body.date === date ? body.lines?.find((l) => l.routeId === "rawai-airport") : null;
    if (!line || !Array.isArray(line.buses) || !Array.isArray(line.trips) || !(line.lengthM > 0)) return null;
    return runsOf({ ...line, departures: Array.isArray(line.departures) ? line.departures : [] }, window[0]);
  } catch {
    return null;
  }
}

const REPLAY_END = 26 * 60;
let replay: { key: string; runs: BusRun[] } | null = null;

/** The replayed day's runs, from the simulated buses themselves, every three minutes. */
export function getReplayRuns(): BusRun[] {
  const key = `${getSimulationDay()}:${getSupplyVersion()}`;
  if (replay?.key === key) return replay.runs;
  const trips = new Map<string, { plate: string; dir: BusRun["dir"]; points: DayPoint[] }>();
  for (let m = SERVICE_START; m <= REPLAY_END; m += 3) {
    for (const v of getVehiclesNow(undefined, m, { scheduledOnly: true })) {
      if (v.routeId !== "rawai-airport" || v.vehicleId.startsWith("orange-") || v.tripStartMin == null) continue;
      const dir = v.directionLabel === "Bus to Rawai" ? "fwd" : v.directionLabel === "Bus to Airport" ? "rev" : null;
      if (!dir) continue;
      const id = `${dir} ${v.tripStartMin}`; // the timetable run; the simulator may hand it to another bus
      const trip = trips.get(id) ?? { plate: v.licensePlate, dir, points: [] };
      const at: DayPoint = [m, projectOnLine(AIRPORT_LINE, v.coordinates[0], v.coordinates[1]).alongM];
      const last = trip.points[trip.points.length - 1];
      // Waiting at the kerb before or after the trip is not part of the run.
      if (last && Math.abs(last[1] - at[1]) < 50 && trip.points.length === 1) trip.points[0] = at;
      else if (!last || Math.abs(last[1] - at[1]) >= 50) trip.points.push(at);
      trips.set(id, trip);
    }
  }
  const runs = [...trips].flatMap(([id, t]) => (t.points.length > 1 ? [{ key: id, plate: t.plate, dir: t.dir, seen: [t.points], silent: [] }] : []));
  replay = { key, runs };
  return runs;
}
