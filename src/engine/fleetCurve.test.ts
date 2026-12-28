import { describe, expect, it } from "vitest";
import { addBuses, dayCurve } from "./fleetCurve";
import { getPublishedAirportDepartures, getPublishedAirportboundTrips } from "./fleetSimulator";
import { AIRPORT_PUBLISHED } from "./publishedRunning";

const timetable = { southbound: getPublishedAirportDepartures(), northbound: getPublishedAirportboundTrips(), medianTripMin: AIRPORT_PUBLISHED.rev };
const steps = (n: number) => {
  const search = addBuses(4, timetable, 1);
  return Array.from({ length: n + 1 }, () => search.next().value);
};

describe("the search for each added bus", () => {
  it("sends the first trip where it picks up the most, of every time tried", () => {
    for (const s of steps(4).slice(1)) {
      const most = Math.max(...s.tried.map((t) => t.gain));
      expect(s.tried.length).toBeGreaterThan(10);
      expect(s.tried.find((t) => t.at === s.own[0])!.gain).toBe(most);
      expect(s.own).toHaveLength(2);
    }
  });
  it("never leaves more people at the airport than before, and is what the page's riders are built from", () => {
    const all = steps(4);
    const missed = all.map((s) => s.missedAtAirport.reduce((a, b) => a + b, 0));
    for (let k = 1; k < missed.length; k++) expect(missed[k]!).toBeLessThanOrEqual(missed[k - 1]! + 1e-6);
    expect(dayCurve(4, timetable, 1, 4).riders).toEqual(all.map((s) => s.riders));
  });
});
