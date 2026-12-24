import { archiveSide, daysText, windowEnding } from "./archive";
import type { SlimDay } from "@shared/insights";

const day = (date: string, hours: number[]): SlimDay => ({
  date,
  lines: [{ routeId: "rawai-airport", trips: hours.map((h) => {
    const departMs = Date.parse(`${date}T00:00:00+07:00`) + h * 3_600_000;
    return { plate: "10-1207", dir: "fwd", departMs, arriveMs: departMs + 7_200_000, minutes: 120 };
  }) }],
});

describe("archive", () => {
  it("lists the days up to and including the last one", () => {
    expect(windowEnding("2026-12-02", 3)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
  });

  it("keeps a day without a record as an empty row and out of the figures", () => {
    const dates = windowEnding("2026-12-04", 4);
    const side = archiveSide([
      day(dates[0]!, [8, 8.5, 9, 9.5, 12]),
      day(dates[1]!, [8, 8.5, 9, 9.5, 11]),
      day(dates[3]!, [8, 8.5, 9, 9.5, 10]),
    ], dates, "rawai-airport", "fwd");
    expect(side.rows).toHaveLength(4);
    expect(side.rows[2]).toMatchObject({ left: [], longest: null });
    expect(side.judged).toBe(3);
    expect(side.typicalLongest).toBeCloseTo(90);
    expect(side.longWaitMin).toBe(60);
    expect(side.withLongWait).toBe(2);
  });

  it("does not judge a day the trackers mostly missed", () => {
    const dates = ["2026-12-04"];
    const side = archiveSide([day(dates[0]!, [8, 20])], dates, "rawai-airport", "fwd");
    expect(side.rows[0]!.left).toHaveLength(2);
    expect(side.judged).toBe(0);
    expect(side.typicalLongest).toBeNull();
  });

  it("raises the bar for a long wait on a line that runs hourly", () => {
    const dates = ["2026-12-04"];
    expect(archiveSide([day(dates[0]!, [8, 9, 10, 11, 12])], dates, "rawai-airport", "fwd").longWaitMin).toBe(90);
  });

  it("says how many days in words", () => {
    expect(daysText(28, 28)).toBe("on every one of the 28 days");
    expect(daysText(9, 27)).toBe("on 9 of 27 days");
    expect(daysText(0, 5)).toBe("on none of the 5 days");
  });
});
