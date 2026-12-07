// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { Study } from "./Study";

describe("Study", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports riders as unknown when APC counters read 0 and never leaks literal &gt; entities", async () => {
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const mockResponse = {
      ok: true,
      from: today,
      through: today,
      days: [
        {
          date: today,
          missing: false,
          future: false,
          updatedAt: Date.now(),
          coverage: {
            samples: 120,
            firstSampleAt: `${today}T06:00:00+07:00`,
            lastSampleAt: `${today}T12:00:00+07:00`,
            longestGapMin: 2,
            serviceMinutesSampled: 360,
            serviceMinutesSoFar: 360,
            coveragePct: 100,
          },
          totalTrackedVehicles: 10,
          kmBasis: "gps-trace",
          totalKmTracked: 420,
          totalGpsTraceKm: 420,
          countersReporting: 0,
          unmeteredVehicles: 10,
          totalPaxServed: null,
          totalRevenueThb: null,
          totalOperatingCostThb: 4000,
          netMarginThb: null,
          profitMarginPct: null,
          totalCo2SavedKg: null,
          revenuePerKm: null,
          busesMoved: 8,
          totalRuns: 14,
          totalHoursMoving: 32,
          busesReachedAirport: 8,
          busesNoFix: 0,
          vehicles: [],
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => mockResponse,
      }),
    );

    const { container } = render(<Study />);

    await waitFor(() => {
      expect(screen.getByText(/bus-days with a counter reading >0/i)).toBeInTheDocument();
    });

    expect(screen.getByText("unknown — no counter reported")).toBeInTheDocument();
    expect(container.textContent).not.toContain("&gt;");
  });
});
