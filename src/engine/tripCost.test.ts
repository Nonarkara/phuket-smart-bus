import { describe, expect, it } from "vitest";
import { DIESEL, loanPayment, newBus, SEATS, TRIP_KM, tripCost, TRIPS_PER_BUS, TRIPS_PER_DAY } from "./tripCost";

describe("tripCost", () => {
  it("costs the line's real length and the published trips", () => {
    expect(TRIP_KM).toBeCloseTo(54.25, 1);
    expect(TRIPS_PER_DAY).toBe(58);
    expect(TRIPS_PER_BUS).toBeCloseTo(4.46, 2);
  });
  it("takes 15 riders to pay for a trip at the December 2026 diesel price", () => {
    const t = tripCost({ riders: 18 });
    expect(t.total).toBeCloseTo((DIESEL.baht / 3.5 + 8 + 4.5 + 3.5) * TRIP_KM, 6);
    expect(t.breakEven).toBe(15);
    expect(t.left).toBeCloseTo(1800 - t.total, 6);
    expect(t.costs.reduce((n, c) => n + c.baht, 0)).toBeCloseTo(t.total, 6);
  });
  it("gives every seat one use, and the costs exactly the seats that pay", () => {
    for (const riders of [0, 7, 15, 18, 25]) for (const diesel of [25, 38.64, 55]) for (const fare of [50, 100, 150]) {
      const t = tripCost({ riders, diesel, fare });
      expect(t.seats).toHaveLength(SEATS);
      expect(t.costs.reduce((n, c) => n + c.seats, 0)).toBe(t.breakEven);
      expect(t.seats.filter((s) => s !== "empty" && s !== "unpaid")).toHaveLength(riders);
      expect(t.seats.includes("unpaid")).toBe(riders < Math.min(t.breakEven, SEATS));
      // Nothing is left over until the last cost is paid.
      if (t.seats.includes("left")) expect(t.left).toBeGreaterThan(0);
    }
  });
  it("asks more of a new bus, which has a loan to pay", () => {
    expect(loanPayment(4_000_000, 7.35, 7)).toBeCloseTo(61_050, -2);
    expect(loanPayment(1200, 0, 1)).toBe(100);
    const at18 = newBus(tripCost({ riders: 18 }));
    expect(at18.ridersNeeded).toBe(20);
    expect(at18.leftPerMonth).toBeLessThan(at18.paymentPerMonth);
    const at20 = newBus(tripCost({ riders: 20 }));
    expect(at20.leftPerMonth).toBeGreaterThanOrEqual(at20.paymentPerMonth);
  });
});
