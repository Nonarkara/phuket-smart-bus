import { atMinute } from "./demandSupplyEngine";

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
