import peakDayFlights from "../../server/data/fixtures/peak-day-flights.json";
import { assignAircraft, loadFactorPct } from "./aircraftData";

export type OpsFlight = {
  flightNo: string;
  airline: string;
  city: string;
  airportCode: string;
  pax: number;
  schedMin: number;
  timeLabel: string;
  type: "arr" | "dep";
  terminal: string;
  mode: "flight" | "boat";
  /** Aircraft the airline scheduled — ICAO code, e.g. "A333". Boats: "BOAT". */
  aircraftCode: string;
  /** Marketing name, e.g. "Airbus A330-300". */
  aircraftName: string;
  /** Configured seat count for that aircraft. */
  seats: number;
  /** pax / seats as 0–100. */
  loadPct: number;
};

type PeakDayFlightFixture = {
  flightNumber: string;
  airline: string;
  airlineCode: string;
  origin?: string;
  destination?: string;
  city: string;
  scheduledTime: string;
  type: "arrival" | "departure";
  terminal: string;
  estimatedPax: number;
};

type PeakDayFixture = {
  date: string;
  airport: string;
  totalFlights: number;
  flights: PeakDayFlightFixture[];
};

export type FlightHourBucket = {
  hour: number;
  arrivals: number;
  departures: number;
  arrivalPax: number;
  departurePax: number;
};

function parseMinutes(label: string) {
  const [hours, minutes] = label.split(":").map(Number);
  return hours * 60 + minutes;
}

const peakDay = peakDayFlights as PeakDayFixture;

export const BASE_OPS_FLIGHTS: OpsFlight[] = peakDay.flights
  .map((flight) => {
    // Aircraft is scheduled by the airline ahead of the day — assign from the
    // BASE pax estimate (the airline's expectation), so the same flight keeps
    // the same airframe across days while load factor varies with the fuzz.
    const aircraft = assignAircraft(flight.airline, flight.estimatedPax);
    return {
      flightNo: flight.flightNumber,
      airline: flight.airline,
      city: flight.city,
      airportCode: flight.origin ?? flight.destination ?? "",
      pax: Math.min(aircraft.seats, flight.estimatedPax),
      schedMin: parseMinutes(flight.scheduledTime),
      timeLabel: flight.scheduledTime,
      type: flight.type === "arrival" ? ("arr" as const) : ("dep" as const),
      terminal: flight.terminal,
      mode: "flight" as const,
      aircraftCode: aircraft.code,
      aircraftName: aircraft.name,
      seats: aircraft.seats,
      loadPct: loadFactorPct(Math.min(aircraft.seats, flight.estimatedPax), aircraft.seats)
    };
  })
  .sort((left, right) => left.schedMin - right.schedMin || (left.type === "arr" ? -1 : 1));

/**
 * Hours (06:00 to 21:59) in which the flight list holds NO flight in a direction.
 * The list is a one-day capture of 190 arrivals and 190 departures, and it is
 * missing whole stretches: no arrival between 14:00 and 17:59, no departure
 * between 10:00 and 13:59 or at 18:00. An airport with a 25-movements-an-hour
 * runway (CAAT's HKT capacity declaration) does not stop receiving flights for
 * four hours, so these are holes in the source, not quiet spells. Every figure
 * that is a sum over flights is silent for those hours, and a screen must say
 * "no flight data" there, never 0 riders. Nothing is invented to fill them.
 * The hours the list does hold run denser than AOT's 2025 average day (about
 * 199 passengers a flight against 164), so a day total is not a floor; the engine holds the day to AOT's average (DEMAND_SCALE).
 */
export function flightDataGapHours(): { arr: number[]; dep: number[] } {
  const seen = { arr: new Set<number>(), dep: new Set<number>() };
  for (const f of BASE_OPS_FLIGHTS) {
    if (f.mode !== "flight") continue;
    seen[f.type].add(Math.floor(f.schedMin / 60));
  }
  const gaps = (set: Set<number>) => {
    const out: number[] = [];
    for (let h = 6; h < 22; h++) if (!set.has(h)) out.push(h);
    return out;
  };
  return { arr: gaps(seen.arr), dep: gaps(seen.dep) };
}

// ---------------------------------------------------------------------------
// Day-of-week fuzz — each weekday is a fixed, deterministic variation of the
// base schedule. Tuesday is quiet, Saturday peaks, Sunday returns the weekend
// traffic. Seed = day-of-week only, so MON is always the same MON: the weekly
// roll-up (Σ 7 days) is stable and testable, and any day can be replayed on
// demand via setSimulationDay().
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DOW_LABELS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const DOW_VOLUME = [1.10, 0.95, 0.85, 0.85, 1.00, 1.05, 1.18];
const DOW_CHARTERS: Array<Array<{ flightNo: string; airline: string; city: string; airportCode: string; pax: number; mode?: "flight" | "boat" }>> = [
  [{ flightNo: "SQ732", airline: "Singapore Airlines", city: "Singapore", airportCode: "SIN", pax: 198 }],
  [
    { flightNo: "Rassada Ferry", airline: "Andaman Wave Master", city: "Phi Phi Island", airportCode: "PP", pax: 250, mode: "boat" },
    { flightNo: "Bang Rong Speedboat", airline: "Local Speedboat", city: "Koh Yao Noi", airportCode: "KYN", pax: 35, mode: "boat" }
  ],
  [{ flightNo: "CZ8347", airline: "China Southern", city: "Guangzhou", airportCode: "CAN", pax: 234 }],
  [{ flightNo: "6E1054", airline: "IndiGo", city: "Delhi", airportCode: "DEL", pax: 186 }],
  [
    { flightNo: "Rassada Ferry", airline: "Phi Phi Cruiser", city: "Phi Phi Island", airportCode: "PP", pax: 320, mode: "boat" }
  ],
  [{ flightNo: "SU272", airline: "Aeroflot", city: "Moscow", airportCode: "SVO", pax: 312 }],
  [
    { flightNo: "ZF1845", airline: "Azur Air", city: "Yekaterinburg", airportCode: "SVX", pax: 298 },
    { flightNo: "KE637",  airline: "Korean Air", city: "Seoul", airportCode: "ICN", pax: 224 },
    { flightNo: "Chalong Boat", airline: "Racha Boat", city: "Racha Island", airportCode: "RAC", pax: 45, mode: "boat" }
  ]
];

function fmtTime(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = Math.max(0, Math.floor(min % 60));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildDaySchedule(dow: number): OpsFlight[] {
  // Seed by day-of-week only — MON is always the same MON.
  const rng = mulberry32(0x5eed + dow * 9973);
  const factor = DOW_VOLUME[dow];
  const out: OpsFlight[] = [];
  for (const f of BASE_OPS_FLIGHTS) {
    if (rng() < 0.05) continue; // 5% cancellation
    const paxJitter = 1 + (rng() - 0.5) * 0.30; // ±15%
    const timeJitter = Math.round((rng() - 0.5) * 20); // ±10 min
    const schedMin = Math.max(0, f.schedMin + timeJitter);
    // The airframe is fixed; only the load varies. Pax can never exceed seats.
    const pax = Math.min(f.seats, Math.max(0, Math.round(f.pax * factor * paxJitter)));
    out.push({
      ...f,
      pax,
      loadPct: loadFactorPct(pax, f.seats),
      schedMin,
      timeLabel: fmtTime(schedMin)
    });
  }
  for (const c of DOW_CHARTERS[dow]) {
    const schedMin = Math.round(420 + rng() * 900); // 07:00–22:00
    const isBoat = c.mode === "boat";
    const aircraft = isBoat ? null : assignAircraft(c.airline, c.pax);
    const seats = isBoat ? Math.max(c.pax, 350) : aircraft!.seats;
    const pax = Math.min(seats, Math.round(c.pax * (1 + (rng() - 0.5) * 0.20)));
    out.push({
      flightNo: c.flightNo,
      airline: c.airline,
      city: c.city,
      airportCode: c.airportCode,
      pax,
      schedMin,
      timeLabel: fmtTime(schedMin),
      type: "arr",
      terminal: isBoat ? "PIER" : "T1",
      mode: c.mode ?? "flight",
      aircraftCode: isBoat ? "BOAT" : aircraft!.code,
      aircraftName: isBoat ? "Ferry vessel" : aircraft!.name,
      seats,
      loadPct: loadFactorPct(pax, seats)
    });
  }
  return out.sort((a, b) => a.schedMin - b.schedMin || (a.type === "arr" ? -1 : 1));
}

const scheduleByDow = new Map<number, OpsFlight[]>();

export function getOpsFlightScheduleFor(dow: number): OpsFlight[] {
  let s = scheduleByDow.get(dow);
  if (!s) {
    s = buildDaySchedule(dow);
    scheduleByDow.set(dow, s);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Active simulation day — defaults to the real day of week; the /ops day
// picker switches it. Everything downstream keys its memo on this value.
// ---------------------------------------------------------------------------

let activeDow = new Date().getDay();

export function getSimulationDay(): number {
  return activeDow;
}

export function setSimulationDay(dow: number): void {
  activeDow = ((dow % 7) + 7) % 7;
}

export const OPS_FLIGHT_SCHEDULE: OpsFlight[] = getOpsFlightScheduleFor(activeDow);

export function getOpsFlightSchedule() {
  return getOpsFlightScheduleFor(activeDow);
}

export function getDayLabel(dow = activeDow): string {
  return DOW_LABELS[dow];
}

export function getDayVolumeFactor(): number {
  return DOW_VOLUME[activeDow];
}

export function buildFlightHourBuckets(flights = OPS_FLIGHT_SCHEDULE): FlightHourBucket[] {
  const buckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    arrivals: 0,
    departures: 0,
    arrivalPax: 0,
    departurePax: 0
  }));

  for (const flight of flights) {
    const bucket = buckets[Math.floor(flight.schedMin / 60)];
    if (!bucket) continue;

    if (flight.type === "arr") {
      bucket.arrivals += 1;
      bucket.arrivalPax += flight.pax;
    } else {
      bucket.departures += 1;
      bucket.departurePax += flight.pax;
    }
  }

  return buckets;
}
