/**
 * What the record says to somebody who has never seen it: how long a person
 * really waits, and which printed departures were seen. Counts and means of
 * recorded departures; nothing here is modelled.
 */
import { MIN_DEPARTURES, type ArchiveRow } from "./archive";

export type HourWait = { hour: number; min: number; days: number };
export type SeenDeparture = { at: number; days: (boolean | null)[]; seen: number };

const judged = (rows: readonly ArchiveRow[]) => rows.filter((r) => r.left.length >= MIN_DEPARTURES);

/**
 * The mean wait of a person who turns up at a random minute between a day's
 * first and last bus. Longer gaps catch more people, so this is more than half
 * of the usual gap.
 */
export function randomWait(rows: readonly ArchiveRow[]): number | null {
  let area = 0, time = 0;
  for (const { left } of judged(rows)) for (let i = 1; i < left.length; i++) {
    const gap = left[i]! - left[i - 1]!;
    area += (gap * gap) / 2;
    time += gap;
  }
  return time > 0 ? area / time : null;
}

/** The same, by the hour the person turns up. An hour with no later bus on half the days or more is left out. */
export function waitByHour(rows: readonly ArchiveRow[]): HourWait[] {
  const days = judged(rows);
  if (days.length === 0) return [];
  const firsts = days.map((r) => r.left[0]!).sort((a, b) => a - b);
  const opens = Math.floor(firsts[firsts.length >> 1]! / 60);
  const out: HourWait[] = [];
  for (let hour = opens; hour < 27; hour++) {
    let sum = 0, n = 0, withBus = 0;
    for (const { left } of days) {
      const waits = Array.from({ length: 60 }, (_, m) => hour * 60 + m).flatMap((at) => { const next = left.find((l) => l >= at); return next === undefined ? [] : [next - at]; });
      if (waits.length < 60) continue;
      withBus += 1;
      n += 60;
      for (const w of waits) sum += w;
    }
    if (withBus > days.length / 2) out.push({ hour, min: sum / n, days: withBus });
  }
  return out;
}

/** A bus counts for a printed departure when it left within this many minutes of it (half the airport's half hour). */
export const SEEN_WITHIN = 15;

/** For each printed departure, the days on which a bus was seen leaving for it. A bus counts for one departure, its nearest. Null = a day not judged. */
export function seenByDeparture(rows: readonly ArchiveRow[], printed: readonly number[]): SeenDeparture[] {
  const perDay = rows.map((r) => {
    if (r.left.length < MIN_DEPARTURES) return null;
    const hit = new Set<number>();
    for (const l of r.left) {
      const near = printed.reduce((a, p) => (Math.abs(p - l) < Math.abs(a - l) ? p : a), printed[0]!);
      if (Math.abs(near - l) <= SEEN_WITHIN) hit.add(near);
    }
    return hit;
  });
  return printed.map((at) => {
    const days = perDay.map((d) => (d ? d.has(at) : null));
    return { at, days, seen: days.filter(Boolean).length };
  });
}
