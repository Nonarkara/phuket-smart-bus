import { describe, expect, it } from "vitest";
import { co2Saved, CURVE, curveAt, curveFor, DEFAULTS, demandScale, fareNeeded, financeOf, MAX_ADDED, pays, planOf, rateOfReturn, ridersToPay, runningCost, supportNeeded, type FleetCurve } from "./fleetInvest";
import { tripCost } from "./tripCost";

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** A made-up line where bus n adds a known number of riders, so the answers do not move with the data file. */
const curveOf = (perBus: number[]): FleetCurve => {
  const riders = [0];
  for (const r of perBus) riders.push(riders.at(-1)! + r);
  const flat = riders.map(() => 20);
  const rows = [0.1, 3].map(() => ({ riders, waitMin: flat, gapMin: flat }));
  return { ...CURVE, scales: [0.1, 3], curves: { recorded: rows, timetable: rows } };
};

describe("fleetInvest", () => {
  it("repays the loan to nothing in the loan's years, and every baht of fares is somewhere", () => {
    const c = financeOf(DEFAULTS, 3, 260);
    expect(c.loan + c.ownMoney).toBeCloseTo(c.capital, 6);
    expect(sum(c.years.map((y) => y.repaid))).toBeCloseTo(c.loan, 0);
    expect(c.years[DEFAULTS.loanYears - 1]!.owed).toBe(0);
    for (const y of c.years) expect(y.fares).toBeCloseTo(y.running + y.interest + y.repaid + y.tax + y.cash, 6);
  });
  it("taxes a loss-making start only once its losses are used up", () => {
    const c = financeOf(DEFAULTS, 1, ridersToPay(DEFAULTS));
    expect(c.years[0]!.tax).toBe(0);
    expect(c.years.at(-1)!.tax).toBeGreaterThan(0);
  });
  it("costs a diesel kilometre the same as What a trip earns", () => {
    const i = { ...DEFAULTS, power: "diesel" as const, daysPerYear: 1 };
    expect(runningCost(i).total).toBeCloseTo(4 * tripCost({ riders: 10 }).total, 6);
  });
  it("breaks even exactly at the riders it asks for", () => {
    const at = financeOf(DEFAULTS, 1, ridersToPay(DEFAULTS));
    expect(at.value).toBeCloseTo(0, 0);
    expect(at.ownerReturn).toBeCloseTo(DEFAULTS.ownerPct, 3);
    expect(planOf(DEFAULTS).yearlyCost).toBeCloseTo(at.years[0]!.fares, 0);
  });
  it("finds a rate of return, and none for money never returned", () => {
    expect(rateOfReturn([-100, 110])).toBeCloseTo(10, 6);
    expect(rateOfReturn([-100, 50])).toBeNull();
  });
  it("puts the sweet spot at the last bus whose own riders pay for it", () => {
    const need = ridersToPay(DEFAULTS) * (25 / 23);
    const p = planOf(DEFAULTS, curveOf([need * 1.6, need * 1.4, need * 1.2, need * 0.9, need * 0.5, 0]));
    expect(p.best).toBe(3);
    expect(p.bankLimit).toBeGreaterThanOrEqual(p.best);
    expect(p.islandLimit).toBeGreaterThanOrEqual(p.best);
    expect(planOf(DEFAULTS, curveOf([need * 0.9, 1])).best).toBe(0);
  });
  it("asks for exactly the support that closes the gap past the sweet spot", () => {
    const p = planOf(DEFAULTS);
    expect(supportNeeded(p, p.best).perYear).toBe(0);
    if (p.islandLimit > p.best) expect(supportNeeded(p, p.islandLimit).perYear).toBeGreaterThan(0);
  });
  it("loses riders as the fare rises, and names a fare that pays", () => {
    expect(demandScale(DEFAULTS)).toBe(1);
    expect(demandScale({ ...DEFAULTS, fare: 200 })).toBeLessThan(demandScale(DEFAULTS));
    const fare = fareNeeded(DEFAULTS, 12);
    if (fare !== null) {
      const c = planOf({ ...DEFAULTS, fare }).cases[12]!;
      expect(pays({ ...DEFAULTS, fare }, c)).toBe(true);
      expect(c.cover!).toBeGreaterThanOrEqual(DEFAULTS.cover);
    }
  });
  it("carries the airport's own yearly passengers whichever way the empty flight hours are read", () => {
    const passengers = (flights: "listed" | "filled") => {
      const i = { ...DEFAULTS, flights };
      return demandScale(i) * curveFor(i).modelPassengersPerDay;
    };
    expect(passengers("filled")).toBeCloseTo(passengers("listed"), 6);
    expect(CURVE.filled.modelPassengersPerDay).toBeGreaterThan(CURVE.modelPassengersPerDay);
    expect(planOf({ ...DEFAULTS, flights: "filled" }).cases[5]!.ridersPerDay).not.toBe(planOf(DEFAULTS).cases[5]!.ridersPerDay);
  });
  it("saves more CO₂ on electricity than on diesel, and none with empty buses", () => {
    expect(co2Saved(DEFAULTS, 5, 100_000, "electric")).toBeGreaterThan(co2Saved(DEFAULTS, 5, 100_000, "diesel"));
    expect(co2Saved(DEFAULTS, 5, 0, "electric")).toBeLessThan(0);
  });
  it("has a built curve that never loses riders by adding a bus or by stronger demand", () => {
    for (const service of ["recorded", "timetable"] as const) {
      for (const scale of CURVE.scales) {
        const r = curveAt(scale, "riders", service);
        expect(r).toHaveLength(MAX_ADDED + 1);
        for (let n = 1; n < r.length; n++) expect(r[n]!).toBeGreaterThanOrEqual(r[n - 1]! - 1e-6);
      }
      expect(curveAt(2, "riders", service)[5]!).toBeGreaterThan(curveAt(0.5, "riders", service)[5]!);
    }
  });
});
