import { describe, it, expect } from "vitest";
import {
  getAirportDepartures,
  getAirportboundTrips,
  getPublishedAirportDepartures,
  getNextPublishedStopArrival,
  getPublishedTravelMinutesFromAirport
} from "./fleetSimulator";

describe("published timetable helpers", () => {
  it("keeps every published trip, northbound ones including mid-route joiners", () => {
    expect(getAirportDepartures().length).toBe(30);
    expect(getAirportboundTrips().length).toBe(28);
    expect(getAirportboundTrips()[0]!.originDepMin).toBe(5 * 60 + 20);
    expect(getAirportboundTrips()[0]!.airportArriveMin).toBe(7 * 60 + 32);
  });

  it("reads Patong from published stop times", () => {
    expect(getPublishedTravelMinutesFromAirport("Patong")).toBe(80);
    const next = getNextPublishedStopArrival("Patong", 8 * 60);
    expect(next?.arriveMin).toBe(9 * 60 + 35);
  });

  it("gives each departure its own time to Patong, not the first trip's", () => {
    expect(getPublishedTravelMinutesFromAirport("Patong", 12 * 60)).toBe(90);
    expect(getPublishedTravelMinutesFromAirport("Patong", 22 * 60 + 40)).toBe(95);
    for (const dep of getPublishedAirportDepartures()) {
      expect(getPublishedTravelMinutesFromAirport("Patong", dep)).toBeGreaterThanOrEqual(80);
    }
  });
});
