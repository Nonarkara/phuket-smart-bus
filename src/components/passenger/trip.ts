/**
 * Bus or car, for somebody who has just landed.
 *
 * Bus times are the operator's timetable. Walks and drives are measured along
 * the streets (scripts/build-hotels.py). Car prices are ranges from published
 * guides (src/data/arrival-prices.json). Whatever is our own estimate carries
 * `estimate`, and the page says so beside it.
 */
import prices from "../../data/arrival-prices.json";
import areaData from "../../data/areas.json";
import { getPublishedCorridorLeg } from "../../engine/riderDeparture";
import { LINES } from "../v2/fleetRows";

export type Range = [number, number];
export type Destination = {
  /** The hotel, or null when only an area is chosen. */
  name: string | null;
  area: string;
  lat: number; lng: number;
  driveKm: number;
  /** Driving with no traffic. */
  freeFlowMin: number;
  /** Nearest Smart Bus stop on the airport line, and the walk from it along the streets. Null when there is no way on foot. */
  stop: number; walkM: number | null;
  /** The same for Airport Bus 8411. */
  townStop: number; townWalkM: number | null;
};

export const AIRPORT_LINE = LINES.find((l) => l.routeId === "rawai-airport")!;
export const TOWN_STOPS = areaData.townBus.stops;

/** One row of public/data/stays.json, in the order of its `columns`. */
export type StayRow = [name: string, area: number, lat: number, lng: number, driveKm: number, freeFlowMin: number, stop: number, walkM: number, townStop: number, townWalkM: number];
type AreaRow = [id: string, driveKm: number, freeFlowMin: number, stop: number, walkM: number, townStop: number, townWalkM: number];
export type StayFile = { areas: AreaRow[]; stays: StayRow[] };

const walk = (m: number) => (m < 0 ? null : m);
export function stayOf(file: StayFile, row: StayRow): Destination {
  const [name, area, lat, lng, driveKm, freeFlowMin, stop, walkM, townStop, townWalkM] = row;
  return { name, area: file.areas[area]![0], lat, lng, driveKm, freeFlowMin, stop, walkM: walk(walkM), townStop, townWalkM: walk(townWalkM) };
}
export function areaOf(id: string): Destination | null {
  const a = (areaData.reach as AreaRow[]).find((row) => row[0] === id);
  const at = areaData.areas.find((x) => x.id === id);
  if (!a || !at) return null;
  return { name: null, area: id, lat: at.lat, lng: at.lng, driveKm: a[1], freeFlowMin: a[2], stop: a[3], walkM: walk(a[4]), townStop: a[5], townWalkM: walk(a[6]) };
}

/** Lower case, without accents or punctuation, so "Le Meridien" finds "Le Méridien". */
export const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** Every word typed must start a word of the name. A name that begins with what was typed comes first, then the shorter name. */
export function searchStays(stays: { row: StayRow; key: string }[], query: string, limit = 6): StayRow[] {
  const q = plain(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  const thai = /[\u0e00-\u0e7f\u3400-\u9fff]/.test(q); // no spaces between words, so look anywhere
  return stays
    .filter(({ key }) => words.every((w) => (thai ? key.includes(w) : ` ${key}`.includes(` ${w}`))))
    .sort((a, b) => Number(b.key.startsWith(q)) - Number(a.key.startsWith(q)) || a.key.length - b.key.length)
    .slice(0, limit)
    .map((s) => s.row);
}

// ── the bus ────────────────────────────────────────────────────────────────
export const BUS_FARE = 100;
const WALK_M_PER_MIN = 75; // 4.5 km an hour, with a bag
/** Farther than this is not a walk with luggage. */
export const WALK_LIMIT_M = 2000;
export const EASY_WALK_M = 800;
/** From the terminal door to the bus stop, on foot. Our assumption. */
export const TO_STOP_MIN = 10;
/** A wait past this is no use to somebody standing at the kerb. */
const LONG_WAIT_MIN = 120;

export type BusTrip = {
  kind: "smart" | "town";
  departMin: number; waitMin: number; rideMin: number;
  /** Null when the last stretch cannot be walked. */
  walkMin: number | null; walkM: number | null;
  /** At the door, or at the stop when the rest cannot be walked. */
  endMin: number;
  /** For everybody together. */
  fare: Range;
  stop: number;
  /** The operator prints no time for this stop, so the ride is placed between its neighbours. */
  estimate: boolean;
};

/** Minutes to each stop for the next run leaving at or after `readyMin`. */
function rideTo(stop: number, readyMin: number): { departMin: number; rideMin: number; estimate: boolean } | null {
  const { stops } = AIRPORT_LINE;
  const legs = stops.map((s, i) => (i === 0 ? null : getPublishedCorridorLeg(stops[0]!.name, s.name, "fwd", readyMin)));
  const own = legs[stop];
  if (own) return { departMin: own.departureMin, rideMin: own.arrivalMin - own.departureMin, estimate: false };
  let before = stop - 1;
  while (before > 0 && !legs[before]) before--;
  let after = stop + 1;
  while (after < stops.length && !legs[after]) after++;
  const b = legs[after];
  if (!b) return null;
  const a = legs[before];
  const from = a ? a.arrivalMin - a.departureMin : 0;
  const share = (stops[stop]!.alongM - stops[before]!.alongM) / (stops[after]!.alongM - stops[before]!.alongM);
  return { departMin: b.departureMin, rideMin: Math.round(from + share * (b.arrivalMin - b.departureMin - from)), estimate: true };
}

export function smartBus(d: Destination, readyMin: number, people: number): BusTrip | null {
  if (d.stop <= 0) return null; // the nearest stop is the airport itself
  const ride = rideTo(d.stop, readyMin + TO_STOP_MIN);
  if (!ride) return null;
  const walkMin = d.walkM === null || d.walkM > WALK_LIMIT_M ? null : Math.ceil(d.walkM / WALK_M_PER_MIN);
  return {
    kind: "smart", ...ride, waitMin: ride.departMin - readyMin, walkMin, walkM: d.walkM, stop: d.stop,
    endMin: ride.departMin + ride.rideMin + (walkMin ?? 0), fare: [BUS_FARE * people, BUS_FARE * people],
  };
}

const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 110.57, (a.lng - b.lng) * 110.25);

/** Airport Bus 8411 to Phuket Town. Its operator prints one running time, 75 min to Terminal 1, so a stop on the way is placed by distance. */
export function townBus(d: Destination, readyMin: number, people: number): BusTrip | null {
  if (d.townStop <= 0 || d.townWalkM === null || d.townWalkM > WALK_LIMIT_M) return null;
  const { departures, toTerminalMin, fareTown, fareMin } = prices.townBus;
  const departMin = Math.min(...departures.map((t) => minuteOf(t) + 1440 * Math.ceil((readyMin + TO_STOP_MIN - minuteOf(t)) / 1440)));
  const along = TOWN_STOPS.map((_, i) => TOWN_STOPS.slice(1, i + 1).reduce((n, s, j) => n + km(TOWN_STOPS[j]!, s), 0));
  const last = TOWN_STOPS.length - 1;
  const rideMin = Math.round((toTerminalMin * along[d.townStop]!) / along[last]!);
  const walkMin = Math.ceil(d.townWalkM / WALK_M_PER_MIN);
  const town = d.townStop >= last - 2;
  return {
    kind: "town", departMin, waitMin: departMin - readyMin, rideMin, walkMin, walkM: d.townWalkM, stop: d.townStop,
    endMin: departMin + rideMin + walkMin, fare: [(town ? fareTown : fareMin) * people, fareTown * people], estimate: d.townStop !== last,
  };
}

// ── the car ────────────────────────────────────────────────────────────────
/** Minutes to find a car and load the bags. Our assumption. */
export const FIND_CAR_MIN = 10;
/** At the hire desk: papers, deposit, a look round the car. Our assumption. */
export const HIRE_DESK_MIN = 30;
const PLACES_IN_A_CAR = 4;
/** A sedan takes four people, or two with two big bags: a big bag takes a person's place. */
export const carsFor = (people: number, bags: number) => Math.ceil((people + bags) / PLACES_IN_A_CAR);
const isRush = (min: number) => { const m = min % 1440; return m >= 960 && m < 1140; };

export type CarTrip = { cars: number; taxi: Range; app: Range | null; van: Range | null; /** Hire for one day. */ rent: Range; estimate: boolean; rush: boolean; /** Earliest and latest arrival. */ endMin: Range; rentEndMin: Range };

/** The 2014 meter tariff for this distance with the ฿100 airport fee, and 40% more, because few cars use the meter. */
function meter(kmDriven: number): Range {
  const fare = 50 + 12 * Math.min(13, Math.max(0, kmDriven - 2)) + 10 * Math.max(0, kmDriven - 15) + 100;
  return [Math.round(fare / 10) * 10, Math.round((fare * 1.4) / 10) * 10];
}

export function car(d: Destination, readyMin: number, people: number, bags = 0): CarTrip {
  const known = (prices.areas as Record<string, { taxi: number[]; app?: number[]; van?: number[] }>)[d.area];
  const cars = carsFor(people, bags);
  const each = (r: readonly number[], n: number): Range => [r[0]! * n, r[1]! * n];
  // Published guides say 50 to 60 min to Patong and up to 90 from 16:00 to 19:00, on a road that is 53 min when empty.
  const drive = (start: number): Range => [Math.round(start + d.freeFlowMin), Math.round(start + d.freeFlowMin * (isRush(start) ? 1.7 : 1.25))];
  const start = readyMin + FIND_CAR_MIN;
  return {
    cars, rush: isRush(start), estimate: !known,
    taxi: each(known?.taxi ?? meter(d.driveKm), cars),
    app: known?.app ? each(known.app, cars) : null,
    van: known?.van ? each(known.van, people) : null,
    rent: each(prices.rental.day, cars),
    endMin: drive(start), rentEndMin: drive(readyMin + HIRE_DESK_MIN),
  };
}

// ── the answer ─────────────────────────────────────────────────────────────
/** A person's hour. The bus is worth its extra time when it pays each traveller at least this much for it. */
export const HOUR_THB = 200;

export type Answer = {
  take: "bus" | "either" | "car";
  /** Why not the bus, or why only maybe. */
  because: "worth" | "walk" | "time" | "far" | "late" | "price";
  /** The bus the answer is about: the better of the two airport buses for this door. */
  bus: BusTrip | null;
  other: BusTrip | null;
  car: CarTrip;
  /** Against the cheapest car price found, for everybody together. */
  saveThb: number;
  /** Minutes the bus arrives after the middle of the car's range. */
  laterMin: number;
};

export function answer(d: Destination, readyMin: number, people: number, bags = 0): Answer {
  const ride = car(d, readyMin, people, bags);
  const buses = [smartBus(d, readyMin, people), townBus(d, readyMin, people)].filter((b): b is BusTrip => b !== null);
  // A bus that ends within a walk beats one that does not; then the one that gets there first, a long walk counting twice.
  const cost = (b: BusTrip) => (b.walkMin === null ? 1e6 + (b.walkM ?? 1e5) : b.endMin + b.walkMin);
  const [bus = null, other = null] = buses.sort((a, b) => cost(a) - cost(b));
  const cheapest = Math.min(ride.taxi[0], ride.app?.[0] ?? Infinity);
  const saveThb = bus ? cheapest - bus.fare[1] : 0;
  const laterMin = bus ? Math.round(bus.endMin - (ride.endMin[0] + ride.endMin[1]) / 2) : 0;
  const say = (take: Answer["take"], because: Answer["because"]): Answer => ({ take, because, bus, other: other?.walkMin != null ? other : null, car: ride, saveThb, laterMin });
  if (!bus || bus.walkMin === null) return say("car", "far");
  if (bus.waitMin > LONG_WAIT_MIN) return say("car", "late");
  if (saveThb <= 0) return say("car", "price");
  const pays = laterMin <= 0 || saveThb / people >= (HOUR_THB * laterMin) / 60;
  if (!pays) return say("car", "time");
  return bus.walkM! > EASY_WALK_M ? say("either", "walk") : say("bus", "worth");
}
