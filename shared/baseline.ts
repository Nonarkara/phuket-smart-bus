/**
 * The usual day, per line, direction and weekday — from the record only.
 *
 * Read by the monitor ("today against usual") and by the /plan planner as the
 * starting timetable "as the buses ran it". Built from the small per-day trip
 * projection, never from fixes.
 *
 * WHAT IT COUNTS: recorded departures, the same count the monitor sets against
 * it (complete trips on a loop, which has no departures). Running times come
 * from complete trips. A tracker silent at the terminal leaves no departure, so
 * every figure here can undercount service; the response says so in `basis`.
 *
 * A figure with fewer than MIN_DAYS days behind it is null, not a number.
 */
import { serviceDayWindow, serviceMinute } from "./research.js";
import { leavings, type SlimTrip } from "./insights.js";
import { quantile, usualGapByHour, median } from "./serviceQuality.js";
import type { CachedSlimDay } from "./pace.js";

export const MIN_DAYS = 3;
export const BASELINE_BASIS = "recorded departures; running times from complete trips";

export type BaselineHour = {
  hour: number;
  /** Days on which a trip left in this hour (of the days behind the direction). */
  days: number;
  /** Usual departures in this hour: the median day's count, zero days included. Null under MIN_DAYS days. */
  perDay: number | null;
  /** Usual gap that opens in this hour, minutes. Null under MIN_DAYS days. */
  gapMin: number | null;
};

export type BaselineDir = {
  /** Days of this weekday with at least one recorded trip this way. */
  days: number;
  /** Running time of recorded trips, minutes. Null under MIN_DAYS days. */
  runMin: { median: number; p85: number; trips: number } | null;
  hours: BaselineHour[];
};

export type BaselineLine = { routeId: string; dirs: Record<string, BaselineDir> };

export type Baseline = { dow: number; days: number; basis: string; lines: BaselineLine[] };

/** Day of week (0 = Sunday) of a service date. */
export function dowOfDate(date: string): number {
  return new Date(`${date}T12:00:00+07:00`).getUTCDay();
}

export function buildBaseline(allDays: readonly CachedSlimDay[], dow: number): Baseline {
  const days = allDays.filter((d) => dowOfDate(d.date) === dow);
  const routeIds = [...new Set(days.flatMap((d) => d.lines.map((l) => l.routeId)))].sort();
  const lines: BaselineLine[] = routeIds.map((routeId) => {
    const dirs: Record<string, BaselineDir> = {};
    const dirNames = [...new Set(days.flatMap((d) => d.lines.filter((l) => l.routeId === routeId).flatMap((l) => l.trips.map((t) => t.dir))))].sort();
    for (const dir of dirNames) {
      const perDay: { minutes: number[]; departMin: number[] }[] = [];
      for (const d of days) {
        const start = serviceDayWindow(d.date)?.[0];
        if (start === undefined) continue;
        const line = d.lines.find((l) => l.routeId === routeId);
        if (!line) continue;
        const trips = line.trips.filter((t) => t.dir === dir);
        const left = leavings({ trips: line.trips as SlimTrip[], left: line.left }, dir);
        if (left.length === 0) continue;
        perDay.push({ minutes: trips.map((t) => t.minutes), departMin: left.map((ms) => serviceMinute(ms, start)) });
      }
      const n = perDay.length;
      const mins = perDay.flatMap((p) => p.minutes);
      const gaps = usualGapByHour(perDay.map((p) => p.departMin), MIN_DAYS);
      const hours: BaselineHour[] = [];
      for (let hour = 0; hour < 30; hour++) {
        const counts = perDay.map((p) => p.departMin.filter((m) => Math.floor(m / 60) === hour).length);
        const seen = counts.filter((c) => c > 0).length;
        if (seen === 0) continue;
        const gap = gaps.find((g) => g.hour === hour);
        hours.push({
          hour,
          days: seen,
          perDay: seen >= MIN_DAYS ? median(counts) : null,
          gapMin: gap?.medianGapMin ?? null,
        });
      }
      dirs[dir] = {
        days: n,
        runMin: n >= MIN_DAYS && mins.length > 0 ? { median: Math.round(quantile(mins, 0.5)!), p85: Math.round(quantile(mins, 0.85)!), trips: mins.length } : null,
        hours,
      };
    }
    return { routeId, dirs };
  });
  return { dow, days: days.length, basis: BASELINE_BASIS, lines };
}
