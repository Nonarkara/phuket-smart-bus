// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { LiveServiceBlock } from "./LiveServiceBlock";
import type { AirportService } from "../../engine/liveService";

const direction = (over: Partial<AirportService["southbound"]> = {}) => ({
  published: [495, 600, 700],
  departed: [573, 602],
  arrived: [704, 727],
  publishedTripMin: 130,
  recordedTripMin: 128,
  publishedGapMin: 102.5,
  recordedGapMin: 29,
  stillDue: 1,
  lastRecordedMin: 602,
  nextPublishedMin: 700,
  gapNow: null,
  vsUsual: null,
  unrecordedMin: null,
  ...over,
});

const service: AirportService = {
  date: "2026-10-28",
  finished: false,
  computedAt: "2026-10-28T12:00:00.000Z",
  southbound: direction(),
  northbound: direction({ departed: [406, 467], arrived: [534, 592], recordedTripMin: 125, lastRecordedMin: 467 }),
  busesSeen: 43,
  tripsRecorded: 50,
  fixes: 26_022,
  lines: [],
  shortRuns: [],
  counters: { reporting: 0, tracked: 24 },
};

describe("LiveServiceBlock", () => {
  it("puts the plan and the record side by side, without adding them up", () => {
    const { container } = render(<LiveServiceBlock service={service} status="live" error={null} />);
    expect(screen.getByText("To Rawai")).toBeInTheDocument();
    expect(screen.getByText("To the airport")).toBeInTheDocument();

    const ran = [...container.querySelectorAll(".v2-service__ran")].map((el) => el.textContent?.trim());
    expect(ran).toEqual(["2 left", "2 left"]);

    const trips = [...container.querySelectorAll(".v2-service__trip")].map((el) => el.textContent?.trim());
    expect(trips[0]).toBe("2 h 8 min a trip, timetable 2 h 10 min");
    expect(trips[1]).toBe("2 h 5 min a trip, timetable 2 h 10 min");

    // The header carries the day's totals, not a difference between them:
    // "21 of 40" would read as a verdict on what ran.
    expect(container.querySelector(".v2-service__head-meta")?.textContent).toBe(
      "4 buses left, 4 have arrived, 2 still due. The timetable has 6 a day.",
    );
  });

  it("states the rule that makes the count what it is", () => {
    render(<LiveServiceBlock service={service} status="live" error={null} />);
    // Without this the reader would take the count for the whole service, and
    // the record undercounts by design. The two counts differ all day, and the
    // block says why.
    expect(screen.getByText(/both undercount the service/i)).toBeInTheDocument();
    expect(screen.getByText(/only when it arrives/i)).toBeInTheDocument();
    // The count is of what the record holds. It is not a verdict on what ran.
    expect(screen.getByText(/not a verdict on what ran/i)).toBeInTheDocument();
  });

  it("shows the last known figures with their tracker source and service date", () => {
    render(<LiveServiceBlock service={service} status="offline" error="503" />);
    expect(screen.getByText("The last record we have")).toBeInTheDocument();
    expect(screen.getByText(/2026-10-28: 4 buses left/)).toBeInTheDocument();
    expect(screen.queryByText(/still due/)).toBeNull();
  });

  it("says so when the record has not answered, instead of showing zeroes", () => {
    const { container } = render(<LiveServiceBlock service={null} status="offline" error="403" />);
    expect(screen.getByText(/did not answer/i)).toBeInTheDocument();
    expect(container.querySelector(".v2-service__ran")).toBeNull();
  });

  it("shows the gap open now, today against usual, and absences as 'no departure recorded'", () => {
    const withMonitor: AirportService = {
      ...service,
      southbound: direction({
        gapNow: { sinceMin: 80, lastMin: 602, usualMin: 45, long: true },
        vsUsual: { recorded: 2, usual: 4, days: 6, uptoHour: 11 },
        unrecordedMin: [495],
      }),
      shortRuns: [{ plate: "10-1204", departMin: 573, maxKm: 45 }],
    };
    const { container } = render(<LiveServiceBlock service={withMonitor} status="live" error={null} />);
    expect(container.querySelector(".v2-service__gap")?.textContent).toBe("80 min since the last bus, usually 45: longusually 4 by now");
    expect(container.querySelector(".v2-service__gap .is-long")).not.toBeNull();
    expect(container.querySelector(".v2-service__unrecorded")?.textContent).toBe("1 printed departure not seen, 1 run stopped short of Rawai");
    expect(screen.getByText(/1 printed departure was not seen: 08:15/)).toBeInTheDocument();
    expect(screen.queryByText(/did not run/i)).toBeNull();
  });

  it("says no counter, not zero riders, and hides live-only readings on a last record", () => {
    const { container } = render(<LiveServiceBlock service={{ ...service, southbound: direction({ gapNow: { sinceMin: 80, lastMin: 602, usualMin: null, long: true } }) }} status="offline" error="503" />);
    expect(container.querySelector(".v2-service__gap")).toBeNull();
    expect(screen.getByText(/No counter, so riders stay unknown/)).toBeInTheDocument();
  });
});
