import { LINES } from "../v2/fleetRows";
import { rideBetween, spread } from "./PickIsland";

const line = (id: string) => LINES.find((l) => l.routeId === id)!;
const points = (d: string) => d.match(/[ML]/g)!.length;

describe("the island to choose from", () => {
  it("leaves names alone when they fit and parts them evenly when they do not", () => {
    expect(spread([50, 150], [20, 20], 0, 300)).toEqual([50, 150]);
    const [a, b] = spread([100, 110], [20, 20], 0, 300);
    expect(b! - a!).toBe(40);
    expect((a! + b!) / 2).toBe(105);
  });

  it("keeps crowded names in order, apart and on the page", () => {
    const half = [30, 90, 40, 30];
    const xs = spread([10, 12, 15, 395], half, 0, 400);
    xs.forEach((x, i) => {
      expect(x - half[i]!).toBeGreaterThanOrEqual(-1e-9);
      expect(x + half[i]!).toBeLessThanOrEqual(400 + 1e-9);
      if (i) expect(x - xs[i - 1]!).toBeGreaterThanOrEqual(half[i]! + half[i - 1]! - 1e-9);
    });
  });

  it("draws the same road out and back, and goes on round a loop", () => {
    const air = line("rawai-airport");
    expect(rideBetween(air, air.stops[0]!, air.stops[16]!)).toBe(rideBetween(air, air.stops[16]!, air.stops[0]!));
    const loop = line("dragon-line");
    const [a, b] = [loop.stops[11]!, loop.stops[3]!];
    expect(points(rideBetween(loop, a, b)) + points(rideBetween(loop, b, a))).toBeGreaterThanOrEqual(loop.poly.length);
  });
});
