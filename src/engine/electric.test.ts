import { describe, expect, it } from "vitest";
import { stepsOf, termRows, versus } from "./electric";
import { DEFAULT_CHOICES, everyone, FUNDERS } from "./everyone";

const C = DEFAULT_CHOICES;
describe("electric against diesel", () => {
  const v = versus(C);
  it("is the same buses on the same trips with the same riders", () => {
    expect(v.electric.day.fleet).toBe(v.diesel.day.fleet);
    expect(v.electric.day.riders).toBe(v.diesel.day.riders);
    expect(v.electric.day.electric).toBe(v.electric.day.fleet);
    expect(v.diesel.day.electric).toBe(0);
  });
  it("agrees with the money engine: a kilometre and a bus cost the same in both", () => {
    for (const s of [v.electric, v.diesel]) {
      expect(s.perKm * s.day.kmPerDay * 365).toBeCloseTo(s.day.money.years[0]!.running, -1);
      expect(s.price * s.day.fleet).toBeCloseTo(s.day.money.capital, 3);
    }
    expect(v.electric.day.co2 - v.diesel.day.co2).toBeCloseTo(((v.diesel.kg - v.electric.kg) * v.electric.day.kmPerDay * 365) / 1000, 6);
  });
  it("costs more to buy, less to drive, and crosses inside the bus's life", () => {
    expect(v.electric.price).toBeGreaterThan(v.diesel.price);
    expect(v.electric.perKm).toBeLessThan(v.diesel.perKm);
    expect(v.electric.kg).toBeGreaterThan(0);
    const spent = (s: typeof v.electric) => s.price + s.perKm * v.kmPerBusYear * v.evenYears!;
    expect(spent(v.electric)).toBeCloseTo(spent(v.diesel), 0);
  });
  it("takes longer when buses drive less, and never pays when they stand", () => {
    expect(versus(C, { km: 0.5 }).evenYears!).toBeGreaterThan(v.evenYears!);
    expect(versus(C, { km: 0.05 }).evenYears).toBeNull();
  });
  it("prices a mixed fleet between the two", () => {
    const half = everyone({ ...C, electric: 0.5 });
    expect(half.electric).toBe(Math.round(half.fleet / 2));
    expect(half.money.capital).toBeGreaterThan(v.diesel.day.money.capital);
    expect(half.money.capital).toBeLessThan(v.electric.day.money.capital);
  });
});

describe("the lender's side", () => {
  it("lowers the monthly payment with a lower rate and with more years", () => {
    const [usual, rate, years, both] = termRows(C);
    expect(usual!.day.money.cover).toBeCloseTo(everyone({ ...C, funder: "thai" }).money.cover!, 9);
    expect(rate!.monthly).toBeLessThan(usual!.monthly);
    expect(years!.monthly).toBeLessThan(usual!.monthly);
    expect(both!.day.money.cover!).toBeGreaterThan(usual!.day.money.cover!);
  });
  it("adds buses step by step, each one safe for its lender", () => {
    const steps = stepsOf(C);
    for (const s of steps) {
      expect(s.more).toBeGreaterThan(0);
      expect(s.day!.money.cover!).toBeGreaterThanOrEqual(FUNDERS[C.funder].cover);
    }
    expect(steps.reduce((a, s) => a + s.more, 0)).toBe(steps.at(-1)!.day!.fleet);
  });
});
