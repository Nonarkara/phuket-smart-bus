/**
 * The planner: edit a day's timetable, then ask two different questions of it.
 *
 *   Tier one — from the timetable alone, no demand data: how many departures,
 *   the gaps between them, the average wait of a rider arriving at random, the
 *   longest gap, how many buses the timetable needs. These are properties of
 *   the TIMETABLE. They do not say riders will come.
 *
 *   Tier two — modelled demand: the same edited timetable run through the
 *   demand engine (runDayScenario) at a low, central and high capture scale.
 *   Demand is modelled, so the answer is a range, never one number.
 *
 * Nothing here touches a real plate and nothing here reads GPS fixes. The
 * starting timetable is either the published one or the day as the buses ran
 * it (the measured supply the simulation already uses).
 *
 * Wording: a gap in the record is "no departure recorded"; this module only
 * ever speaks about a timetable the user is editing, never about what ran.
 */
import { busesNeeded, averageWait, gaps, longestGap } from "@shared/serviceQuality";
import {
  getAirportDepartures,
  getAirportboundTrips,
  getPublishedAirportDepartures,
  getPublishedAirportboundTrips,
  type AirportboundTrip,
} from "./fleetSimulator";
import { AIRPORT_PUBLISHED } from "./publishedRunning";
import { BUS_CAPACITY, partitionDutyChains, runDayScenario, scenarioSupply, TURNAROUND_MIN, type DayScenarioResult } from "./demandSupplyEngine";

export type PlanDir = "fwd" | "rev";
export type PlanSource = "published" | "as-ran";

/** The capture scales behind low / central / high: half the engine's assumption, it, and double. */
export const CAPTURE_SCALES = { low: 0.5, central: 1, high: 2 } as const;

/** A day's Airport-line timetable, both directions, ready to edit. */
export type Scenario = {
  dow: number;
  source: PlanSource;
  /** Airport → Rawai departure minutes (service minutes, sorted). */
  southbound: number[];
  /** Rawai → Airport trips, sorted by departure. */
  northbound: AirportboundTrip[];
  /** Minutes a trip takes in each direction. Added and moved trips run this long. */
  runMin: Record<PlanDir, number>;
};

/** Start from the published timetable, or from the day as the buses ran it. */
export function baseScenario(dow: number, source: PlanSource): Scenario {
  const southbound = source === "published" ? getPublishedAirportDepartures() : getAirportDepartures(dow);
  const northbound = source === "published" ? getPublishedAirportboundTrips() : getAirportboundTrips(dow);
  const medianOf = (xs: number[], fallback: number) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? Math.round(s[s.length >> 1]!) : fallback;
  };
  return {
    dow,
    source,
    southbound: [...southbound].sort((a, b) => a - b),
    northbound: [...northbound].sort((a, b) => a.originDepMin - b.originDepMin),
    runMin: {
      fwd: AIRPORT_PUBLISHED.fwd,
      // The northbound run time of THIS timetable: what its own trips take.
      rev: medianOf(northbound.map((t) => t.airportArriveMin - t.originDepMin).filter((m) => m > 0), AIRPORT_PUBLISHED.rev),
    },
  };
}

/** The four edits. Each returns a new scenario; none changes its input. */
export type Edit =
  | { kind: "add"; dir: PlanDir; atMin: number }
  | { kind: "remove"; dir: PlanDir; atMin: number }
  | { kind: "move"; dir: PlanDir; fromMin: number; toMin: number }
  /** Put a departure in the middle of the longest gap, or of the gap that opens at `afterMin`. */
  | { kind: "fill-gap"; dir: PlanDir; afterMin?: number };

const DAY_END = 1440;
const inDay = (m: number) => Number.isFinite(m) && m >= 0 && m < DAY_END;

const times = (s: Scenario, dir: PlanDir): number[] => (dir === "fwd" ? s.southbound : s.northbound.map((t) => t.originDepMin));

function withTimes(s: Scenario, dir: PlanDir, next: number[]): Scenario {
  const sorted = [...next].sort((a, b) => a - b);
  if (dir === "fwd") return { ...s, southbound: sorted };
  // Keep a northbound trip's own arrival when it did not move; a new or moved one runs the direction's run time.
  // Two trips may leave at the same minute (07:45 from Kata Palm and 07:45 from Rawai), so each keeps its own arrival.
  const arrivals = new Map<number, number[]>();
  for (const t of s.northbound) arrivals.set(t.originDepMin, [...(arrivals.get(t.originDepMin) ?? []), t.airportArriveMin]);
  return {
    ...s,
    northbound: sorted.map((dep) => ({ originDepMin: dep, airportArriveMin: arrivals.get(dep)?.shift() ?? dep + s.runMin.rev })),
  };
}

/** Where `fill-gap` puts its departure: the middle of the chosen gap. Null when there is no gap to fill. */
export function gapMidpoint(s: Scenario, dir: PlanDir, afterMin?: number): number | null {
  const t = times(s, dir);
  let best: { from: number; len: number } | null = null;
  for (let i = 1; i < t.length; i++) {
    const len = t[i]! - t[i - 1]!;
    if (afterMin !== undefined ? t[i - 1] === afterMin : !best || len > best.len) best = { from: t[i - 1]!, len };
  }
  return best && best.len >= 2 ? best.from + Math.round(best.len / 2) : null;
}

/**
 * Apply one edit. An edit that cannot be made (a minute outside the day, a
 * departure that is not there, a second departure at the same minute) returns
 * the scenario unchanged and says why in `error`.
 */
export function applyEdit(s: Scenario, edit: Edit): { scenario: Scenario; error: string | null } {
  const t = times(s, edit.dir);
  const refuse = (error: string) => ({ scenario: s, error });
  switch (edit.kind) {
    case "add":
      if (!inDay(edit.atMin)) return refuse("That minute is outside the day.");
      if (t.includes(edit.atMin)) return refuse("There is already a departure at that minute.");
      return { scenario: withTimes(s, edit.dir, [...t, edit.atMin]), error: null };
    case "remove":
      if (!t.includes(edit.atMin)) return refuse("There is no departure at that minute.");
      if (t.length <= 1) return refuse("The last departure of a direction cannot be removed.");
      return { scenario: withTimes(s, edit.dir, t.filter((_, i) => i !== t.lastIndexOf(edit.atMin))), error: null };
    case "move": {
      if (!t.includes(edit.fromMin)) return refuse("There is no departure at that minute.");
      if (!inDay(edit.toMin)) return refuse("That minute is outside the day.");
      if (edit.toMin !== edit.fromMin && t.includes(edit.toMin)) return refuse("There is already a departure at that minute.");
      // A moved northbound trip keeps its running time: its arrival moves with it.
      const moved = withTimes(s, edit.dir, t.map((m, i) => (i === t.lastIndexOf(edit.fromMin) ? edit.toMin : m)));
      if (edit.dir === "rev") {
        const old = s.northbound.filter((x) => x.originDepMin === edit.fromMin).at(-1)!;
        const trip = moved.northbound.find((x) => x.originDepMin === edit.toMin)!;
        trip.airportArriveMin = edit.toMin + (old.airportArriveMin - old.originDepMin);
      }
      return { scenario: moved, error: null };
    }
    case "fill-gap": {
      const at = gapMidpoint(s, edit.dir, edit.afterMin);
      if (at === null) return refuse("There is no gap to fill.");
      return applyEdit(s, { kind: "add", dir: edit.dir, atMin: at });
    }
  }
}

// ── tier one: the timetable's own properties ──────────────────────────────

export type DirectionQuality = {
  departures: number;
  gapsMin: number[];
  /** Average wait of a rider arriving at random, minutes. Null under two departures. */
  averageWaitMin: number | null;
  longestGapMin: number | null;
};

export type TierOne = {
  fwd: DirectionQuality;
  rev: DirectionQuality;
  /** Buses the timetable needs to run: duty chains of the southbound departures (a bus is back at the curb every ~312 min). */
  busesRequired: number;
};

const quality = (departures: number[]): DirectionQuality => {
  const g = gaps(departures);
  return { departures: departures.length, gapsMin: g, averageWaitMin: averageWait(g), longestGapMin: longestGap(g) };
};

/** What the timetable gives a rider, from the timetable alone. No demand is used. */
export function tierOne(s: Scenario): TierOne {
  return {
    fwd: quality(times(s, "fwd")),
    rev: quality(times(s, "rev")),
    busesRequired: partitionDutyChains(s.southbound).length,
  };
}

/** Buses needed to hold a target gap in both legs of the round trip. */
export function busesForGap(s: Scenario, targetGapMin: number): number | null {
  return busesNeeded(targetGapMin, s.runMin.fwd + s.runMin.rev + TURNAROUND_MIN);
}

// ── tier two: modelled demand, as a range ─────────────────────────────────

export type TierTwo = Record<keyof typeof CAPTURE_SCALES, DayScenarioResult>;

/** The edited timetable through the demand engine at low, central and high capture. Modelled. */
export function tierTwo(s: Scenario): TierTwo {
  const run = (captureScale: number) => runDayScenario(s.dow, { southbound: s.southbound, northbound: s.northbound, captureScale });
  return { low: run(CAPTURE_SCALES.low), central: run(CAPTURE_SCALES.central), high: run(CAPTURE_SCALES.high) };
}

// ── the day plan: three questions, hour by hour ───────────────────────────

export const MAX_ADDED_BUSES = 24;

/** Added buses leave the airport only inside the hours the published timetable runs (first to last southbound departure). */
const serviceWindow = () => {
  const pub = getPublishedAirportDepartures();
  const north = getPublishedAirportboundTrips().map((t) => t.originDepMin);
  return { from: Math.min(...pub), to: Math.max(...pub), northFrom: Math.min(...north), northTo: Math.max(...north) };
};

export type Band = { low: number; central: number; high: number };

export type PlanHour = {
  hour: number;
  /** Riders the service as it stands does not carry this hour. Modelled. */
  missed: Band;
  /** What is still missed after the recommended regular buses. Modelled. */
  residual: Band;
  /** Whole 25-seat trips of on-demand service that residual would fill, both ends together. Modelled. */
  onDemandTrips: Band;
  /** The same, split by the end the riders stand at. `in` = airport curb, `out` = the island, booked at the hour they would set off by road. */
  end: {
    in: { missed: Band; residual: Band; onDemandTrips: Band };
    out: { missed: Band; residual: Band; onDemandTrips: Band };
  };
};

export type PlanDay = {
  dow: number;
  source: PlanSource;
  /** Regular buses to add: each must carry enough to cover its own day's cost. `low` is judged at half the modelled demand (a bus that pays even then), `high` at double. */
  recommendedBand: { low: number; central: number; high: number };
  /** The most buses the engine can still place: past this the timetable has no free 20-minute slot, so a larger number says nothing about demand. */
  scheduleFullAt: number;
  /** Per band: did the demand estimate itself find a stopping point (a bus that stops paying) below the engine's own limit? If not, it cannot settle the number. */
  settled: { low: boolean; central: boolean; high: boolean };
  /** The number to commit to: the low end. Everything above it is on-demand or a decision for the operator. */
  recommendedBuses: number;
  /** Per added bus 0…MAX: riders carried and missed, as a range. */
  curve: { buses: number; boarded: Band; missed: Band }[];
  hours: PlanHour[];
  missedTotal: Band;
  residualTotal: Band;
  onDemandTotal: Band;
  /** The day's totals at each end: riders missed now, still missed after the recommended buses, and on-demand trips. */
  endTotals: Record<"in" | "out", { missed: Band; residual: Band; onDemandTrips: Band }>;
  /** Minute the first Rawai → Airport trip of the starting timetable reaches the airport. */
  firstAirportArrivalMin: number;
  /** Hours (0–23) in which central on-demand trips are at least one. */
  onDemandHours: number[];
  /** The timetable before any bus is added, and after the recommended ones. */
  start: Scenario;
  recommended: Scenario;
};

const band = (f: (scale: number) => number): Band => ({
  low: f(CAPTURE_SCALES.low),
  central: f(CAPTURE_SCALES.central),
  high: f(CAPTURE_SCALES.high),
});

/**
 * The three questions for one weekday, from the supply in force (the day as
 * the buses ran it, or the published timetable — whichever is installed in
 * the fleet simulator) and the modelled demand range.
 *
 *   1. riders missed today, per hour
 *   2. regular buses to add — the last one that still pays for its own day
 *   3. on-demand trips — what is still missed in an hour after that, in whole bus loads
 */
export function planDay(dow: number, source: PlanSource, dailyBusCostThb: number, fareThb: number): PlanDay {
  const runs = Array.from({ length: MAX_ADDED_BUSES + 1 }, (_, buses) => {
    const supply = scenarioSupply(dow, buses, serviceWindow());
    return {
      buses,
      supply,
      at: (scale: number) => runDayScenario(dow, { ...supply, captureScale: scale }),
    };
  });
  const curve = runs.map((r) => ({
    buses: r.buses,
    boarded: band((s) => r.at(s).boarded),
    missed: band((s) => r.at(s).lost),
  }));

  const payingBuses = (key: keyof Band) => {
    let n = 0;
    for (let k = 1; k <= MAX_ADDED_BUSES; k++) {
      if ((curve[k]!.boarded[key] - curve[k - 1]!.boarded[key]) * fareThb >= dailyBusCostThb) n = k;
      else break;
    }
    return n;
  };
  const recommendedBand = { low: payingBuses("low"), central: payingBuses("central"), high: payingBuses("high") };
  const recommendedBuses = recommendedBand.low;
  let scheduleFullAt = 0;
  for (let k = 1; k <= MAX_ADDED_BUSES; k++) if (runs[k]!.supply.southbound.length > runs[k - 1]!.supply.southbound.length) scheduleFullAt = k;
  const settled = {
    low: recommendedBand.low < scheduleFullAt,
    central: recommendedBand.central < scheduleFullAt,
    high: recommendedBand.high < scheduleFullAt,
  };

  const base = runs[0]!;
  const rec = runs[recommendedBuses]!;
  const trips = (n: number) => Math.floor(n / BUS_CAPACITY);
  const endOf = (key: "in" | "out", hour: number) => ({
    missed: band((s) => base.at(s).lostByHourEnd[key][hour]!),
    residual: band((s) => rec.at(s).lostByHourEnd[key][hour]!),
    onDemandTrips: band((s) => trips(rec.at(s).lostByHourEnd[key][hour]!)),
  });
  const hours: PlanHour[] = Array.from({ length: 24 }, (_, hour) => {
    const end = { in: endOf("in", hour), out: endOf("out", hour) };
    return {
      hour,
      missed: band((s) => base.at(s).lostByHour[hour]!),
      residual: band((s) => rec.at(s).lostByHour[hour]!),
      // Whole loads at each end: a bus does not carry the airport's queue and Rawai's together.
      onDemandTrips: band((s) => trips(rec.at(s).lostByHourEnd.in[hour]!) + trips(rec.at(s).lostByHourEnd.out[hour]!)),
      end,
    };
  });
  const sum = (pick: (h: PlanHour) => Band): Band => ({
    low: hours.reduce((a, h) => a + pick(h).low, 0),
    central: hours.reduce((a, h) => a + pick(h).central, 0),
    high: hours.reduce((a, h) => a + pick(h).high, 0),
  });

  return {
    dow,
    source,
    recommendedBand,
    scheduleFullAt,
    settled,
    recommendedBuses,
    curve,
    hours,
    endTotals: {
      in: { missed: sum((h) => h.end.in.missed), residual: sum((h) => h.end.in.residual), onDemandTrips: sum((h) => h.end.in.onDemandTrips) },
      out: { missed: sum((h) => h.end.out.missed), residual: sum((h) => h.end.out.residual), onDemandTrips: sum((h) => h.end.out.onDemandTrips) },
    },
    firstAirportArrivalMin: Math.min(...baseScenario(dow, source).northbound.map((t) => t.airportArriveMin)),
    missedTotal: sum((h) => h.missed),
    residualTotal: sum((h) => h.residual),
    onDemandTotal: sum((h) => h.onDemandTrips),
    onDemandHours: hours.filter((h) => h.onDemandTrips.central >= 1).map((h) => h.hour),
    start: { ...baseScenario(dow, source), southbound: base.supply.southbound, northbound: base.supply.northbound },
    recommended: { ...baseScenario(dow, source), southbound: rec.supply.southbound, northbound: rec.supply.northbound },
  };
}
