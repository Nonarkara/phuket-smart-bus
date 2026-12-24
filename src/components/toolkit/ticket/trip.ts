/**
 * One trip on the airport bus, and what each reader of the ticket needs from it.
 * Times come from the published timetable, departures from the trackers' record,
 * riders from the demand model.
 */
import type { SlimDay } from "@shared/insights";
import timetable from "../../../data/timetables/airport-to-rawai.json";
import northbound from "../../../data/timetables/rawai-to-airport.json";
import { airportQueueAt } from "../../../engine/demandSupplyEngine";
import { getPublishedAirportDepartures } from "../../../engine/fleetSimulator";
import { flightDataGapHours } from "../../../engine/opsFlightSchedule";

/** Bags and passport: the slow end of the demand model's 20 to 45 minutes. */
export const CLEAR_MIN = 45;
export const STOPS = timetable.stops;
/** The model's average weekday. */
const THURSDAY = 4;

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;

/** Each published trip as minutes since midnight at every stop; past midnight keeps counting. A time that runs backwards is left out. */
const TRIPS: (number | null)[][] = timetable.departures.map((d) => {
  let last = -1;
  return (d.times as (string | null)[]).map((t) => {
    if (!t) return null;
    let m = minutes(t);
    if (last - m > 720) m += 1440;
    if (m < last) return null;
    return (last = m);
  });
});
export const DEPARTURES = TRIPS.map((t) => t[0]!);
/** Only the trips that start at Rawai: some northbound buses start at Kata Palm. */
const NORTH = northbound.departures.flatMap((d) => (d.times[0] ? [minutes(d.times[0])] : [])).sort((a, b) => a - b);

export type Trip = { times: (number | null)[]; departs: number; arrives: number; waits: number };

/** The first bus a passenger can catch who lands at `land` and rides to stop `to`. Null when the last one has gone. */
export function tripFor(land: number, to: number): Trip | null {
  const ready = land + CLEAR_MIN;
  const times = TRIPS.find((t) => t[0]! >= ready && t[to] !== null);
  return times ? { times, departs: times[0]!, arrives: times[to]!, waits: times[0]! - ready } : null;
}

/** The usual time on the bus from the airport to stop `to`: the middle one of the published trips. */
export function rideMinutes(to: number): number {
  const all = TRIPS.flatMap((t) => (t[to] == null ? [] : [t[to]! - t[0]!])).sort((a, b) => a - b);
  return all[Math.floor(all.length / 2)]!;
}

/** When the same bus can leave Rawai again, with 20 minutes to turn round. */
export function returnsAt(trip: Trip): number | null {
  const end = trip.times[trip.times.length - 1] ?? trip.times[trip.times.length - 2]!;
  return NORTH.find((m) => m >= end! + 20) ?? null;
}

export type Punch = { min: number; day: number };
export type PunchCard = { days: string[]; punches: Punch[] };

/** Every recorded airport departure on every recorded day. Days run 03:00 to 03:00. */
export function punchCard(days: SlimDay[]): PunchCard {
  const kept = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return {
    days: kept.map((d) => d.date),
    punches: kept.flatMap((d, day) => (d.lines.find((l) => l.routeId === "rawai-airport")?.trips ?? [])
      .filter((t) => t.dir === "fwd")
      .map((t) => ({ day, min: (t.departMs - Date.parse(`${d.date}T00:00:00+07:00`)) / 60_000 }))),
  };
}

/** A recorded departure belongs to a published one when it left at most this far from it. */
export const NEAR_MIN = 12;
export const daysNear = (card: PunchCard, min: number) => new Set(card.punches.filter((p) => Math.abs(p.min - min) <= NEAR_MIN).map((p) => p.day)).size;
export const offTimetable = (card: PunchCard) => card.punches.filter((p) => !DEPARTURES.some((d) => Math.abs(d - p.min) <= NEAR_MIN)).length;

export type Queue = { low: number; mid: number; high: number };
/** Travellers reach the kerb 20 to 45 minutes after landing and wait up to an hour. */
const FED_FROM = 105;
const FED_TO = 20;
const NO_LANDINGS = new Set(flightDataGapHours().arr);

/** Null when half an hour or more of the landings that fill this bus are missing from the flight list. */
export function queueFor(departs: number): Queue | null {
  let missing = 0;
  for (let m = departs - FED_FROM; m < departs - FED_TO; m++) if (NO_LANDINGS.has(Math.floor(m / 60))) missing += 1;
  if (missing >= 30) return null;
  const south = getPublishedAirportDepartures();
  const at = (scale: number) => airportQueueAt(THURSDAY, south, departs, scale);
  return { low: at(0.5), mid: at(1), high: at(2) };
}
