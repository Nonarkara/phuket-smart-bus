/** The sums behind the driver's seat (/opsim/drive), apart from the page so they can be tested. */
import { ASSUMED, TRIP_KM, TRIPS_PER_DAY } from "../../engine/tripCost";
import type { TripFix, World } from "../../drive/world";

/** Days a driver works in a year after the days off Thai law requires: a day a week, 13 holidays, 6 days' leave. */
export const DRIVER_DAYS = 365 - 52 - 13 - 6;

/** What a bonus every three months takes when every driver of today's airport line earns it every time. */
export function bonusSums(bonus: number) {
  const shifts = (TRIPS_PER_DAY * TRIP_KM * 365) / ASSUMED.shiftKm;
  const drivers = Math.ceil(shifts / DRIVER_DAYS);
  const perYear = drivers * bonus * 4;
  return { drivers, perYear, perTrip: perYear / (TRIPS_PER_DAY * 365) };
}

export function speedSummary(fixes: readonly TripFix[]) {
  return { total: fixes.length, under60: fixes.filter((f) => f[2] <= 60).length, fastest: Math.round(Math.max(...fixes.map((f) => f[2]))) };
}

/** Rain on the windscreen for rain in a gauge: any rain is seen, 25 mm in an hour is a storm. */
export const rainOf = (mm: number) => (mm <= 0 ? 0 : Math.min(1, 0.2 + (mm / 25) * 0.8));

/** The road's height above the sea as a line across the page, 200 m being the full height. */
export function hillLine(world: Pick<World, "length" | "pose">, w: number, h: number): string {
  const steps = Math.max(2, Math.round(w / 3));
  return Array.from({ length: steps + 1 }, (_, i) => `${i ? "L" : "M"}${((i / steps) * w).toFixed(1)} ${(h - 4 - (world.pose((i / steps) * world.length).y / 200) * (h - 10)).toFixed(1)}`).join("");
}
