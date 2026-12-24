import { describe, expect, it } from "vitest";
import geometry from "@shared/lineGeometry.json";
import type { LatLngTuple } from "@shared/types";
import { haversineDistanceMeters } from "./geo";
import { getDirectionPolyline } from "./routes";

const T1: LatLngTuple = [7.884101493, 98.39575082];
const T2: LatLngTuple = [7.9178, 98.3947];
const PATONG: LatLngTuple = [7.8874, 98.2912];
const longestStep = (poly: number[][]) => Math.max(...poly.slice(1).map((p, i) => haversineDistanceMeters(poly[i] as LatLngTuple, p as LatLngTuple)));

describe("the drawn lines", () => {
  it("follow a road all the way: no line jumps over a hill", () => {
    for (const line of geometry) expect(longestStep(line.poly), line.routeId).toBeLessThan(250);
  });

  it("the Patong line runs from Terminal 1 to Patong, without the Terminal 2 shuttle's stops", () => {
    const line = geometry.find((l) => l.routeId === "patong-old-bus-station")!;
    expect(line.stops[0]!.name).toBe("Phuket Bus Terminal 1");
    expect(line.stops[line.stops.length - 1]!.name).toBe("Patong");
    expect(line.lengthM).toBeLessThan(19_000);
    expect(line.stops.map((s) => s.name)).not.toContain("Phuket Bus Terminal 2");
  });

  it("the Dragon loop closes and passes all fifteen of its stops", () => {
    const loop = geometry.find((l) => l.routeId === "dragon-line")!;
    expect(haversineDistanceMeters(loop.poly[0] as LatLngTuple, loop.poly[loop.poly.length - 1] as LatLngTuple)).toBeLessThan(20);
    expect(loop.stops).toHaveLength(15);
    for (const s of loop.stops) expect(s.offM, s.name).toBeLessThan(50);
  });

  it("each run of the town road has its own drawing, found again from its first point", () => {
    for (const [from, to] of [[T1, PATONG], [PATONG, T1], [T1, T2], [T2, T1]] as const) {
      const run = getDirectionPolyline("patong-old-bus-station", from, to);
      expect(haversineDistanceMeters(run[0]!, from)).toBeLessThan(50);
      expect(haversineDistanceMeters(run[run.length - 1]!, to)).toBeLessThan(50);
      expect(longestStep(run)).toBeLessThan(250);
      expect(getDirectionPolyline("patong-old-bus-station", run[0]!)).toEqual(run);
    }
  });
});
