/**
 * The airport line's day as lines: one line per bus run, where the bus was at
 * each minute. The Trips screen draws them beside the road.
 *
 * They come from the research archive, so every line is made of positions the
 * bus sent. The archive keeps only positions on the line's own road, so a hole
 * is either a silent tracker or a bus on another street (every airport-bound
 * bus has one at Patong). The hole is kept as a hole.
 */
import type { Departure, LineDay, Trip } from "@shared/research";
import { serviceMinute } from "@shared/research";
import { PUBLISHED_DEPARTURES } from "@shared/serviceRecord";
import { LINES } from "../components/v2/fleetRows";
import { getAirportDepartures, getMeasuredAirportSupply } from "./fleetSimulator";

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

/** When the simulated day's buses leave each end, in the supply in force. A trip that starts on the road (Kata Palm, mornings) is not a bus from Rawai. */
export function getReplayDepartures(): { airport: number[]; rawai: number[] } {
  return { airport: getAirportDepartures(), rawai: getMeasuredAirportSupply()?.fromRawai ?? PUBLISHED_DEPARTURES.rev };
}
