import { atMinute } from "./demandSupplyEngine";
import { getBangkokNowFractionalMinutes } from "./time";

/** The service day starts at 03:00, like the record it is read beside. */
const SERVICE_START = 180;

export type MissedHour = { hour: number; riders: number };

/** Riders the model says nobody carried since 03:00, both directions, by hour. The hours always add up to `total`. */
export function missedToday(nowMin: number): { total: number; hours: MissedHour[] } {
  const lost = (min: number) => { const f = atMinute(min); return f.abandonedCum + f.outLostCum; };
  const hours: MissedHour[] = [];
  for (let from = SERVICE_START; from < nowMin; from += 60) {
    hours.push({ hour: from / 60, riders: lost(Math.min(nowMin, from + 60)) - lost(from) });
  }
  return { total: hours.reduce((sum, h) => sum + h.riders, 0), hours };
}

/** Two figures are all an estimate can carry: 1,830 is said as 1,800. */
export function twoFigures(n: number): number {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1);
  return Math.round(n / unit) * unit;
}

/**
 * The service day runs to 03:00 and the model's day ends at midnight, so between
 * the two the count is the one this screen last held for the day that is ending.
 * A screen that was not open before midnight holds none and shows none.
 */
const KEPT = "now:missed";
export type Missed = { riders: number; against: string };

export function missedForServiceDay(serviceDate: string, against: string, nowMin = getBangkokNowFractionalMinutes()): Missed | null {
  try {
    if (nowMin < SERVICE_START) {
      const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null") as (Missed & { date: string }) | null;
      return kept?.date === serviceDate && kept.riders > 0 ? { riders: kept.riders, against: kept.against } : null;
    }
    const { total } = missedToday(nowMin);
    localStorage.setItem(KEPT, JSON.stringify({ date: serviceDate, riders: total, against }));
    return total > 0 ? { riders: total, against } : null;
  } catch {
    // No storage: the live count still stands, the kept one does not exist.
    const total = nowMin < SERVICE_START ? 0 : missedToday(nowMin).total;
    return total > 0 ? { riders: total, against } : null;
  }
}
