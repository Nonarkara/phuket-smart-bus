import { describe, expect, it } from "vitest";
import type { LiveBus } from "@shared/pksbFeed";
import { publishedRunningByDir } from "../../engine/publishedRunning";
import { LINES, readRow } from "./fleetRows";
import { needsALook, placeOf } from "./FleetConsole";
import { againstTimetable } from "./Research";

const now = Date.parse("2026-12-24T05:00:00Z");
const airport = LINES.find((l) => l.routeId === "rawai-airport")!;
const bus = (plate: string, at: number[], over: Partial<LiveBus> = {}) => readRow({
  id: plate, plate, vehicleId: plate, lat: at[0]!, lng: at[1]!, heading: 0, speedKph: 30, routeId: "rawai-airport", destination: "Rawai", paxOnBoard: 0,
  updatedAt: new Date(now - 30_000).toISOString(), ...over,
} as LiveBus, now);
const mid = Math.floor(airport.poly.length / 2);

describe("Trips against the timetable", () => {
  it("judges each trip against its own way, not one figure for both", () => {
    const p = publishedRunningByDir("rawai-airport")!;
    expect(againstTimetable("rawai-airport", [{ dir: "fwd", minutes: p.fwd }, { dir: "rev", minutes: p.rev }])).toBe(0);
    expect(againstTimetable("rawai-airport", [{ dir: "rev", minutes: p.rev + 10 }])).toBe(10);
    expect(againstTimetable("dragon-line", [{ dir: "lap", minutes: 30 }])).toBeNull();
  });
});

describe("Buses", () => {
  it("names two buses running together, and not two waiting at a terminal", () => {
    const pair = needsALook([bus("A", airport.poly[mid]!), bus("B", airport.poly[mid + 1]!)]);
    expect(pair).toHaveLength(1);
    expect(pair[0]!.text).toContain("running together to Rawai");
    expect(needsALook([bus("A", airport.poly[0]!), bus("B", airport.poly[1]!)])).toHaveLength(0);
  });
  it("says a bus went silent only when it was driving", () => {
    const old = new Date(now - 40 * 60_000).toISOString();
    expect(needsALook([bus("A", airport.poly[mid]!, { updatedAt: old })])[0]!.text).toContain("went silent while driving");
    expect(needsALook([bus("A", airport.poly[mid]!, { updatedAt: old, speedKph: 0 })])).toHaveLength(0);
  });
  it("places a bus by its nearest stop", () => {
    const s = airport.stops.find((x) => x.name.trim() === "Patong PEA")!;
    expect(placeOf(bus("A", [s.lat, s.lng]))).toBe("Patong PEA");
  });
});
