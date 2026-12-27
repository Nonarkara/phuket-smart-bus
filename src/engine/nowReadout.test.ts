import { describe, expect, it } from "vitest";
import type { AirportService, DirectionService } from "./liveService";
import { airportVerdict, dayWait, hourAdvice, unseenDepartures } from "./nowReadout";

const dir = (over: Partial<DirectionService> = {}): DirectionService => ({
  published: [], departed: [500], arrived: [], publishedTripMin: null, recordedTripMin: null, publishedGapMin: null,
  recordedGapMin: null, stillDue: 3, lastRecordedMin: 500, nextPublishedMin: 540,
  gapNow: { sinceMin: 10, lastMin: 500, usualMin: 40, long: false }, vsUsual: null, unrecordedMin: [], ...over,
});
const service = (south: Partial<DirectionService> = {}, north: Partial<DirectionService> = {}): AirportService => ({
  date: "2026-12-22", finished: false, computedAt: "", southbound: dir(south), northbound: dir(north), busesSeen: 1,
  tripsRecorded: 1, fixes: 1, lines: [], shortRuns: [], counters: null,
});

describe("airportVerdict", () => {
  it("judges the pace only against a usual gap", () => {
    expect(airportVerdict(service(), "live").headline).toBe("Airport buses are leaving at their usual pace");
    const g = { gapNow: { sinceMin: 10, lastMin: 500, usualMin: null, long: false } };
    const bare = airportVerdict(service(g, g), "live");
    expect(bare.headline).toBe("2 airport buses have left today");
    expect(bare.rhythms[0]).toMatchObject({ figure: "10", detail: "min since a bus left", usual: null, share: null });
  });

  it("names the direction with the long gap, and says when it is both", () => {
    const long = { gapNow: { sinceMin: 90, lastMin: 420, usualMin: 40, long: true } };
    const one = airportVerdict(service({}, long), "live");
    expect(one.headline).toBe("Long wait: Rawai to Airport");
    expect(one.rhythms[1]).toMatchObject({ share: 100, usual: "a long wait, usually 40" });
    expect(one.rhythms[0]!.usual).toBe("usually every 40");
    expect(airportVerdict(service(long, long), "live").headline).toContain("both directions");
  });

  it("before the first bus and after the last one", () => {
    const before = { departed: [], gapNow: null, nextPublishedMin: 495 };
    const v = airportVerdict(service(before, before), "live");
    expect(v.headline).toBe("No airport bus has left yet today");
    expect(v.rhythms[0]!.figure).toBe("08:15");
    const after = { gapNow: null, nextPublishedMin: null, stillDue: 0 };
    expect(airportVerdict(service(after, after), "live").rhythms[0]!.figure).toBe("Done");
  });

  it("a record that is not answering gives no minutes, only the date it holds", () => {
    const v = airportVerdict(service(), "offline");
    expect(v.rhythms).toEqual([]);
    expect(v.note).toContain("2026-12-22");
    expect(airportVerdict(null, "offline").headline).toContain("not answering");
    expect(airportVerdict(null, "idle").headline).toContain("Reading");
  });
});

describe("unseenDepartures", () => {
  it("counts both directions, shows four times and the rest as a number", () => {
    const u = unseenDepartures(service({ unrecordedMin: [600, 660, 700, 720, 750] }, { unrecordedMin: [585] }), "live");
    expect(u.total).toBe(6);
    expect(u.rows[0]).toEqual({ side: "southbound", label: "From the airport", times: ["10:00", "11:00", "11:40", "12:00"], more: 1 });
  });

  it("null, not zero, when the record cannot say", () => {
    expect(unseenDepartures(service({ unrecordedMin: null }, { unrecordedMin: null }), "live").total).toBeNull();
    expect(unseenDepartures(service(), "offline").total).toBeNull();
    expect(unseenDepartures(service(), "live").total).toBe(0);
  });
});

it("hourAdvice says how many trips short, or enough seats", () => {
  expect(hourAdvice(1)).toBe("This hour is 1 trip short, by estimate");
  expect(hourAdvice(3)).toContain("is 3 trips short");
  expect(hourAdvice(0)).toContain("Enough seats");
});

describe("dayWait", () => {
  const gapNow = (sinceMin: number, long = true) => ({ sinceMin, lastMin: 683, usualMin: 33, long });

  it("counts the wait still running when it is the longest", () => {
    expect(dayWait({ departed: [525, 591, 683], gapNow: gapNow(96) })).toEqual({ fromMin: 683, toMin: 779, min: 96, running: true });
  });

  it("keeps the longest finished wait otherwise", () => {
    expect(dayWait({ departed: [525, 591, 683], gapNow: gapNow(20, false) })).toMatchObject({ min: 92, running: false });
    expect(dayWait({ departed: [525, 591, 683], gapNow: null })).toMatchObject({ min: 92, running: false });
  });

  it("says nothing after one departure until the wait is a long one", () => {
    expect(dayWait({ departed: [683], gapNow: gapNow(20, false) })).toBeNull();
    expect(dayWait({ departed: [], gapNow: null })).toBeNull();
  });
});
