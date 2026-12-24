// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { HourlyBalanceChart } from "./HourlyBalanceChart";
import type { HourlyBalance } from "../../engine/v2OpsPanel";

const makeRow = (over: Partial<HourlyBalance> & { hour: number }): HourlyBalance => ({
  arrivalPax: 400,
  busEligiblePax: 30,
  busSeats: 25,
  capturedPax: 25,
  abandonedPax: 5,
  outEligiblePax: 10,
  outSeats: 25,
  outCapturedPax: 10,
  outLostPax: 0,
  gapPax: -10,
  inGapPax: 5,
  outGapPax: -15,
  busesToAdd: 1,
  emptySeatsPax: 15,
  missedThb: 500,
  earnedThb: 3500,
  status: "tight",
  ...over,
});

describe("HourlyBalanceChart", () => {
  it("renders direction-aware ADD BUS and LIGHT verdict chips without hiding light hours", () => {
    const rows: HourlyBalance[] = [
      // Inbound short by 35 while northbound has 25 empty seats: must flag ADD BUS
      makeRow({
        hour: 8,
        busEligiblePax: 60,
        busSeats: 25,
        capturedPax: 25,
        abandonedPax: 35,
        outEligiblePax: 0,
        outSeats: 25,
        outCapturedPax: 0,
        outLostPax: 0,
        gapPax: 10,
        inGapPax: 35,
        outGapPax: -25,
        busesToAdd: 2,
        emptySeatsPax: 25,
        missedThb: 3500,
        earnedThb: 2500,
        status: "shortfall",
      }),
      // Both directions underdemanded: must flag LIGHT
      makeRow({
        hour: 9,
        busEligiblePax: 5,
        busSeats: 25,
        capturedPax: 5,
        abandonedPax: 0,
        outEligiblePax: 5,
        outSeats: 25,
        outCapturedPax: 5,
        outLostPax: 0,
        gapPax: -40,
        inGapPax: -20,
        outGapPax: -20,
        busesToAdd: 0,
        emptySeatsPax: 40,
        missedThb: 0,
        earnedThb: 1000,
        status: "surplus",
      }),
    ];

    const { container } = render(<HourlyBalanceChart rows={rows} simMinutes={10 * 60 + 15} mode="all" />);

    expect(container.querySelector(".v2-hourly__status--shortfall")?.textContent).toContain("ADD BUS");
    expect(container.querySelector(".v2-hourly__status--surplus")?.textContent).toContain("LIGHT");
    expect(container.textContent).toContain("2 hrs light (65 empty seats)");
    expect(container.textContent).toContain("฿3,500");
  });

  it("reads an hour with no flights in the list as no flight data, not as a light hour", () => {
    const rows = [makeRow({ hour: 15, busesToAdd: 0, emptySeatsPax: 50, status: "surplus" })];
    const { container } = render(<HourlyBalanceChart rows={rows} simMinutes={15 * 60} mode="all" />);
    expect(container.querySelector(".v2-hourly__status")?.textContent).toBe("NO FLIGHT DATA");
    expect(container.textContent).toContain("0 hrs light (0 empty seats)");
    expect(container.textContent).toContain("Typical day: one captured flight list");
  });

  it("renders priority mode with the top bottleneck total", () => {
    const rows: HourlyBalance[] = [
      makeRow({ hour: 14, missedThb: 4200, busesToAdd: 2, status: "shortfall", inGapPax: 42, outGapPax: 0 }),
    ];

    const { container } = render(<HourlyBalanceChart rows={rows} simMinutes={14 * 60} mode="priority" />);

    expect(screen.getByText(/Five Hours To Fix First/i)).toBeInTheDocument();
    expect(container.querySelector(".v2-priority-summary-badge strong")?.textContent).toBe("฿4,200");
  });
});
