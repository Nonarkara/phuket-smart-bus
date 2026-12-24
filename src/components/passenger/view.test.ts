import { LINES } from "../v2/fleetRows";
import { downTheRoad, placesOn } from "./places";
import { figureEms, placeNext, readsRight, toKm, toPage } from "./view";
import { wideView } from "./NextBoard";

const line = (id: string) => LINES.find((l) => l.routeId === id)!;
const airport = line("rawai-airport");
const col = (x: number) => ({ x, half: 40 });
const base = { width: 1440, margin: 100, gap: 22, units: 2.4, max: 160, min: 84 };

describe("the next bus and the places down the road share one line", () => {
  it("never puts the figure on a time it keeps, wherever the stop is", () => {
    for (const right of [true, false]) for (let stopX = 110; stopX <= 1300; stopX += 35) {
      const columns = [110, 580, 680, 880, 1033, 1136, 1301].map(col);
      const p = placeNext({ ...base, stopX, right, columns });
      const end = p.left + p.size * base.units;
      expect(p.left).toBeGreaterThanOrEqual(99.9);
      expect(end).toBeLessThanOrEqual(1340.1);
      for (const c of p.kept) expect(right ? c.x - c.half - end : p.left - (c.x + c.half)).toBeGreaterThanOrEqual(21.9);
      if (p.kept.length) expect(p.size).toBeGreaterThanOrEqual(base.min);
    }
  });

  it("drops the nearest place, not the figure's size", () => {
    const p = placeNext({ ...base, margin: 500, stopX: 580, right: true, columns: [col(680), col(880), col(1300)] });
    expect(p.kept.map((c) => c.x)).toEqual([880, 1300]);
  });

  it("sets a unit smaller than its figure", () => {
    expect(figureEms("22", "min") - figureEms("22")).toBeLessThan(figureEms("22"));
  });
});

describe("the drawing", () => {
  it("lays the airport road left to right in the order the bus drives it", () => {
    const view = wideView(airport, 1440, 789, 1);
    const xs = placesOn(airport).map((p) => toPage(view, toKm(airport.stops[p.index]!.lat, airport.stops[p.index]!.lng)).x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(xs[0]).toBeGreaterThan(60);
    expect(xs.at(-1)).toBeLessThan(1400);
    expect(readsRight(airport, true, "fwd")).toBe(true);
    expect(readsRight(line("patong-old-bus-station"), false, "fwd")).toBe(false);
  });

  it("names places at stops the line really has, on their own part of it", () => {
    for (const l of LINES) {
      const along = placesOn(l).map((p) => l.stops[p.index]!.alongM);
      expect([...along].sort((a, b) => a - b)).toEqual(along);
    }
  });
});

describe("when the bus reaches the places down the road", () => {
  it("each place is later than the one before it, both ways", () => {
    const south = downTheRoad(airport, airport.stops[0]!, "fwd", 14 * 60);
    expect(south.map((r) => r.place.name.en)).toEqual(["Surin", "Kamala", "Patong", "Karon", "Kata", "Rawai"]);
    const north = downTheRoad(airport, airport.stops[29]!, "rev", 13 * 60 + 45);
    expect(north.at(-1)!.place.name.en).toBe("Airport");
    for (const road of [south, north]) for (let i = 1; i < road.length; i++) expect(road[i]!.atMin!).toBeGreaterThan(road[i - 1]!.atMin!);
  });

  it("follows the last run past midnight to its end", () => {
    const last = downTheRoad(airport, airport.stops[0]!, "fwd", 23 * 60 + 30);
    expect(last.at(-2)!.atMin).toBe(24 * 60 + 87);
    expect(last.at(-1)!.atMin).toBe(24 * 60 + 110);
  });
});
