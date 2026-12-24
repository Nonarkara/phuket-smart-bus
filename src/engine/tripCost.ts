/**
 * What one airport-line trip costs, how many riders pay for it, and what a new
 * bus must carry to pay its loan as well.
 *
 * Every figure here is an estimate. Only the distance (the line's own geometry)
 * and the number of trips (the published timetable) come from a record; no bus
 * counts its riders and the operator has not published its costs.
 */
import geometry from "@shared/lineGeometry.json";
import airportToRawai from "../data/timetables/airport-to-rawai.json";
import rawaiToAirport from "../data/timetables/rawai-to-airport.json";

export const SEATS = 25;

/** Regular diesel at PTT stations, before local tax, from 12 December 2026. */
export const DIESEL = { baht: 38.64, on: "12 December 2026", source: "https://www.nationthailand.com/news/general/40074534" };

/** The project's own assumptions, not the operator's accounts. */
export const ASSUMED = {
  kmPerLitre: 3.5,
  /** One driver's shift: pay, and how far it goes. */
  shiftBaht: 1200,
  shiftKm: 150,
  repairsPerKm: 4.5,
  /** Insurance, depot and office. */
  insurancePerKm: 3.5,
  /** The first ten Smart Buses were a ฿40 million investment (The Thaiger, 3 November 2017). */
  busBaht: 4_000_000,
  loanYears: 7,
  /** Bangkok Bank's best corporate rate, 6.35% since 26 February 2026, plus one point. */
  loanPct: 7.35,
  daysPerMonth: 30,
};

export const TRIP_KM = geometry.find((l) => l.routeId === "rawai-airport")!.lengthM / 1000;

/** Published trips a day, both ways. */
export const TRIPS_PER_DAY = airportToRawai.departures.length + rawaiToAirport.departures.length;
/**
 * Buses seen on the line on a usual day: the median of the 45 service days from
 * 9 November to 23 December 2026 in /api/research/period. The timetable alone
 * could be driven by 11, but the record says how the operator runs it.
 */
export const LINE_BUSES = 13;
export const TRIPS_PER_BUS = TRIPS_PER_DAY / LINE_BUSES;

export type CostId = "diesel" | "driver" | "repairs" | "insurance";
export type Cost = { id: CostId; label: string; baht: number; perKm: number; seats: number };
export type SeatUse = CostId | "left" | "unpaid" | "empty";

export type TripCost = {
  costs: Cost[];
  total: number;
  perKm: number;
  /** Riders whose fares cover the trip. May be more than the bus holds. */
  breakEven: number;
  /** Fares less costs, for the riders aboard. Negative when the trip loses money. */
  left: number;
  /** The seats in the order they are paid for: diesel, driver, repairs, insurance. */
  seats: SeatUse[];
};

export function tripCost({ riders, diesel = DIESEL.baht, fare = 100 }: { riders: number; diesel?: number; fare?: number }): TripCost {
  const perKm: [CostId, string, number][] = [
    ["diesel", "Diesel", diesel / ASSUMED.kmPerLitre],
    ["driver", "Driver", ASSUMED.shiftBaht / ASSUMED.shiftKm],
    ["repairs", "Repairs", ASSUMED.repairsPerKm],
    ["insurance", "Insurance", ASSUMED.insurancePerKm],
  ];
  let sum = 0;
  const costs = perKm.map(([id, label, rate]): Cost => {
    const before = Math.ceil(sum / fare);
    sum += rate * TRIP_KM;
    return { id, label, perKm: rate, baht: rate * TRIP_KM, seats: Math.ceil(sum / fare) - before };
  });
  const breakEven = Math.ceil(sum / fare);
  const owed = costs.flatMap((c) => Array<SeatUse>(c.seats).fill(c.id));
  const seats = Array.from({ length: SEATS }, (_, i): SeatUse => (i < riders ? owed[i] ?? "left" : i < breakEven ? "unpaid" : "empty"));
  return { costs, total: sum, perKm: sum / TRIP_KM, breakEven, left: riders * fare - sum, seats };
}

/** What driving one trip costs at today's diesel price, whoever is aboard. */
export const TRIP_BAHT = tripCost({ riders: 0 }).total;

/**
 * What an added departure from the airport costs: the bus has to come back, with
 * riders or empty, so it is charged both ways. Running costs only: the bus
 * itself (a purchase or a loan) is not in it. Plan and the day report judge
 * added buses by this figure, and "What a trip earns" shows its parts.
 */
export const ROUND_TRIP_BAHT = Math.round(2 * TRIP_BAHT);

/** The level monthly payment that clears a loan. */
export function loanPayment(principal: number, pctPerYear: number, years: number): number {
  const n = years * 12;
  const r = pctPerYear / 1200;
  return r ? (principal * r) / (1 - (1 + r) ** -n) : principal / n;
}

export type NewBus = {
  tripsPerMonth: number;
  /** What its trips leave over in a month, before the loan. */
  leftPerMonth: number;
  paymentPerMonth: number;
  /** Riders a trip that pay for the trip and the loan. */
  ridersNeeded: number;
};

export function newBus(trip: TripCost, fare = 100): NewBus {
  const tripsPerMonth = TRIPS_PER_BUS * ASSUMED.daysPerMonth;
  const paymentPerMonth = loanPayment(ASSUMED.busBaht, ASSUMED.loanPct, ASSUMED.loanYears);
  return {
    tripsPerMonth,
    leftPerMonth: trip.left * tripsPerMonth,
    paymentPerMonth,
    ridersNeeded: Math.ceil((trip.total + paymentPerMonth / tripsPerMonth) / fare),
  };
}
