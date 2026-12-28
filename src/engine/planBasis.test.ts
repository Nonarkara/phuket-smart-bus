import { ROUND_TRIP_BAHT } from "./tripCost";
import { describe, expect, it } from "vitest";
import type { SlimDay } from "@shared/insights";
import { recordedDaysOf, summarise, THIN_DAY_SHARE, planOne, typicalAfter } from "./planBasis";
import { setMeasuredAirportSupply } from "./fleetSimulator";

const day = (date: string, n: number): SlimDay => {
  const at = (min: number) => Date.parse(`${date}T00:00:00+07:00`) + min * 60_000;
  const trips = [
    ...Array.from({ length: n }, (_, i) => ({ dir: "fwd", departMs: at(495 + i * 60), arriveMs: at(495 + i * 60 + 132), minutes: 132 })),
    ...Array.from({ length: n }, (_, i) => ({ dir: "rev", departMs: at(330 + i * 65), arriveMs: at(330 + i * 65 + 145), minutes: 145 })),
  ];
  return { date, lines: [{ routeId: "rawai-airport", trips }] } as unknown as SlimDay;
};

describe("which recorded days a plan stands on", () => {
  const mondays = [day("2026-11-16", 12), day("2026-11-23", 12), day("2026-11-30", 11), day("2026-12-07", 12), day("2026-12-14", 12)];
  it("uses full days of the weekday, newest first, and ignores other weekdays", () => {
    const rows = recordedDaysOf([...mondays, day("2026-12-15", 12)], 1, "2026-12-23");
    expect(rows.map((r) => r.date)).toEqual(["2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23", "2026-11-16"]);
    expect(rows.every((r) => r.used)).toBe(true);
  });
  it("leaves out an outage, a thin day, and a day that has not finished — each with a reason", () => {
    const rows = recordedDaysOf([...mondays, day("2026-12-21", 3), day("2026-11-09", 7), day("2026-12-28", 12)], 1, "2026-12-28");
    const byDate = Object.fromEntries(rows.map((r) => [r.date, r]));
    expect(byDate["2026-12-21"]!.used).toBe(false);
    expect(byDate["2026-12-21"]!.why).toMatch(/too few departures/);
    expect(byDate["2026-11-09"]!.used).toBe(false);
    expect(byDate["2026-11-09"]!.why).toMatch(/thinly/);
    expect(7 / 12).toBeLessThan(THIN_DAY_SHARE);
    expect(byDate["2026-12-28"]!.why).toMatch(/not finished/);
    expect(rows.filter((r) => r.used)).toHaveLength(5);
  });
});

describe("the typical result and its spread", () => {
  it("the typical is the median of the days, the spread is their min and max, and the hours sum like the days", () => {
    const rows = recordedDaysOf([day("2026-11-16", 12), day("2026-11-23", 12), day("2026-11-30", 11), day("2026-12-07", 12), day("2026-12-14", 12)], 1, "2026-12-23");
    const runs = rows.map((r) => planOne(1, r.supply, ROUND_TRIP_BAHT, 100));
    setMeasuredAirportSupply({});
    const s = summarise(1, runs);
    const central = runs.map((r) => r.plan.missedTotal.central).sort((a, b) => a - b);
    expect(s.n).toBe(5);
    expect(s.missedCentral).toEqual({ typical: central[2], min: central[0], max: central.at(-1) });
    expect(s.missedTotal.low).toBeLessThanOrEqual(s.missedTotal.central);
    expect(s.missedTotal.central).toBeLessThanOrEqual(s.missedTotal.high);
    expect(s.hours).toHaveLength(24);
    if (s.busesLow) expect(s.busesLow.min).toBeLessThanOrEqual(s.busesLow.typical);
  });
  it("one run (the timetable) has no spread", () => {
    const s = summarise(2, [planOne(2, null, ROUND_TRIP_BAHT, 100)]);
    setMeasuredAirportSupply({});
    expect(s.n).toBe(1);
    expect(s.missedCentral.min).toBe(s.missedCentral.max);
  });
  it("adds to the typical day what the plan adds to a day, not the difference of two medians", () => {
    const tier = (n: number) => ({ fwd: { departures: n, gapsMin: [], averageWaitMin: 20, longestGapMin: null }, rev: { departures: n, gapsMin: [], averageWaitMin: 20, longestGapMin: null }, busesRequired: 11 });
    const s = typicalAfter([[24, 28], [29, 30], [30, 34]].map(([a, b]) => ({ before: tier(a!), after: tier(b!) })));
    expect(s.fwd.departures).toBe(33);
    expect(s.fwd.longestGapMin).toBeNull();
  });
});
