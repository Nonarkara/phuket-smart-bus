/**
 * Bus or car, for somebody who has just landed.
 *
 * Three airport buses count: the Smart Bus, Airport Bus 8411 and the
 * province's 8580. Only the Smart Bus is tracked. Bus times are the operators'
 * timetables; 8580 has none that we could find, so its times are the latest it
 * could be. Walks and drives are measured along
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
  /** The same for bus 8580, from the stops its reports name. It has more. */
  inlandStop: number; inlandWalkM: number | null;
};

export const AIRPORT_LINE = LINES.find((l) => l.routeId === "rawai-airport")!;
export const TOWN_STOPS = areaData.townBus.stops;
export const INLAND_STOPS = areaData.inlandBus.stops;

/** One row of public/data/stays.json, in the order of its `columns`. */
export type StayRow = [name: string, area: number, lat: number, lng: number, driveKm: number, freeFlowMin: number, stop: number, walkM: number, townStop: number, townWalkM: number, inlandStop: number, inlandWalkM: number];
type AreaRow = [id: string, driveKm: number, freeFlowMin: number, stop: number, walkM: number, townStop: number, townWalkM: number, inlandStop: number, inlandWalkM: number];
export type StayFile = { areas: AreaRow[]; stays: StayRow[] };

const walk = (m: number) => (m < 0 ? null : m);
export function stayOf(file: StayFile, row: StayRow): Destination {
  const [name, area, lat, lng, driveKm, freeFlowMin, stop, walkM, townStop, townWalkM, inlandStop, inlandWalkM] = row;
  return { name, area: file.areas[area]![0], lat, lng, driveKm, freeFlowMin, stop, walkM: walk(walkM), townStop, townWalkM: walk(townWalkM), inlandStop, inlandWalkM: walk(inlandWalkM) };
}
export function areaOf(id: string): Destination | null {
  const a = (areaData.reach as AreaRow[]).find((row) => row[0] === id);
  const at = areaData.areas.find((x) => x.id === id);
  if (!a || !at) return null;
  return { name: null, area: id, lat: at.lat, lng: at.lng, driveKm: a[1], freeFlowMin: a[2], stop: a[3], walkM: walk(a[4]), townStop: a[5], townWalkM: walk(a[6]), inlandStop: a[7], inlandWalkM: walk(a[8]) };
}

/** Lower case, without accents or punctuation, so "Le Meridien" finds "Le Méridien". */
export const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** At most one letter wrong, missing, extra or swapped with its neighbour, against the start of the word. */
function nearly(typed: string, word: string): boolean {
  let i = 0;
  while (i < typed.length && typed[i] === word[i]) i++;
  if (i === typed.length) return true;
  const rest = typed.slice(i + 1), from = word.slice(i);
  return from.startsWith(typed.slice(i)) || from.slice(1).startsWith(rest) || from.startsWith(rest) || word.slice(i + 1).startsWith(typed.slice(i))
    || (typed[i] === word[i + 1] && typed[i + 1] === word[i] && word.slice(i + 2).startsWith(typed.slice(i + 2)));
}

/**
 * Best match first: the name begins with what was typed; every typed word
 * begins a word of it; the letters stand together somewhere in it, spaces
 * ignored; and only when that finds nothing, one slip in a word of four letters or more.
 */
export function searchStays(stays: { row: StayRow; key: string }[], query: string, limit = 6): StayRow[] {
  const q = plain(query);
  if (q.length < 2) return [];
  const words = q.split(" "), joined = q.replaceAll(" ", "");
  const rank = (key: string) => (key.startsWith(q) ? 0 : words.every((w) => ` ${key}`.includes(` ${w}`)) ? 1 : key.replaceAll(" ", "").includes(joined) ? 2 : words.every((w) => key.includes(w)) ? 3 : 9);
  const best = (rate: (key: string) => number) => stays.map((s) => ({ ...s, rank: rate(s.key) })).filter((s) => s.rank < 9)
    .sort((a, b) => a.rank - b.rank || a.key.length - b.key.length).slice(0, limit).map((s) => s.row);
  const hits = best(rank);
  if (hits.length) return hits;
  return best((key) => { const own = key.split(" "); return words.every((w) => own.some((o) => (w.length < 4 ? o.startsWith(w) : nearly(w, o)))) ? 4 : 9; });
}

// ── the bus ────────────────────────────────────────────────────────────────
export const BUS_FARE = 100;
const WALK_M_PER_MIN = 75; // 4.5 km an hour, with a bag
/** Farther than this is not a walk with luggage. */
export const WALK_LIMIT_M = 2000;
export const EASY_WALK_M = 800;
/** From the terminal door to the bus stop, on foot. Our assumption. */
export const TO_STOP_MIN = 10;
/** Before the first bus of the day: from this many minutes ahead it is worth the wait. */
const FIRST_BUS_MIN = 60;

/** By app car from the stop to a door that is too far to walk to. */
export type Hop = { km: number; minutes: number; fare: Range };
/** Published guides disagree, so the range holds both. Past the last step no bus serves the place. */
const HOP_FARES: { upToKm: number; fare: number[] }[] = prices.shortRide.steps;
export const HOP_LIMIT_M = HOP_FARES.at(-1)!.upToKm * 1000;
/** 25 km an hour, and five minutes until the car comes. Our assumption. */
const HOP_WAIT_MIN = 5;
const HOP_KM_PER_MIN = 25 / 60;
/** 8580 has no printed times, so it has to arrive this much earlier than a bus that has. */
const UNPRINTED_MIN = 30;
/** Between two short rides, a longer one has to arrive this much earlier for each kilometre. */
const HOP_KM_AS_MIN = 10;

/** A stop serves a door only if it brings the traveller at least half of the way: near the airport a car from the stop would drive as far as one from the terminal. */
function hopOf(m: number | null, cars: number, driveKm: number): Hop | null {
  if (m === null || m <= EASY_WALK_M || m > HOP_LIMIT_M || m / 1000 > driveKm / 2) return null;
  const [a, b] = HOP_FARES.find((s) => m <= s.upToKm * 1000)!.fare as Range;
  return { km: m / 1000, minutes: HOP_WAIT_MIN + Math.ceil(m / 1000 / HOP_KM_PER_MIN), fare: [a * cars, b * cars] };
}

export type BusTrip = {
  kind: "smart" | "town" | "inland";
  /** For 8580 the latest it should leave: only its first and last bus and the hour between two are known. */
  departMin: number; waitMin: number; rideMin: number;
  /** Null when the last stretch is too far to walk. */
  walkMin: number | null; walkM: number | null;
  /** A short ride for the last stretch. Needed when it cannot be walked, a choice when the walk is long. */
  hop: Hop | null;
  /** At the door, on foot or by the short ride. At the stop when neither gets there. */
  endMin: number;
  /** For everybody together, with the short ride where it is needed. */
  fare: Range;
  stop: number;
  /** Nothing leaves before it until the night is over. */
  firstOfDay: boolean;
  /** The operator prints no time for this stop, so the ride is placed between its neighbours. */
  estimate: boolean;
};

/** The last stretch, and what it does to the arrival and the fare. */
function toDoor(offMin: number, m: number | null, cars: number, fare: Range, driveKm: number): Pick<BusTrip, "walkMin" | "walkM" | "hop" | "endMin" | "fare"> {
  const walkMin = m === null || m > WALK_LIMIT_M ? null : Math.ceil(m / WALK_M_PER_MIN);
  const hop = hopOf(m, cars, driveKm);
  const ride = walkMin === null ? hop : null;
  return { walkMin, walkM: m, hop, endMin: offMin + (walkMin ?? ride?.minutes ?? 0), fare: ride ? [fare[0] + ride.fare[0], fare[1] + ride.fare[1]] : fare };
}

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

const FIRST_SMART = (stop: number) => rideTo(stop, 180)?.departMin; // from 03:00, when the service day begins

export function smartBus(d: Destination, readyMin: number, people: number, cars = 1): BusTrip | null {
  if (d.stop <= 0) return null; // the nearest stop is the airport itself
  const ride = rideTo(d.stop, readyMin + TO_STOP_MIN);
  if (!ride) return null;
  return {
    kind: "smart", ...ride, waitMin: ride.departMin - readyMin, stop: d.stop, firstOfDay: ride.departMin % 1440 === FIRST_SMART(d.stop),
    ...toDoor(ride.departMin + ride.rideMin, d.walkM, cars, [BUS_FARE * people, BUS_FARE * people], d.driveKm),
  };
}

const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** Airport Bus 8411 to Phuket Town, by its operator's timetable, which prints every stop. */
export function townBus(d: Destination, readyMin: number, people: number, cars = 1): BusTrip | null {
  if (d.townStop <= 0 || d.townWalkM === null || d.townWalkM > HOP_LIMIT_M) return null;
  const { departures, slowToTerminal, fare, fareNaiYang } = prices.townBus;
  const departMin = Math.min(...departures.map((t) => minuteOf(t) + 1440 * Math.ceil((readyMin + TO_STOP_MIN - minuteOf(t)) / 1440)));
  const at = departMin % 1440;
  const slow = d.townStop === TOWN_STOPS.length - 1 && at >= minuteOf(slowToTerminal[0]!) && at <= minuteOf(slowToTerminal[1]!);
  const { min } = TOWN_STOPS[d.townStop]!;
  const rideMin = min + (slow ? 15 : 0) - (at === minuteOf(departures.at(-1)!) && min >= 65 ? 5 : 0); // the last run is quicker through town
  const each = (d.townStop === 1 ? fareNaiYang : fare) * people;
  return {
    kind: "town", departMin, waitMin: departMin - readyMin, rideMin, stop: d.townStop, firstOfDay: at === minuteOf(departures[0]!), estimate: false,
    ...toDoor(departMin + rideMin, d.townWalkM, cars, [each, each], d.driveKm),
  };
}
/** The timetable has these, the operator's own help page does not. */
export const doubtful = (b: BusTrip) => b.kind === "town" && b.departMin % 1440 > minuteOf(prices.townBus.doubtfulAfter);

/** Bus 8580 to Rawai by Central and Chalong. It drives the 8411's road to Central; from there the times are placed at the same speed. */
export function inlandBus(d: Destination, readyMin: number, people: number, cars = 1): BusTrip | null {
  if (d.inlandStop <= 0 || d.inlandWalkM === null || d.inlandWalkM > HOP_LIMIT_M) return null;
  const { firstDeparture, lastDeparture, longestGapMin, fare } = prices.inlandBus;
  const first = minuteOf(firstDeparture), last = minuteOf(lastDeparture);
  const there = readyMin + TO_STOP_MIN, day = there - (there % 1440), now = there % 1440;
  const firstOfDay = now <= first || now > last;
  const departMin = day + (now <= first ? first : now > last ? 1440 + first : Math.min(now + longestGapMin, last));
  const { min: rideMin } = INLAND_STOPS[d.inlandStop]!;
  const low = d.inlandStop === INLAND_STOPS.length - 1 ? fare[1]! : fare[0]!;
  return {
    kind: "inland", departMin, waitMin: departMin - readyMin, rideMin, stop: d.inlandStop, firstOfDay, estimate: true,
    ...toDoor(departMin + rideMin, d.inlandWalkM, cars, [low * people, fare[1]! * people], d.driveKm),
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

export type CarTrip = { cars: number; taxi: Range; app: Range | null; van: Range | null; /** Hire for one day, with full cover. */ rent: Range; estimate: boolean; rush: boolean; /** Earliest and latest arrival. */ endMin: Range; rentEndMin: Range };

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
    rent: each([prices.rental.day[0]! + prices.rental.cover[0]!, prices.rental.day[1]! + prices.rental.cover[1]!], cars),
    endMin: drive(start), rentEndMin: drive(readyMin + HIRE_DESK_MIN),
  };
}

// ── the answer ─────────────────────────────────────────────────────────────
/**
 * The bus, always, with two exceptions (the owner's rule, 2026-12-25): no bus
 * is running, or none of the three goes there. It is often slower than a car
 * and sometimes needs a wait or a short ride, and the page always says so.
 * "Goes there" means a stop within a walk of the door, or within a short ride
 * that is less than half of the way from the airport.
 */
export type Answer = {
  take: "bus" | "car";
  /** For the bus, how the last stretch goes. For the car, why not the bus. */
  because: "worth" | "walk" | "ride" | "far" | "late";
  /** The bus the answer is about: the best of the three for this door. */
  bus: BusTrip | null;
  /** The others that stop within a walk of it. */
  others: BusTrip[];
  car: CarTrip;
  /** Against a taxi or an app car, for everybody together: cheap day against cheap day, dear against dear. Below 0 the bus costs more. */
  save: Range;
  /** Minutes the bus arrives after the middle of the car's range. */
  laterMin: number;
};

export const stopOf = (b: BusTrip): { name: string; nameTh?: string; lat: number; lng: number } => (b.kind === "smart" ? AIRPORT_LINE.stops : b.kind === "town" ? TOWN_STOPS : INLAND_STOPS)[b.stop]!;
/** Does it get there, on foot or with a short ride? */
export const arrives = (b: BusTrip) => b.walkMin !== null || b.hop !== null;
const runs = (b: BusTrip) => !b.firstOfDay || b.waitMin <= FIRST_BUS_MIN;

export function answer(d: Destination, readyMin: number, people: number, bags = 0): Answer {
  const ride = car(d, readyMin, people, bags);
  const buses = [smartBus, townBus, inlandBus].map((bus) => bus(d, readyMin, people, ride.cars)).filter((b): b is BusTrip => b !== null);
  // One that gets there beats one that does not, then one that runs now, then one without a second ride. Then the one that arrives first, a long walk counting twice.
  const cost = (b: BusTrip) => (arrives(b) ? 0 : 1e6 + (b.walkM ?? 1e5)) + (runs(b) ? 0 : 1e5) + b.endMin + (b.kind === "inland" ? UNPRINTED_MIN : 0) + (b.walkMin ?? 1e4 + HOP_KM_AS_MIN * (b.hop?.km ?? 0));
  const [bus = null, ...rest] = buses.sort((a, b) => cost(a) - cost(b));
  const low = Math.min(ride.taxi[0], ride.app?.[0] ?? Infinity) - (bus?.fare[0] ?? 0);
  const high = Math.max(ride.taxi[1], ride.app?.[1] ?? 0) - (bus?.fare[1] ?? 0);
  const laterMin = bus ? Math.round(bus.endMin - (ride.endMin[0] + ride.endMin[1]) / 2) : 0;
  const say = (take: Answer["take"], because: Answer["because"]): Answer => ({ take, because, bus, others: rest.filter((b) => b.walkMin !== null && runs(b)), car: ride, save: [Math.min(low, high), Math.max(low, high)], laterMin });
  if (!bus || !arrives(bus)) return say("car", "far");
  if (!runs(bus)) return say("car", "late");
  if (bus.walkMin === null) return say("bus", "ride");
  return say("bus", bus.walkM! > EASY_WALK_M ? "walk" : "worth");
}
