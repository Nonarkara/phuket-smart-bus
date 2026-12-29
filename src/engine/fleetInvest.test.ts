import { describe, expect, it } from "vitest";
import { bestDeal, co2Saved, CURVE, curveAt, curveFor, dealOf, DEFAULTS, demandScale, fareNeeded, financeOf, LENDERS, loanBook, MAX_ADDED, oneMore, pays, planOf, profitOf, rateOfReturn, ridersToPay, runningCost, scoreOf, stopAt, supportNeeded, type FleetCurve } from "./fleetInvest";
import { tripCost } from "./tripCost";

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** A made-up line where bus n adds a known number of riders, so the answers do not move with the data file. */
const curveOf = (perBus: number[]): FleetCurve => {
  const riders = [0];
  for (const r of perBus) riders.push(riders.at(-1)! + r);
  const flat = riders.map(() => 20);
  const rows = [0.1, 3].map(() => ({ riders, fromAirport: riders, waitMin: flat, gapMin: flat }));
  return { ...CURVE, scales: [0.1, 3], curves: { recorded: rows, timetable: rows } };
};

describe("fleetInvest", () => {
  it("splits the ten years into one row a bus, and stops before the first that loses", () => {
    const plan = planOf(DEFAULTS, curveOf([90, 90, 90, 20, 5]));
    const rows = oneMore(DEFAULTS, plan.cases);
    const end = profitOf(DEFAULTS, plan.cases[4]!).sofar.at(-1)!;
    expect(sum(rows.slice(0, 4).map((r) => r.spent))).toBeCloseTo(end.total, 2);
    expect(sum(rows.slice(0, 4).map((r) => r.back))).toBeCloseTo(end.fares, 2);
    expect(rows[2]!.left).toBeGreaterThan(0);
    expect(rows[3]!.left).toBeLessThan(0);
    expect(stopAt(rows)).toBe(3);
    expect(stopAt(oneMore(DEFAULTS, planOf(DEFAULTS, curveOf([5, 90])).cases))).toBe(0);
  });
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
  it("turns a profit in the month everything earned passes everything spent, purchase included", () => {
    const c = planOf(DEFAULTS).cases[5]!;
    const { month, sofar, roundTrips } = profitOf(DEFAULTS, c);
    const end = sofar.at(-1)!;
    expect(Object.values(end.spent).reduce((a, v) => a + v, 0)).toBeCloseTo(end.total, 2);
    expect(end.fares - end.total).toBeCloseTo(c.years.reduce((a, y) => a + y.cash, 0) - c.ownMoney, 2);
    const at = (m: number) => { const k = Math.floor((m - 1e-9) / 12); const t = m / 12 - k; const gap = (n: number) => sofar[n]!.fares - sofar[n]!.total; return gap(k) + (gap(k + 1) - gap(k)) * t; };
    expect(at(month!)).toBeGreaterThanOrEqual(0);
    expect(at(month! - 1)).toBeLessThan(0);
    expect(roundTrips).toBeCloseTo((5 * 2 * DEFAULTS.daysPerYear * month!) / 12, 6);
    expect(profitOf(DEFAULTS, planOf(DEFAULTS).cases[MAX_ADDED]!).month).toBeNull();
  });
  it("gives the bank its loan and interest when fares allow, and no more than the fares leave when they do not", () => {
    const good = financeOf(DEFAULTS, 1, 200);
    const book = loanBook(DEFAULTS, good);
    expect(book.unpaid).toBe(0);
    expect(book.lateMonths).toBe(0);
    expect(book.gain).toBeCloseTo(good.years.reduce((a, y) => a + y.interest, 0), 0);
    const empty = loanBook(DEFAULTS, financeOf(DEFAULTS, 1, 0));
    expect(empty.received).toBe(0);
    expect(empty.gain).toBe(-empty.lent);
    expect(dealOf(DEFAULTS, financeOf(DEFAULTS, 1, 0))).toBe("unpaid");
  });
  it("pays only interest in the grace years, clears the loan after, and never lends past the bus's life", () => {
    const i = { ...DEFAULTS, ...LENDERS.development, loanYears: 15 };
    const c = financeOf(i, 1, 300);
    expect(c.years[0]!.repaid).toBe(0);
    expect(c.years[i.graceYears]!.repaid).toBeGreaterThan(0);
    expect(c.years.at(-1)!.owed).toBe(0);
    expect(c.grant + c.loan + c.ownMoney).toBeCloseTo(c.capital, 6);
  });
  it("brings fewer fares while riders are still finding the buses", () => {
    const [now, slow] = [0, 12].map((rampMonths) => financeOf({ ...DEFAULTS, rampMonths }, 1, 100).years);
    expect(slow![0]!.fares).toBeLessThan(now![0]!.fares);
    expect(slow![1]!.fares).toBeCloseTo(now![1]!.fares, 6);
  });
  it("finds each lender a best deal that really is a deal, and none better one bus away", () => {
    for (const id of ["small", "big", "development"] as const) {
      const i = { ...DEFAULTS, ...LENDERS[id] };
      const riders = planOf(i).cases.map((c) => c.ridersPerDay);
      const best = bestDeal(id, i, riders)!;
      const at = { ...i, loanShare: best.loanShare };
      expect(dealOf(at, financeOf(at, best.added, riders[best.added]!))).toBe("yes");
      const next = financeOf(at, best.added + 1, riders[best.added + 1]!);
      expect(dealOf(at, next) !== "yes" || scoreOf(id, at, next) <= best.score + 1).toBe(true);
    }
  });
  it("splits the added riders into from and to the airport", () => {
    const p = planOf(DEFAULTS);
    p.cases.forEach((c, n) => {
      expect(p.fromAirport[n]!).toBeGreaterThanOrEqual(0);
      expect(p.fromAirport[n]!).toBeLessThanOrEqual(c.ridersPerDay + 0.2);
    });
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
