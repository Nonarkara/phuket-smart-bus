import { BUS_CAPACITY } from "./demandSupplyEngine";
import { directionalCapacity, getHourlyBalance } from "./v2OpsPanel";

describe("operations demand/supply gap", () => {
  it("does not use spare airport-bound seats for island-bound riders", () => {
    expect(directionalCapacity(35, -40)).toEqual({
      island: { short: 35, departures: 2 },
      airport: { short: 0, departures: 0 },
    });
  });

  it("needs a departure in each direction even when their sum fits one bus", () => {
    const result = directionalCapacity(10, 10);
    expect(result.island.departures + result.airport.departures).toBe(2);
  });
  it("prices the shortfall as whole buses independently in each direction", () => {
    for (const row of getHourlyBalance()) {
      const expected = Math.ceil(Math.max(0, row.inGapPax) / BUS_CAPACITY)
        + Math.ceil(Math.max(0, row.outGapPax) / BUS_CAPACITY);
      expect(row.busesToAdd).toBe(expected);
    }
  });
});
