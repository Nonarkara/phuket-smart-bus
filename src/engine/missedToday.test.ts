import { describe, expect, it } from "vitest";
import { atMinute } from "./demandSupplyEngine";
import { missedToday, twoFigures } from "./missedToday";

describe("missedToday", () => {
  it.each([181, 495, 1110, 1439])("adds up, hour by hour, to what the model lost since 03:00 (minute %i)", (min) => {
    const { total, hours } = missedToday(min);
    const lost = (m: number) => atMinute(m).abandonedCum + atMinute(m).outLostCum;
    expect(hours.reduce((s, h) => s + h.riders, 0)).toBe(total);
    expect(total).toBe(lost(min) - lost(180));
    expect(hours.every((h) => h.riders >= 0)).toBe(true);
    expect(hours.at(-1)!.hour).toBe(Math.floor((min - 1) / 60));
  });
  it("has nothing to say before the service day starts", () => {
    expect(missedToday(30)).toEqual({ total: 0, hours: [] });
  });
});

it("keeps two figures", () => {
  expect([0, 7, 42, 137, 1830, 12_650].map(twoFigures)).toEqual([0, 7, 42, 140, 1800, 13_000]);
});
