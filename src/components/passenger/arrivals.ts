/**
 * When will a real bus reach my stop? — pure, from the live tracker plus the
 * trips the research record has already measured.
 *
 *   minutes = road metres still to drive ÷ the pace this line actually ran
 *
 * Pace is the median of recorded end-to-end trips (minutes per km) for the
 * line, direction and hour of day — measured, not the timetable. With no
 * recorded trips there is no pace, and the rider sees the distance only:
 * a minute figure we cannot back is not shown.
 *
 * ponytail: straight-line pace along the route; ignores dwell at stops and a
 * bus that will turn at the terminal and come back. Upgrade path: per-stop
 * medians from `Trip.stopMin`, and add the turnaround leg.
 */
import type { LiveBus } from "@shared/pksbFeed";
import type { SlimDay } from "@shared/insights";
import { quantile } from "@shared/insights";
import { projectOnLine } from "@shared/research";
import { LINES, ON_LINE_M, TERMINAL_ZONE_M, ago, stateOf, type Line, type State } from "../v2/fleetRows";
import { buildPace as buildPaceShared, minPerKm as minPerKmShared, type Pace, type PaceDay } from "@shared/pace";

export type Dir = "fwd" | "rev";
export type Stop = Line["stops"][number];
export type StopRef = { routeId: string; index: number };

/** The inbound bus at a terminal is finishing its run, not a boarding ETA. */
export function boardingDirections(line: Pick<Line, "loop" | "stops">, index: number): Dir[] {
  if (line.loop) return ["fwd", "rev"];
  if (index === 0) return ["fwd"];
  if (index === line.stops.length - 1) return ["rev"];
  return ["fwd", "rev"];
}

/** A bus this close to the stop is "at the stop now". */
export const AT_STOP_M = 150;
/**
 * A bus standing this close to the terminal it was driving to has finished that
 * trip; its next one goes the other way. The tracker keeps the old destination
 * until the bus leaves, so on 2026-12-22 a bus stood at the airport kerb while
 * the airport board said "no live bus on the way". 400 m, not the 1 km terminal
 * zone: on 2026-12-21 waiting buses stood within 300 m of either end, and a bus
 * stopped 900 m out was in traffic.
 */
export const LAYOVER_M = 400;
/** Along-line movement between two polls that counts as a direction. */
export const MOVE_M = 40;

const bkkHour = (ms: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", hour12: false }).format(new Date(ms))) % 24;

// ── pace from recorded trips ───────────────────────────────────────────────
//
// The rules are in shared/pace.ts, and the endpoint that serves the pace
// calls the same function. When the browser computed the medians itself it
// had to download 33 service days — 210 kB, up to fifteen seconds on a cold
// cache — to derive about forty numbers, and a rider's ETA waited for all of
// it. The browser still knows how to build a pace from days (the tests do
// it), so the function is kept here as the bridge from a day's trips to the
// shared one.

export type { Pace } from "@shared/pace";

/** A day's trips, in the shape the shared pace builder reads. */
export function paceDaysFrom(days: SlimDay[]): PaceDay[] {
  return days.map((day) => ({
    lines: day.lines
      .map((l) => {
        const line = LINES.find((x) => x.routeId === l.routeId);
        if (!line) return null;
        return {
          routeId: l.routeId,
          loop: line.loop,
          lengthM: line.lengthM,
          trips: l.trips.map((t) => ({ dir: t.dir, departMs: t.departMs, minutes: t.minutes })),
        };
      })
      .filter((l): l is NonNullable<typeof l> => l !== null),
  }));
}

export function buildPace(days: SlimDay[]): Pace {
  return buildPaceShared(paceDaysFrom(days));
}

export function minPerKm(pace: Pace, routeId: string, dir: Dir, hour: number): number | null {
  const d = LINES.find((l) => l.routeId === routeId)?.loop ? "lap" : dir;
  return minPerKmShared(pace, routeId, d, hour);
}

// ── which way a bus is going ───────────────────────────────────────────────
/** Tracker text first, then movement since the last poll, then the last terminal it left. */
export function directionOf(bus: LiveBus, line: Line, alongM: number, prevAlongM: number | undefined, lastTerminal: string | null | undefined): Dir | null {
  const dest = (bus.destination || "").toLowerCase();
  if (!line.loop && dest) {
    if (dest.includes(line.to.toLowerCase())) return "fwd";
    if (dest.includes(line.from.toLowerCase())) return "rev";
  }
  if (prevAlongM !== undefined) {
    let d = alongM - prevAlongM;
    if (line.loop && Math.abs(d) > line.lengthM / 2) d -= Math.sign(d) * line.lengthM; // wrapped the loop
    if (d > MOVE_M) return "fwd";
    if (d < -MOVE_M) return "rev";
  }
  if (!line.loop && lastTerminal) {
    if (lastTerminal === line.from) return "fwd";
    if (lastTerminal === line.to) return "rev";
  }
  return null;
}

// ── arrivals ───────────────────────────────────────────────────────────────
export type Arrival = {
  plate: string;
  dir: Dir;
  /** Road metres between the bus and the stop. */
  awayM: number;
  /** Null when no trip on this line has been recorded yet. */
  etaMin: number | null;
  state: State;
  fixMs: number;
  /** The terminal a standing bus is waiting at (within TERMINAL_ZONE_M of it) — a layover, not a breakdown. */
  terminal: string | null;
};

export type BusOnLine = { bus: LiveBus; line: Line; alongM: number; dir: Dir | null };

/** Every bus reporting in the last 15 min that sits on a line (within ON_LINE_M of it). */
export function placeBuses(
  buses: readonly LiveBus[],
  nowMs: number,
  routeOf: (b: LiveBus) => string | null,
  prevAlong: ReadonlyMap<string, number>,
  lastTerminalOf: (plate: string) => string | null | undefined,
): BusOnLine[] {
  const out: BusOnLine[] = [];
  for (const bus of buses) {
    const state = stateOf(bus, nowMs);
    if (state === "quiet" || state === "off") continue;
    const line = LINES.find((l) => l.routeId === routeOf(bus));
    if (!line) continue;
    const p = projectOnLine(line, bus.lat, bus.lng);
    if (p.offM > ON_LINE_M) continue;
    out.push({ bus, line, alongM: p.alongM, dir: directionOf(bus, line, p.alongM, prevAlong.get(bus.plate), lastTerminalOf(bus.plate)) });
  }
  return out;
}

export function arrivalsAt(placed: BusOnLine[], ref: StopRef, pace: Pace, nowMs: number): Record<Dir, Arrival[]> {
  const line = LINES.find((l) => l.routeId === ref.routeId);
  const out: Record<Dir, Arrival[]> = { fwd: [], rev: [] };
  const stop = line?.stops[ref.index];
  if (!line || !stop) return out;
  const hour = bkkHour(nowMs);
  for (const p of placed) {
    if (p.line.routeId !== line.routeId || !p.dir) continue;
    const st = stateOf(p.bus, nowMs);
    const layover = !line.loop && st === "standing"
      && (p.dir === "rev" ? p.alongM <= LAYOVER_M : p.alongM >= line.lengthM - LAYOVER_M);
    const dir: Dir = !layover ? p.dir : p.dir === "fwd" ? "rev" : "fwd";
    let away = dir === "fwd" ? stop.alongM - p.alongM : p.alongM - stop.alongM;
    if (line.loop) away = ((away % line.lengthM) + line.lengthM) % line.lengthM;
    if (away < -AT_STOP_M) continue; // already past the stop
    away = Math.max(0, away);
    const perKm = minPerKm(pace, line.routeId, dir, hour);
    // Pace says nothing about a bus that is not moving. Multiplying road
    // distance by the line's median pace for a bus sitting in traffic — or at
    // a stop, or waiting to turn — produces a confident number we cannot
    // back, and it is optimistic in exactly the case the rider most needs it to
    // be right. Same rule as the missing-pace case: show distance, not minutes.
    // Nor does it say when a waiting bus will leave, even from this very stop.
    out[dir].push({
      plate: p.bus.plate,
      dir,
      awayM: away,
      etaMin: layover ? null : away <= AT_STOP_M ? 0 : perKm === null || st === "standing" ? null : (away / 1000) * perKm,
      state: st,
      fixMs: Date.parse(p.bus.updatedAt),
      terminal: st !== "standing" || line.loop ? null : p.alongM <= TERMINAL_ZONE_M ? line.from : p.alongM >= line.lengthM - TERMINAL_ZONE_M ? line.to : null,
    });
  }
  for (const d of ["fwd", "rev"] as const) out[d].sort((a, b) => a.awayM - b.awayM);
  return out;
}

/** "Toward Rawai" / "Toward Airport"; the loop has one direction word per way round. */
export function towardLabel(line: Line, dir: Dir): string {
  if (line.loop) return dir === "fwd" ? "Loop, one way" : "Loop, other way";
  return `Toward ${dir === "fwd" ? line.to : line.from}`;
}

/**
 * What the board says about how current the information is.
 *
 * The relay can answer perfectly while every bus on it has gone quiet: at
 * 03:00 the feed was fetched in a second and the freshest fix it carried was
 * an hour old. The count of buses reporting is already honest about that on
 * its own — a bus that has gone quiet is not counted — and this is the other
 * half of the same sentence: the age of the freshest fix we hold.
 *
 * "updated just now" has to mean the BUSES, not the server that fetched them.
 */
export function feedFreshness(reporting: number, newestFixMs: number | null, nowMs: number): string {
  const age = newestFixMs !== null ? ago(newestFixMs, nowMs) : null;
  if (reporting > 0) {
    return `${reporting} bus${reporting === 1 ? "" : "es"} reporting${age ? ` · last fix ${age}` : ""}`;
  }
  return age ? `No bus reporting · trackers last spoke ${age}` : "No bus reporting · no tracker fix yet";
}

export function nearestStop(lat: number, lng: number): StopRef & { km: number } {
  let best = { routeId: LINES[0]!.routeId, index: 0, km: Infinity };
  for (const l of LINES) {
    l.stops.forEach((s, index) => {
      const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
      const d = Math.hypot((s.lng - lng) * kx, (s.lat - lat) * 110.54);
      if (d < best.km) best = { routeId: l.routeId, index, km: d };
    });
  }
  return best;
}
