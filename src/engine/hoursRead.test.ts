import { describe, expect, it, vi } from "vitest";
import { longestWait } from "./nowReadout";
import { hoursText, sidesOf, worstHour } from "./hoursRead";
import { getHourlyBalance } from "./v2OpsPanel";
import { missedForServiceDay, missedToday } from "./missedToday";

describe("riders and seats by hour", () => {
  const rows = getHourlyBalance();
  it("never carries more riders than there were seats", () => {
    for (const s of rows.flatMap(sidesOf)) expect(s.carried).toBeLessThanOrEqual(s.seats);
  });
  it("adds up to the riders missed today that the first screen shows", () => {
    const since3 = rows.filter((r) => r.hour >= 3).flatMap(sidesOf).reduce((sum, s) => sum + s.missed, 0);
    expect(Math.abs(since3 - missedToday(1440).total)).toBeLessThanOrEqual(1);
  });
  it("names the worst hour that is already over", () => {
    const worst = worstHour(rows, 24)!;
    expect(Math.max(...rows.map((r) => r.abandonedPax + r.outLostPax))).toBe(worst.abandonedPax + worst.outLostPax);
    expect(worstHour(rows, 3)).toBeNull();
    expect(hoursText({ ...worst, abandonedPax: 0, outLostPax: 7 })).toBe("7 missed going to the airport");
  });
});

describe("riders missed, across midnight", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  it("keeps the ending day's count until 03:00, and never invents one", () => {
    expect(missedForServiceDay("2026-12-26", "the buses recorded", 45)).toBeNull();
    const late = missedForServiceDay("2026-12-26", "the buses recorded", 1439)!;
    expect(late.riders).toBeGreaterThan(0);
    expect(missedForServiceDay("2026-12-26", "the timetable", 45)).toEqual(late);
    expect(missedForServiceDay("2026-12-27", "the timetable", 45)).toBeNull();
  });
});

describe("the longest wait of the day", () => {
  it("is the widest gap between two recorded departures", () => {
    expect(longestWait([500, 530, 593.2, 620])).toEqual({ fromMin: 530, toMin: 593.2, min: 63 });
    expect(longestWait([500])).toBeNull();
  });
});
