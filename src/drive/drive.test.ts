import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import geometry from "@shared/lineGeometry.json";
import { decodeWorld, type World } from "./world";
import { Trip } from "./trip";
import { lightAt, sunAt } from "./sky";
import { bonusSums, hillLine, rainOf, speedSummary } from "../components/v2/seatFacts";

let world: World;
beforeAll(() => {
  const raw = gunzipSync(readFileSync("public/data/drive.bin"));
  world = decodeWorld(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
});

describe("The island the driver sees", () => {
  it("has the operator's road, about as long as the published line", () => {
    const line = (geometry as { routeId: string; lengthM: number }[]).find((l) => l.routeId === "rawai-airport")!;
    expect(Math.abs(world.length - line.lengthM) / line.lengthM).toBeLessThan(0.02);
  });
  it("keeps the road on dry land and no steeper than a bus climbs", () => {
    for (let m = 0; m < world.length; m += 25) {
      const p = world.pose(m);
      expect(p.y).toBeGreaterThan(0);
      expect(Math.abs(p.grade)).toBeLessThan(0.15);
    }
  });
  it("never lets the hill stand through the road", () => {
    for (let m = 50; m < world.length - 50; m += 97) { const p = world.pose(m); expect(world.groundY(p.x, p.z)).toBeLessThan(p.y); }
  });
  it("names every stop in both languages, in order", () => {
    const stops = world.head.stops;
    expect(stops.every((s) => s.name && s.th)).toBe(true);
    expect(stops.map((s) => s.m)).toEqual(stops.map((s) => s.m).sort((a, b) => a - b));
  });
});

describe("The recorded trip", () => {
  it("passes through every recorded position and never rolls back", () => {
    const trip = new Trip(world.head.trip);
    for (const [sec, m] of world.head.trip) expect(trip.at(sec).m).toBeCloseTo(m, 3);
    let last = -1;
    for (let sec = 0; sec <= trip.seconds; sec += 2) { const { m, kph } = trip.at(sec); expect(m).toBeGreaterThanOrEqual(last - 1e-6); expect(kph).toBeLessThan(80); last = m; }
  });
  it("finds the moment the bus stood at a place", () => {
    const trip = new Trip(world.head.trip);
    expect(trip.at(trip.when(31_200)).m).toBeCloseTo(31_200, 0);
  });
  it("carries no plate, name or date", () => {
    expect(JSON.stringify(world.head)).not.toMatch(/10-1\d{3}|plate|driver|20\d\d-\d\d/i);
  });
});

describe("The light", () => {
  it("is dark at night, and rain shortens the view", () => {
    expect(lightAt(sunAt(12), 0).night).toBe(0);
    expect(lightAt(sunAt(21), 0).night).toBeGreaterThan(0.9);
    expect(lightAt(sunAt(12), 1).view).toBeLessThan(lightAt(sunAt(12), 0).view);
  });
});

describe("The page's sums", () => {
  it("pays every driver four times a year", () => {
    const s = bonusSums(10_000);
    expect(s.perYear).toBe(s.drivers * 40_000);
    expect(bonusSums(0).perTrip).toBe(0);
  });
  it("shows a dry road only when the gauge is dry", () => {
    expect(rainOf(0)).toBe(0);
    expect(rainOf(0.2)).toBeGreaterThan(0.1);
    expect(rainOf(90)).toBe(1);
  });
  it("counts the readings it was given", () => {
    expect(speedSummary([[0, 0, 60], [60, 500, 61]])).toEqual({ total: 2, under60: 1, fastest: 61 });
    expect(hillLine(world, 300, 60)).toMatch(/^M0\.0 /);
  });
});
