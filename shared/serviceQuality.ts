/**
 * Service-quality rules, one place. Pure functions over times in minutes.
 *
 * The first half is the paper's descriptive statistics, moved here unchanged so
 * the paper and the console read the same definition (paper/src/stats.ts now
 * re-exports them). The second half is new: the waiting-time and gap rules the
 * monitor and the /plan planner share. None of it needs demand data; it reads
 * departure times only.
 */
import { longGapThreshold } from "./insights.js";
export { longGapThreshold };


/** Linear-interpolation quantile (type 7, the R/NumPy default). Null on empty input. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

export const median = (values: readonly number[]) => quantile(values, 0.5);

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Sample standard deviation (n − 1). Null below two values. */
export function sd(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const m = mean(values)!;
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
}

/**
 * Coefficient of variation of headways, cv_h = sd / mean — the TCQSM measure of
 * headway adherence. Null below three headways: two numbers have a spread but
 * not a meaningful one.
 */
export function headwayCv(headways: readonly number[]): number | null {
  if (headways.length < 3) return null;
  const m = mean(headways)!;
  return m > 0 ? sd(headways)! / m : null;
}

/** Gaps between consecutive sorted times. */
export function gaps(times: readonly number[]): number[] {
  const s = [...times].sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 1; i < s.length; i++) out.push(s[i]! - s[i - 1]!);
  return out;
}

export type Summary = { n: number; min: number | null; p15: number | null; p50: number | null; p85: number | null; max: number | null; mean: number | null };

export function summarize(values: readonly number[]): Summary {
  return {
    n: values.length,
    min: values.length ? Math.min(...values) : null,
    p15: quantile(values, 0.15),
    p50: median(values),
    p85: quantile(values, 0.85),
    max: values.length ? Math.max(...values) : null,
    mean: mean(values),
  };
}

/**
 * One-to-one matching of observed times to scheduled times, each pair within
 * `window`, closest pairs first. A greedy nearest-pair match is the usual way
 * to align AVL departures to a timetable when trip IDs are not broadcast.
 */
export function matchToSchedule(
  observed: readonly number[],
  scheduled: readonly number[],
  window: number,
): { pairs: { observed: number; scheduled: number; deviation: number }[]; unmatchedObserved: number[]; unmatchedScheduled: number[] } {
  const candidates: { o: number; s: number; d: number }[] = [];
  observed.forEach((o, oi) => scheduled.forEach((s, si) => {
    const d = Math.abs(o - s);
    if (d <= window) candidates.push({ o: oi, s: si, d });
  }));
  candidates.sort((a, b) => a.d - b.d || a.s - b.s);
  const usedO = new Set<number>();
  const usedS = new Set<number>();
  const pairs: { observed: number; scheduled: number; deviation: number }[] = [];
  for (const c of candidates) {
    if (usedO.has(c.o) || usedS.has(c.s)) continue;
    usedO.add(c.o);
    usedS.add(c.s);
    pairs.push({ observed: observed[c.o]!, scheduled: scheduled[c.s]!, deviation: observed[c.o]! - scheduled[c.s]! });
  }
  pairs.sort((a, b) => a.scheduled - b.scheduled);
  return {
    pairs,
    unmatchedObserved: observed.filter((_, i) => !usedO.has(i)),
    unmatchedScheduled: scheduled.filter((_, i) => !usedS.has(i)),
  };
}

export const round = (v: number | null, digits = 1): number | null =>
  v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** digits) / 10 ** digits;

/* ───────────── Gaps, waits and short runs (console) ───────────── */

/** A run that went this far along the line and stopped short of the end is a short working. */
export const SHORT_WORKING_KM = 40;

/**
 * Average wait of a rider who arrives at random, in minutes: Σg² / 2Σg.
 * Uneven gaps cost more than half the mean gap, because more people arrive
 * during the long ones. A property of the timetable, not of any person's wait.
 * Null when there are no gaps.
 */
export function averageWait(gapMin: readonly number[]): number | null {
  const total = gapMin.reduce((a, g) => a + g, 0);
  if (gapMin.length === 0 || total <= 0) return null;
  return gapMin.reduce((a, g) => a + g * g, 0) / (2 * total);
}

export function longestGap(gapMin: readonly number[]): number | null {
  return gapMin.length ? Math.max(...gapMin) : null;
}

/**
 * The gap open at `nowMin`: minutes since the last departure at or before now.
 * Null before the first departure. `nextMin` is the next one if it is known
 * (a published or planned departure), otherwise null.
 */
export function gapOpenAt(
  departuresMin: readonly number[],
  nowMin: number,
): { lastMin: number; sinceMin: number; nextMin: number | null } | null {
  const s = [...departuresMin].sort((a, b) => a - b);
  let last: number | null = null;
  for (const d of s) if (d <= nowMin) last = d;
  if (last === null) return null;
  const next = s.find((d) => d > nowMin) ?? null;
  return { lastMin: last, sinceMin: nowMin - last, nextMin: next };
}

export type HourGap = { hour: number; days: number; medianGapMin: number | null };

/**
 * Usual gap by hour, from several days of departure times (minutes into the
 * service day). A gap belongs to the hour of the departure that opened it.
 * An hour seen on fewer than `minDays` days is null, not a number.
 */
export function usualGapByHour(departuresByDay: readonly (readonly number[])[], minDays = 3): HourGap[] {
  const perHour = new Map<number, { days: Set<number>; gaps: number[] }>();
  departuresByDay.forEach((deps, day) => {
    const s = [...deps].sort((a, b) => a - b);
    for (let i = 1; i < s.length; i++) {
      const hour = Math.floor(s[i - 1]! / 60);
      const e = perHour.get(hour) ?? { days: new Set<number>(), gaps: [] };
      e.days.add(day);
      e.gaps.push(s[i]! - s[i - 1]!);
      perHour.set(hour, e);
    }
  });
  return [...perHour.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hour, e]) => ({ hour, days: e.days.size, medianGapMin: e.days.size >= minDays ? median(e.gaps) : null }));
}

export type RunOutcome = "reached-end" | "short-working" | "other";

/** What became of a departure by the farthest point it reached along the line. */
export function classifyRun(maxKm: number, endKm: number): RunOutcome {
  if (maxKm >= endKm) return "reached-end";
  if (maxKm >= SHORT_WORKING_KM) return "short-working";
  return "other";
}

/**
 * Buses needed to hold a target gap: ceil(round-trip cycle / gap).
 * Cycle = both running times plus the turnarounds. Null on a non-positive input.
 */
export function busesNeeded(targetGapMin: number, cycleMin: number): number | null {
  if (!(targetGapMin > 0) || !(cycleMin > 0)) return null;
  return Math.ceil(cycleMin / targetGapMin);
}
