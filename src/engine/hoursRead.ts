/** Reading one modelled hour, each way apart, the way HoursDrawing draws it. */
import type { HourlyBalance } from "./v2OpsPanel";

export type HourSide = { way: "fwd" | "rev"; wanted: number; carried: number; missed: number; seats: number };

export const sidesOf = (r: HourlyBalance): [HourSide, HourSide] => [
  { way: "fwd", wanted: r.busEligiblePax, carried: r.capturedPax, missed: r.abandonedPax, seats: r.busSeats },
  { way: "rev", wanted: r.outEligiblePax, carried: r.outCapturedPax, missed: r.outLostPax, seats: r.outSeats },
];

/** The hour with the most riders missed among those before `until`, on the service day's side of 03:00 when it is not over. Null when none was missed. */
export function worstHour(rows: readonly HourlyBalance[], until: number): HourlyBalance | null {
  const from = until < 24 ? 3 : 0;
  return rows.filter((r) => r.hour >= from && r.hour < until && r.abandonedPax + r.outLostPax > 0)
    .reduce<HourlyBalance | null>((a, r) => (a && a.abandonedPax + a.outLostPax >= r.abandonedPax + r.outLostPax ? a : r), null);
}

/** Who was missed in an hour, in words. */
export function hoursText(r: HourlyBalance): string {
  const from = r.abandonedPax && `${r.abandonedPax.toLocaleString("en-GB")} missed at the airport`;
  const to = r.outLostPax && `${r.outLostPax.toLocaleString("en-GB")} missed going to it`;
  return from && to ? `${from}, ${to}` : from || `${r.outLostPax.toLocaleString("en-GB")} missed going to the airport`;
}
