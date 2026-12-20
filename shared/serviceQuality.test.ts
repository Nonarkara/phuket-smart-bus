import { describe, expect, it } from "vitest";
import {
  averageWait, busesNeeded, classifyRun, gapOpenAt, gaps, longGapThreshold, longestGap, usualGapByHour,
} from "./serviceQuality";

describe("service quality rules", () => {
  it("average wait is Σg²/2Σg: even gaps give half the gap, uneven gaps cost more", () => {
    expect(averageWait([30, 30])).toBe(15);
    expect(averageWait([10, 50])).toBeCloseTo(21.667, 3);
    expect(averageWait([])).toBeNull();
  });

  it("longest gap and the gaps between sorted departures", () => {
    expect(gaps([600, 540, 660])).toEqual([60, 60]);
    expect(longestGap([20, 75, 30])).toBe(75);
    expect(longestGap([])).toBeNull();
  });

  it("the gap open at a minute: since the last departure, and the next if known", () => {
    expect(gapOpenAt([540, 600, 720], 650)).toEqual({ lastMin: 600, sinceMin: 50, nextMin: 720 });
    expect(gapOpenAt([540, 600], 700)).toEqual({ lastMin: 600, sinceMin: 100, nextMin: null });
    expect(gapOpenAt([540], 500)).toBeNull();
    expect(gapOpenAt([540, 600], 600)?.sinceMin).toBe(0);
  });

  it("usual gap by hour: needs 3 days, else null", () => {
    // Departures at 09:00 and 10:30 on three days, and at 09:00 and 09:40 on one more.
    const day = [540, 630];
    const r = usualGapByHour([day, day, day, [540, 580]]);
    expect(r).toEqual([{ hour: 9, days: 4, medianGapMin: 90 }]);
    expect(usualGapByHour([day, day])[0]).toEqual({ hour: 9, days: 2, medianGapMin: null });
  });

  it("long-gap threshold reuses the insights rule: 1.5× usual, never under an hour", () => {
    expect(longGapThreshold(30)).toBe(60);
    expect(longGapThreshold(60)).toBe(90);
  });

  it("classifies a run by how far it got: end, short working (40 km+), other", () => {
    expect(classifyRun(53, 53)).toBe("reached-end");
    expect(classifyRun(45, 53)).toBe("short-working");
    expect(classifyRun(39.9, 53)).toBe("other");
  });

  it("buses needed for a target gap is the cycle over the gap, rounded up", () => {
    expect(busesNeeded(30, 297)).toBe(10);
    expect(busesNeeded(60, 297)).toBe(5);
    expect(busesNeeded(0, 297)).toBeNull();
  });
});
