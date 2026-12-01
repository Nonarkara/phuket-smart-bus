// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import type { HourlyBalance, QueueTimelinePoint } from "../../engine/v2OpsPanel";
import { HourlyBalanceChart } from "./HourlyBalanceChart";
import { InsightsSummaryPanel } from "./InsightsSummaryPanel";

const row: HourlyBalance = {
  hour: 13, arrivalPax: 800,
  busEligiblePax: 60, busSeats: 25, capturedPax: 25, abandonedPax: 35,
  outEligiblePax: 10, outSeats: 50, outCapturedPax: 10, outLostPax: 0,
  gapPax: -5, inGapPax: 35, outGapPax: -40, busesToAdd: 2, emptySeatsPax: 40,
  missedThb: 3500, earnedThb: 3500, status: "shortfall",
};
const point: QueueTimelinePoint = { min: 1440, waiting: 0, boardedCum: 25, abandonedCum: 35, demandCum: 60 };

it("does not use surplus seats toward the airport to serve demand in the other direction", () => {
  render(<>
    <InsightsSummaryPanel rows={[row]} points={[point]} currentWaiting={24} />
    <HourlyBalanceChart rows={[row]} simMinutes={780} mode="priority" />
  </>);
  const decision = screen.getByRole("region", { name: "Priority operational decision" });
  expect(within(decision).getByText("2 extra 25-seat departures")).toBeInTheDocument();
  expect(within(decision).getByText(/35 seats toward the island and 0 toward the airport/)).toBeInTheDocument();
  expect(screen.getByText("35 riders short")).toBeInTheDocument();
  expect(screen.getByText(/Seats: 75 · 50% matched by direction/)).toBeInTheDocument();
});
