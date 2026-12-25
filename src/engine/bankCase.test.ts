import { describe, expect, it } from "vitest";
import { ADB_HURDLE_PCT, gainsOf, HIGHWAY_2024, HIGHWAY_KM, rowOf, shocksOf, taxiCost } from "./bankCase";
import { DEFAULT_CHOICES, everyone } from "./everyone";

describe("the case for a development bank", () => {
  const all = everyone({ ...DEFAULT_CHOICES, share: 1 });
  it("never counts a fare as a gain to the country", () => {
    const dear = gainsOf(everyone({ ...DEFAULT_CHOICES, share: 1, fare: 200 }));
    expect(dear.returnPct).toBeCloseTo(gainsOf(all).returnPct!, 6);
  });
  it("discounts to nothing at its own economic return", () => {
    const g = gainsOf(all);
    expect(g.returnPct).toBeGreaterThan(ADB_HURDLE_PCT);
    expect(g.worth).toBeGreaterThan(0);
    const low = rowOf({ ...DEFAULT_CHOICES, share: 0.05 }).gains;
    expect(low.returnPct).toBeNull();
    expect(low.worth).toBeLessThan(0);
  });
  it("reads the highways' year the same way from deaths and from injuries", () => {
    expect((HIGHWAY_2024.deaths / HIGHWAY_2024.deathRate) * 1e8 / HIGHWAY_KM).toBeCloseTo(1, 1);
  });
  it("saves lives only on kilometres no longer driven, the buses' own taken off", () => {
    const g = gainsOf(all);
    expect(g.km).toBeCloseTo((all.taxiKm - all.kmPerDay) * 365, 3);
    expect(g.deaths).toBeCloseTo((g.km / 1e8) * 0.75, 9);
  });
  it("keeps the bank's money apart from the country's gains", () => {
    const row = rowOf({ ...DEFAULT_CHOICES, share: 0.05 });
    expect(row.day.book.unpaid).toBeGreaterThan(0);
    expect(all.book.received).toBeCloseTo(all.book.lent + all.book.gain, 3);
  });
  it("is worse off in every test, and prices a taxi by the meter", () => {
    const [base, ...worse] = shocksOf({ ...DEFAULT_CHOICES, share: 0.15 });
    for (const w of worse) expect(w.row.gains.worth, w.label).toBeLessThan(base!.row.gains.worth);
    expect(taxiCost(2)).toBe(50);
    expect(taxiCost(15)).toBe(50 + 156);
  });
});
