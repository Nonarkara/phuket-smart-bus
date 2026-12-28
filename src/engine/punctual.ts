/**
 * The airport line against its printed timetable. Counted from every recorded
 * position by scripts/build-punctual.mts; nothing here is modelled.
 */
import data from "../data/punctual.json";
import type { Way } from "@shared/punctual";

export type Spread = { n: number; early: number; mid: number; late: number };
export type Hour = { hour: number; now: Spread | null; then: Spread | null };
export type Leg = { from: string; to: string; clear: number; hours: Hour[] };
export type ToEnd = { from: string; printed: number; slow: { from: number; to: number; now: Spread; then: Spread | null }; hours: Hour[] };
export type PunctualStop = { id: string; name: string; lat: number; lng: number; n: number; gone: number; come: number };
type Data = {
  from: string; through: string; fixes: number; now: string; then: string;
  months: Record<string, { days: number; leftAirport: number; buses: number }>;
  bangla: { all: Spread; slow: Spread };
  ways: Record<Way, { stops: PunctualStop[]; legs: Leg[]; toEnd: ToEnd[] }>;
};
export const PUNCTUAL = data as Data;
export type { Way };

export const monthName = (iso: string) => new Date(`${iso}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
/** Minutes as people say them: "48 min", "2 h", "1 h 55 min". */
export function span(min: number): string {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}
export const clockHour = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

/** What the usual bus loses on a leg against a clear road, for buses that enter it in this hour. Null where too few did. */
export function lostOn(leg: Leg, hour: number): number | null {
  const at = leg.hours.find((h) => h.hour === hour)?.now;
  return at ? Math.max(0, at.mid - leg.clear) : null;
}
/** The hour in which the usual bus takes longest. */
export const worstHour = (hours: readonly Hour[]) => hours.reduce((a, h) => ((h.now?.mid ?? 0) > (a.now?.mid ?? 0) ? h : a)).hour;
