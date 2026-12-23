import { describe, expect, it } from "vitest";
import { AIRPORT_LINE, getReplayRuns, runsOf } from "./dayLines";

type Day = Parameters<typeof runsOf>[0];
const START = Date.parse("2026-12-22T20:00:00Z"); // 03:00 in Bangkok, minute 180 of the service day
const at = (minute: number) => START + (minute - 180) * 60_000;
const day = (points: [number, number][], over: Partial<Day> = {}): Day =>
  ({ lengthM: AIRPORT_LINE.lengthM, buses: [{ plate: "10-1196", points }], trips: [], departures: [], ...over }) as unknown as Day;
const trip = (dir: "fwd" | "rev" | "lap", from: number, to: number) => ({ plate: "10-1196", dir, departMs: at(from), arriveMs: at(to) }) as Day["trips"][number];
const left = (dir: "fwd" | "rev", from: number) => ({ plate: "10-1196", dir, departMs: at(from) }) as Day["departures"][number];

describe("runsOf", () => {
  it("draws a finished trip from its departure to its arrival, in metres", () => {
    const [run, ...more] = runsOf(day([[480, 0], [500, 0], [505, 3], [510, 6], [540, 6]], { trips: [trip("fwd", 500, 510)] }), START);
    expect(more).toEqual([]);
    expect(run).toMatchObject({ plate: "10-1196", dir: "fwd", silent: [] });
    expect(run!.seen).toEqual([[[500, 0], [505, 3000], [510, 6000]]]);
  });

  it("keeps a silence as a hole, but not a bus that stood still", () => {
    const moved = runsOf(day([[500, 0], [502, 1], [520, 9], [522, 10]], { trips: [trip("fwd", 500, 522)] }), START)[0]!;
    expect(moved.seen).toHaveLength(2);
    expect(moved.silent).toEqual([[[502, 1000], [520, 9000]]]);
    const stood = runsOf(day([[500, 0], [502, 1], [520, 1.2], [522, 2]], { trips: [trip("fwd", 500, 522)] }), START)[0]!;
    expect(stood.seen).toHaveLength(1);
    expect(stood.silent).toEqual([]);
  });

  it("ends a run without an arrival at its furthest point, and before the next departure", () => {
    const runs = runsOf(day([[500, 54], [510, 40], [520, 20], [530, 30], [540, 45], [600, 54], [610, 50]], { departures: [left("rev", 500), left("rev", 600)] }), START);
    expect(runs.map((r) => r.seen.flat().map(([m]) => m))).toEqual([[500, 510, 520], [600, 610]]);
  });

  it("does not draw a departure and its own trip twice, nor a lap", () => {
    const both = day([[500, 0], [505, 3], [510, 6]], { departures: [left("fwd", 500)], trips: [trip("fwd", 500, 510), trip("lap", 501, 510)] });
    expect(runsOf(both, START)).toHaveLength(1);
  });
});

describe("getReplayRuns", () => {
  it("runs reach the terminal they are going to, both ways", () => {
    const runs = getReplayRuns();
    for (const dir of ["fwd", "rev"] as const) {
      const mine = runs.filter((r) => r.dir === dir);
      expect(mine.length).toBeGreaterThan(10);
      for (const run of mine) {
        const last = run.seen.at(-1)!.at(-1)!;
        const short = dir === "fwd" ? AIRPORT_LINE.lengthM - last[1] : last[1];
        // Sampled every three minutes, so the last sample can be that far back.
        expect(short, `${run.key} stops ${Math.round(short)} m short`).toBeLessThan(2500);
      }
    }
  });
});
