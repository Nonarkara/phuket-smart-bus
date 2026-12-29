/**
 * The Airport line as it actually ran — from the research record — turned into the departure lists the simulation runs on.
 *
 * For each weekday: the most recent recorded day of that weekday with a
 * working record (≥ MIN_TRIPS each way). Southbound = every recorded departure
 * from the airport. Northbound = every bus that came into the airport, the ones
 * that start at Kata included, with the minute it arrived; a bus that left Rawai
 * and went quiet arrives at that day's median trip time.
 *
 * Caveat the UI carries: a tracker that was silent at the terminal leaves no
 * departure, so this can still undercount supply. An old answer without
 * departures falls back to trips recorded end to end, which undercounts more.
 */
import type { SlimDay } from "@shared/insights";
import { leavings, quantile } from "@shared/insights";
import type { MeasuredAirportSupply } from "./fleetSimulator";

/** A day with fewer trips in either direction is treated as a tracker outage, not a service level. */
export const MIN_TRIPS = 5;

const minuteOf = (ms: number, date: string) => Math.round((ms - Date.parse(`${date}T00:00:00+07:00`)) / 60_000);
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** A departure and an arrival this close at the far end are the same bus. */
const SAME_BUS_MIN = 15;

export function measuredSupplyFor(day: SlimDay): MeasuredAirportSupply | null {
  const line = day.lines.find((l) => l.routeId === "rawai-airport");
  const trips = line?.trips ?? [];
  const inDay = (m: number) => m >= 0 && m < 1440;
  const southbound = leavings(line, "fwd").map((ms) => minuteOf(ms, day.date)).filter(inDay);
  const medianUp = quantile(trips.filter((t) => t.dir === "rev").map((t) => t.minutes), 0.5);
  const reached = line?.reached ?? trips.filter((t) => t.dir === "rev").map((t): [number, number] => [t.departMs, t.arriveMs]);
  const quiet = medianUp === null ? [] : leavings(line, "rev")
    .filter((ms) => !reached.some(([from]) => Math.abs(from - ms) <= SAME_BUS_MIN * 60_000))
    .map((ms): [number, number] => [ms, ms + medianUp * 60_000]);
  const northbound = [...reached, ...quiet]
    .map(([from, to]) => ({ originDepMin: minuteOf(from, day.date), airportArriveMin: minuteOf(to, day.date) }))
    .filter((t) => inDay(t.originDepMin) && inDay(t.airportArriveMin))
    .sort((a, b) => a.originDepMin - b.originDepMin);
  const fromRawai = leavings(line, "rev").map((ms) => minuteOf(ms, day.date)).filter(inDay);
  if (southbound.length < MIN_TRIPS || northbound.length < MIN_TRIPS) return null;
  return { date: day.date, southbound, northbound, fromRawai, medianTripMin: quantile(trips.map((t) => t.minutes), 0.5) };
}

/** Latest usable recorded day per weekday (0 = SUN). Weekdays with none stay on the timetable. */
export function measuredSupplyByDow(days: SlimDay[]): Partial<Record<number, MeasuredAirportSupply>> {
  const out: Partial<Record<number, MeasuredAirportSupply>> = {};
  for (const day of [...days].sort((a, b) => b.date.localeCompare(a.date))) {
    const dow = weekdayOf(day.date);
    if (out[dow]) continue;
    const s = measuredSupplyFor(day);
    if (s) out[dow] = s;
  }
  return out;
}
