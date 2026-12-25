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

export function dayCurve(dow: number, supply: DaySupply, captureScale: number, maxAdded: number): DayCurve {
  const pub = getPublishedAirportDepartures();
  const north = getPublishedAirportboundTrips().map((t) => t.originDepMin);
  const [from, to, northTo] = [Math.min(...pub), Math.max(...pub), Math.max(...north)];
  let { southbound, northbound } = supply;
  const ridersOf = (s: number[], n: AirportboundTrip[]) => runDayScenario(dow, { southbound: s, northbound: n, captureScale });
  let { boarded: riders, inbound } = ridersOf(southbound, northbound);
  let fromAirport = inbound.boarded;
  const out: DayCurve = { riders: [], fromAirport: [], waitMin: [], gapMin: [] };
  const note = () => {
    const g = gaps(southbound);
    out.riders.push(riders);
    out.fromAirport.push(fromAirport);
    out.waitMin.push(averageWait(g) ?? 0);
    out.gapMin.push(longestGap(g) ?? 0);
  };
  note();
  for (let bus = 1; bus <= maxAdded; bus++) {
    const own: number[] = [];
    while (own.length < ROUND_TRIPS_PER_BUS) {
      let best: { at: number; riders: number; fromAirport: number; s: number[]; n: AirportboundTrip[] } | null = null;
      for (let at = from; at <= to; at += STEP_MIN) {
        if (southbound.some((m) => Math.abs(m - at) < CLEAR_MIN) || own.some((m) => Math.abs(m - at) < CYCLE_MIN)) continue;
        const back = at + AIRPORT_PUBLISHED.fwd + TURNAROUND_MIN;
        const s = [...southbound, at].sort((a, b) => a - b);
        // After the last published Rawai departure the bus still drives back, empty.
        const n = back > northTo ? northbound : [...northbound, { originDepMin: back, airportArriveMin: back + Math.round(supply.medianTripMin) }].sort((a, b) => a.originDepMin - b.originDepMin);
        const r = ridersOf(s, n);
        if (!best || r.boarded > best.riders) best = { at, riders: r.boarded, fromAirport: r.inbound.boarded, s, n };
      }
      if (!best) break;
      own.push(best.at);
      ({ s: southbound, n: northbound, riders, fromAirport } = best);
    }
    note();
  }
  return out;
}
