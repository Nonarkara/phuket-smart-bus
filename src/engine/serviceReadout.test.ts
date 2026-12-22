import { describe, expect, it } from "vitest";
import { absenceSummary, counterText, gapText, unrecordedText, vsUsualText } from "./serviceReadout";
import type { AirportService, DirectionService } from "./liveService";

const dir = (over: Partial<DirectionService>): DirectionService => ({
  published: [], departed: [], arrived: [], publishedTripMin: null, recordedTripMin: null, publishedGapMin: null,
  recordedGapMin: null, stillDue: 0, lastRecordedMin: null, nextPublishedMin: null,
  gapNow: null, vsUsual: null, unrecordedMin: null, ...over,
});

describe("service readout wording", () => {
  it("states the gap open now, the usual, and when it is long", () => {
    expect(gapText(dir({ gapNow: { sinceMin: 52, lastMin: 600, usualMin: 45, long: false } }))).toBe("52 min since last · usual 45");
    expect(gapText(dir({ gapNow: { sinceMin: 80, lastMin: 600, usualMin: null, long: true } }))).toBe("80 min since last · long");
    expect(gapText(dir({}))).toBeNull();
  });

  it("compares today with the usual day only when a baseline exists", () => {
    expect(vsUsualText(dir({ vsUsual: { recorded: 9, usual: 11, days: 5, uptoHour: 12 } }))).toBe("9 so far, usual 11");
    expect(vsUsualText(dir({}))).toBeNull();
  });

  it("says no departure recorded, never did not run", () => {
    const t = unrecordedText(dir({ unrecordedMin: [540, 630] }))!;
    expect(t).toBe("2 published departures have no departure recorded: 09:00, 10:30");
    expect(t).not.toMatch(/did not run|cancel|missed/i);
    expect(unrecordedText(dir({ unrecordedMin: [] }))).toBeNull();
    expect(unrecordedText(dir({ unrecordedMin: null }))).toBeNull();
    expect(unrecordedText(dir({ unrecordedMin: [540, 570, 600, 630, 660, 690] }))).toMatch(/and 2 more$/);
  });

  it("riders are no counter, never zero", () => {
    expect(counterText({ reporting: 0, tracked: 24 })).toMatch(/No counter, so riders stay unknown/);
    expect(counterText({ reporting: 3, tracked: 24 })).toBe("Passenger counters: 3 of 24 buses have read above zero today.");
    expect(counterText(null)).toMatch(/unknown/);
  });

  it("summarises absences in one line, and says nothing when there are none", () => {
    const svc = (over: Partial<AirportService>) => ({ southbound: dir({ unrecordedMin: [540, 600] }), northbound: dir({ unrecordedMin: [570] }), shortRuns: [], ...over }) as AirportService;
    expect(absenceSummary(svc({}))).toBe("No departure recorded for 3 published departures");
    expect(absenceSummary(svc({ shortRuns: [{ plate: "A", departMin: 600, maxKm: 45 }] }))).toBe("No departure recorded for 3 published departures · 1 run stopped short of Rawai");
    expect(absenceSummary(svc({ southbound: dir({ unrecordedMin: [] }), northbound: dir({}) }))).toBeNull();
  });
});
