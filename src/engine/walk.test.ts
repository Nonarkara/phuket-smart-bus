import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DRAWN_MIN, oneIn, readSquares, shareWithin, WALK, without } from "./walk";

const file = (name: string) => readFileSync(`public/data/walk/${name}`);
const squares = readSquares(new Uint8Array(file("island.bin")).buffer);

describe("the walk to the bus", () => {
  it("counts every building in one subdistrict and in one square", () => {
    expect(WALK.districts.reduce((s, d) => s + d.buildings, 0)).toBe(WALK.buildings);
    expect(squares.reduce((s, q) => s + q.n, 0)).toBe(WALK.buildings);
  });
  it("adds the subdistricts up to the island at every minute, and never loses a building to a longer walk", () => {
    WALK.within.forEach((n, t) => {
      expect(WALK.districts.reduce((s, d) => s + d.within[t]!, 0)).toBe(n);
      if (t) expect(n).toBeGreaterThanOrEqual(WALK.within[t - 1]!);
    });
    expect(shareWithin(WALK, 20)).toBeLessThan(1);
  });
  it("has the ground of every stop, and no stop reaches more than the circle", () => {
    for (const s of WALK.stops) {
      const g = JSON.parse(file(`${s.id}.json`).toString());
      expect(g.streets).toHaveLength(DRAWN_MIN + 1);
      expect(g.ground).toHaveLength(DRAWN_MIN + 1);
      expect(s.reach).toBeGreaterThan(0);
      expect(s.reach).toBeLessThanOrEqual(100);
      expect(s.within).toBeLessThanOrEqual(WALK.within[DRAWN_MIN]!);
    }
  });
  it("says a share as people do", () => {
    expect(oneIn(1 / 6)).toBe("one building in six");
    expect(without(10).map((d) => d.name)).toContain("Chalong");
  });
});
