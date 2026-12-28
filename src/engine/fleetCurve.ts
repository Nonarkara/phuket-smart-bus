/**
 * What each added bus carries. The rule is one a reader can check: an added bus
 * drives two round trips a day, a working day of about ten hours, each leaving the airport at the time that carries the most riders nobody
 * carries now. No price is in it, so the money can change without a new search.
 *
 * Run by scripts/build-fleet-curve.ts over every usable recorded day; the page
 * reads the result, src/data/fleetCurve.json.
 */
import { averageWait, gaps, longestGap } from "@shared/serviceQuality";
import { runDayScenario } from "./demandSupplyEngine";
import { getPublishedAirportDepartures, getPublishedAirportboundTrips, type AirportboundTrip } from "./fleetSimulator";
import { AIRPORT_PUBLISHED } from "./publishedRunning";

export const ROUND_TRIPS_PER_BUS = 2;
const TURNAROUND_MIN = 20;
const CYCLE_MIN = AIRPORT_PUBLISHED.fwd + AIRPORT_PUBLISHED.rev + TURNAROUND_MIN;
/** Added departures are tried every 15 minutes, at least 10 minutes from any other. */
const STEP_MIN = 15;
const CLEAR_MIN = 10;

export type DaySupply = { southbound: number[]; northbound: AirportboundTrip[]; medianTripMin: number };
/** One figure per number of added buses, from none up. `fromAirport` is the part of `riders` who leave the airport; the rest ride to it. */
export type DayCurve = { riders: number[]; fromAirport: number[]; waitMin: number[]; gapMin: number[] };

/** The service after one more added bus, and how its trips were chosen. The first step, bus 0, is the service as it is. */
export type SearchStep = {
  bus: number;
  southbound: number[];
  /** Riders carried that day, both ways, and those of them who leave the airport. */
  riders: number;
  fromAirport: number;
  /** The minutes this bus leaves the airport, in the order they were found. */
  own: number[];
  /** Every departure tried for this bus's first trip, and the riders it would add. */
  tried: { at: number; gain: number }[];
  /** People at the airport whom no bus carries, by clock hour. */
  missedAtAirport: number[];
};

/** Add buses one at a time, each at the times that carry the most riders nobody carries now. */
export function* addBuses(dow: number, supply: DaySupply, captureScale: number): Generator<SearchStep, never> {
  const pub = getPublishedAirportDepartures();
  const north = getPublishedAirportboundTrips().map((t) => t.originDepMin);
  const [from, to, northTo] = [Math.min(...pub), Math.max(...pub), Math.max(...north)];
  let { southbound, northbound } = supply;
  let run = runDayScenario(dow, { southbound, northbound, captureScale });
  const step = (bus: number, own: number[], tried: SearchStep["tried"]): SearchStep => ({ bus, southbound, riders: run.boarded, fromAirport: run.inbound.boarded, own, tried, missedAtAirport: run.lostByHourEnd.in });
  yield step(0, [], []);
  for (let bus = 1; ; bus++) {
    const own: number[] = [];
    const tried: SearchStep["tried"] = [];
    while (own.length < ROUND_TRIPS_PER_BUS) {
      let best: { at: number; run: typeof run; s: number[]; n: AirportboundTrip[] } | null = null;
      for (let at = from; at <= to; at += STEP_MIN) {
        if (southbound.some((m) => Math.abs(m - at) < CLEAR_MIN) || own.some((m) => Math.abs(m - at) < CYCLE_MIN)) continue;
        const back = at + AIRPORT_PUBLISHED.fwd + TURNAROUND_MIN;
        const s = [...southbound, at].sort((a, b) => a - b);
        // After the last published Rawai departure the bus still drives back, empty.
        const n = back > northTo ? northbound : [...northbound, { originDepMin: back, airportArriveMin: back + Math.round(supply.medianTripMin) }].sort((a, b) => a.originDepMin - b.originDepMin);
        const r = runDayScenario(dow, { southbound: s, northbound: n, captureScale });
        if (!own.length) tried.push({ at, gain: r.boarded - run.boarded });
        if (!best || r.boarded > best.run.boarded) best = { at, run: r, s, n };
      }
      if (!best) break;
      own.push(best.at);
      ({ s: southbound, n: northbound, run } = best);
    }
    yield step(bus, own, tried);
  }
}

export function dayCurve(dow: number, supply: DaySupply, captureScale: number, maxAdded: number): DayCurve {
  const out: DayCurve = { riders: [], fromAirport: [], waitMin: [], gapMin: [] };
  for (const { bus, southbound, riders, fromAirport } of addBuses(dow, supply, captureScale)) {
    const g = gaps(southbound);
    out.riders.push(riders);
    out.fromAirport.push(fromAirport);
    out.waitMin.push(averageWait(g) ?? 0);
    out.gapMin.push(longestGap(g) ?? 0);
    if (bus === maxAdded) break;
  }
  return out;
}
