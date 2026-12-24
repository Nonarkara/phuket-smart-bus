/**
 * Several weeks of one line, a row a day: when each recorded bus left each end
 * and how long the next one was in coming. Counts and medians only.
 */
import { hhmm, longGapThreshold, quantile, type SlimDay } from "@shared/insights";

export type Way = "fwd" | "rev" | "lap";
export type ArchiveRow = { date: string; left: number[]; longest: number | null };
export type ArchiveSide = {
  way: Way;
  rows: ArchiveRow[];
  /** A wait longer than this is drawn. An hour, or more on a line that runs hourly. */
  longWaitMin: number;
  /** The middle value of the days' longest waits. Null under three usable days. */
  typicalLongest: number | null;
  /** Days with enough departures to judge, and how many of them had a long wait. */
  judged: number;
  withLongWait: number;
};

/** A day with fewer departures than this is a tracker outage, not a service. */
export const MIN_DEPARTURES = 5;
export const WINDOW_DAYS = 28;

const DAY_MS = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const windowEnding = (through: string, days = WINDOW_DAYS) => Array.from({ length: days }, (_, i) => addDays(through, i - days + 1));

/** Minutes after that date's midnight in Bangkok; a bus leaving at 00:30 is 1470. */
const minuteOf = (ms: number, date: string) => (ms - Date.parse(`${date}T00:00:00+07:00`)) / 60_000;

export function archiveSide(days: readonly SlimDay[], dates: readonly string[], routeId: string, way: Way): ArchiveSide {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const rows = dates.map((date): ArchiveRow => {
    const trips = byDate.get(date)?.lines.find((l) => l.routeId === routeId)?.trips ?? [];
    const left = trips.filter((t) => t.dir === way).map((t) => minuteOf(t.departMs, date)).sort((a, b) => a - b);
    const longest = left.length >= MIN_DEPARTURES ? Math.max(...left.slice(1).map((m, i) => m - left[i]!)) : null;
    return { date, left, longest };
  });
  const usual = quantile(rows.flatMap((r) => r.left.slice(1).map((m, i) => m - r.left[i]!)), 0.5);
  // To the quarter hour, so both ends of one line read alike.
  const longWaitMin = Math.round(longGapThreshold(usual ?? 0) / 15) * 15;
  const longest = rows.flatMap((r) => (r.longest === null ? [] : [r.longest]));
  return {
    way,
    rows,
    longWaitMin,
    typicalLongest: longest.length >= 3 ? quantile(longest, 0.5) : null,
    judged: longest.length,
    withLongWait: longest.filter((m) => m > longWaitMin).length,
  };
}

/** "on every one of the 28 days", "on 9 of 27 days", "on none of the 12 days" */
export function daysText(hit: number, of: number): string {
  if (hit === of) return `on every one of the ${of} days`;
  if (hit === 0) return `on none of the ${of} days`;
  return `on ${hit} of ${of} days`;
}

export const waitText = (from: number, to: number) => `${Math.round(to - from)} min, ${hhmm(from)} to ${hhmm(to)}`;
