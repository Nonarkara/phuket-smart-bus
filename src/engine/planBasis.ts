/**
 * What a weekday's plan stands on. One recorded day is one day's luck: a
 * single Saturday gave "+4 buses" and the published timetable gave "+16". So
 * the plan runs on EVERY usable recorded day of that weekday, and reports the
 * typical result and how far it varies.
 *
 *   - a day with too few departures (tracker outage) is left out;
 *   - a day recorded far more thinly than that weekday's usual (< 85% of the
 *     median departures, either direction) is flagged and left out;
 *   - a service day that has not finished is left out;
 *   - fewer than 3 usable days is not a basis: the plan falls back to the
 *     published timetable and says so (a figure with fewer than 3 days
 *     behind it is not shown).
 */
import { leavings, type SlimDay } from "@shared/insights";
import { MIN_DAYS } from "@shared/baseline";
import { measuredSupplyFor } from "./measuredSupply";
import { setMeasuredAirportSupply, type MeasuredAirportSupply } from "./fleetSimulator";
import { baseScenario, planDay, tierOne, type Band, type PlanDay, type PlanSource, type TierOne } from "./planner";

export const THIN_DAY_SHARE = 0.85;

export type DayUse = { date: string; used: boolean; southbound: number; northbound: number; why?: string; supply: MeasuredAirportSupply | null };

const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
};

/** Every recorded day of this weekday, each marked used or left out, with the reason. Newest first. */
export function recordedDaysOf(days: SlimDay[], dow: number, today: string): DayUse[] {
  const mine = days.filter((d) => weekdayOf(d.date) === dow).sort((a, b) => b.date.localeCompare(a.date));
  const rows: DayUse[] = mine.map((d) => {
    const line = d.lines.find((l) => l.routeId === "rawai-airport");
    const southbound = leavings(line, "fwd").length;
    const northbound = line?.reached?.length ?? leavings(line, "rev").length;
    if (d.date >= today) return { date: d.date, used: false, southbound, northbound, why: "the service day had not finished", supply: null };
    const supply = measuredSupplyFor(d);
    if (!supply) return { date: d.date, used: false, southbound, northbound, why: "too few departures (tracker outage)", supply: null };
    return { date: d.date, used: true, southbound, northbound, supply };
  });
  const usual = {
    south: median(rows.filter((r) => r.used).map((r) => r.southbound)),
    north: median(rows.filter((r) => r.used).map((r) => r.northbound)),
  };
  for (const r of rows) {
    if (r.used && (r.southbound < usual.south * THIN_DAY_SHARE || r.northbound < usual.north * THIN_DAY_SHARE)) {
      r.used = false;
      r.why = `recorded thinly (${r.southbound} and ${r.northbound} against a usual ${Math.round(usual.south)} and ${Math.round(usual.north)})`;
    }
  }
  return rows;
}

/** Run one recorded day (or the timetable, with `null`) through the planner. */
export function planOne(dow: number, supply: MeasuredAirportSupply | null, roundTripCostThb: number, fareThb: number): { plan: PlanDay; before: TierOne; after: TierOne } {
  setMeasuredAirportSupply(supply ? { [dow]: supply } : {});
  const source: PlanSource = supply ? "as-ran" : "published";
  const plan = planDay(dow, source, roundTripCostThb, fareThb);
  return { plan, before: tierOne(baseScenario(dow, source)), after: tierOne(plan.recommended) };
}

// ── the typical result and its spread ─────────────────────────────────────

export type Spread = { typical: number; min: number; max: number };
const spreadOf = (xs: number[]): Spread => ({ typical: median(xs), min: Math.min(...xs), max: Math.max(...xs) });
const bandMedian = (bands: Band[]): Band => ({ low: median(bands.map((b) => b.low)), central: median(bands.map((b) => b.central)), high: median(bands.map((b) => b.high)) });

export type PlanSummary = {
  /** Days behind the figures. 1 for the timetable. */
  n: number;
  dow: number;
  /** Typical (median) of each band, and the spread of the central estimate across the days. */
  missedTotal: Band;
  missedCentral: Spread;
  onDemandTotal: Band;
  onDemandCentral: Spread;
  endTotals: PlanDay["endTotals"];
  /** One typical day's timetable before and after the recommended buses, for drawing the runs. */
  example: { start: PlanDay["start"]; recommended: PlanDay["recommended"] };
  /** Typical minute the first Rawai bus reaches the airport. */
  firstAirportArrivalMin: number;
  /** Typical hour: the median of each band across the days. */
  hours: PlanDay["hours"];
  /** Buses that pay at half the modelled demand, over the days where the engine found a stopping point. */
  busesLow: { typical: number; min: number; max: number; settledDays: number } | null;
  busesCentral: { typical: number; min: number; max: number; settledDays: number } | null;
  /** The ledger: typical measures of the timetable now, and after the buses recommended. */
  ledger: { before: TierOne; after: TierOne };
  recommendedBuses: number;
};

const typicalTier = (xs: TierOne[]): TierOne => {
  const q = (pick: (t: TierOne) => number | null) => {
    const v = xs.map(pick).filter((x): x is number => x !== null);
    return v.length ? median(v) : null;
  };
  const dir = (d: "fwd" | "rev") => ({
    departures: q((t) => t[d].departures) ?? 0,
    gapsMin: [],
    averageWaitMin: q((t) => t[d].averageWaitMin),
    longestGapMin: q((t) => t[d].longestGapMin),
  });
  return { fwd: dir("fwd"), rev: dir("rev"), busesRequired: q((t) => t.busesRequired) ?? 0 };
};

/** The service after the added buses: the typical day as it is, plus the change the plan usually makes to a day. Two separate
 * medians can come from two different days, and once said one departure was added where four were drawn. */
export const typicalAfter = (runs: { before: TierOne; after: TierOne }[]): TierOne => {
  const before = typicalTier(runs.map((r) => r.before));
  const moved = (pick: (t: TierOne) => number | null) => {
    const start = pick(before);
    const change = runs.flatMap((r) => { const [a, b] = [pick(r.before), pick(r.after)]; return a === null || b === null ? [] : [b - a]; });
    return start === null || !change.length ? null : start + median(change);
  };
  const dir = (d: "fwd" | "rev") => ({ departures: moved((t) => t[d].departures) ?? 0, gapsMin: [], averageWaitMin: moved((t) => t[d].averageWaitMin), longestGapMin: moved((t) => t[d].longestGapMin) });
  return { fwd: dir("fwd"), rev: dir("rev"), busesRequired: moved((t) => t.busesRequired) ?? 0 };
};

const endMedian = (xs: PlanDay["endTotals"]["in"][]) => ({
  missed: bandMedian(xs.map((x) => x.missed)),
  residual: bandMedian(xs.map((x) => x.residual)),
  onDemandTrips: bandMedian(xs.map((x) => x.onDemandTrips)),
});

/** The recorded day whose answer is nearest the typical one: the day the runs are drawn from. */
function exampleOf(plans: PlanDay[], typicalBuses: number) {
  const centre = median(plans.map((p) => p.missedTotal.central));
  const pick = [...plans].sort((a, b) => Math.abs(a.recommendedBuses - typicalBuses) - Math.abs(b.recommendedBuses - typicalBuses) || Math.abs(a.missedTotal.central - centre) - Math.abs(b.missedTotal.central - centre))[0]!;
  return { start: pick.start, recommended: pick.recommended };
}

export function summarise(dow: number, runs: { plan: PlanDay; before: TierOne; after: TierOne }[]): PlanSummary {
  const plans = runs.map((r) => r.plan);
  const settledOf = (key: "low" | "central") => {
    const ok = plans.filter((p) => p.settled[key]);
    if (ok.length * 2 < plans.length) return null; // fewer than half the days found a stopping point
    const v = ok.map((p) => p.recommendedBand[key]);
    return { ...spreadOf(v), settledDays: ok.length };
  };
  const busesLow = settledOf("low");
  return {
    n: plans.length,
    dow,
    missedTotal: bandMedian(plans.map((p) => p.missedTotal)),
    missedCentral: spreadOf(plans.map((p) => p.missedTotal.central)),
    onDemandTotal: bandMedian(plans.map((p) => p.onDemandTotal)),
    onDemandCentral: spreadOf(plans.map((p) => p.onDemandTotal.central)),
    endTotals: {
      in: endMedian(plans.map((p) => p.endTotals.in)),
      out: endMedian(plans.map((p) => p.endTotals.out)),
    },
    example: exampleOf(plans, busesLow ? busesLow.typical : median(plans.map((p) => p.recommendedBuses))),
    firstAirportArrivalMin: median(plans.map((p) => p.firstAirportArrivalMin)),
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      missed: bandMedian(plans.map((p) => p.hours[hour]!.missed)),
      residual: bandMedian(plans.map((p) => p.hours[hour]!.residual)),
      onDemandTrips: bandMedian(plans.map((p) => p.hours[hour]!.onDemandTrips)),
      end: {
        in: endMedian(plans.map((p) => p.hours[hour]!.end.in)),
        out: endMedian(plans.map((p) => p.hours[hour]!.end.out)),
      },
    })),
    busesLow,
    busesCentral: settledOf("central"),
    ledger: { before: typicalTier(runs.map((r) => r.before)), after: typicalAfter(runs) },
    recommendedBuses: busesLow ? Math.round(busesLow.typical) : Math.round(median(plans.map((p) => p.recommendedBuses))),
  };
}

export { MIN_DAYS };
