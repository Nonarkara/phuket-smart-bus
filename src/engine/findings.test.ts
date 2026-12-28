import { describe, expect, it } from "vitest";
import type { ArchiveRow } from "./archive";
import { randomWait, seenByDeparture, waitByHour } from "./findings";

const row = (left: number[], date = "2026-12-01"): ArchiveRow => ({ date, left, longest: null });

describe("how long a person waits", () => {
  it("is half the gap when buses are even, and more when they are not", () => {
    expect(randomWait([row([600, 630, 660, 690, 720])])).toBeCloseTo(15);
    // Same number of buses in the same two hours: gaps 10, 10, 10, 90.
    expect(randomWait([row([600, 610, 620, 630, 720])])).toBeCloseTo((3 * 50 + 4050) / 120);
  });
  it("leaves out a day the trackers were down", () => {
    expect(randomWait([row([600, 900])])).toBeNull();
    expect(waitByHour([row([600, 900])])).toEqual([]);
  });
  it("stops at the last hour that still has a bus after it, and counts to the next bus across the hour", () => {
    const hours = waitByHour([row([600, 630, 660, 690, 780])]);
    expect(hours.map((h) => h.hour)).toEqual([10, 11, 12]);
    expect(hours[2]!.min).toBeCloseTo(60 - 29.5);
  });
});

describe("which printed departures were seen", () => {
  it("gives a bus to its nearest departure only, within a quarter of an hour", () => {
    const seen = seenByDeparture([row([601, 634, 676, 720, 750]), row([600])], [600, 630, 660, 690, 720, 750]);
    // 676 is 16 minutes after 660 and 14 before 690.
    expect(seen.map((d) => d.days[0])).toEqual([true, true, false, true, true, true]);
    expect(seen.map((d) => d.days[1])).toEqual([null, null, null, null, null, null]);
    expect(seen.map((d) => d.seen)).toEqual([1, 1, 0, 1, 1, 1]);
  });
});
