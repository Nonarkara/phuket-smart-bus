// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi } from "vitest";
import { addDays, WINDOW_DAYS } from "../../engine/archive";
import { serviceDate } from "../../engine/busDay";
import { Study } from "./Study";

const yesterday = addDays(serviceDate(Date.now()), -1);

const ledger = (date: string, countersReporting = 0, totalPaxServed: number | null = null) => ({
  date, missing: false, future: false,
  coverage: { lastSampleAt: new Date().toISOString(), coveragePct: 100 },
  totalTrackedVehicles: 10, totalKmTracked: 420, countersReporting, totalPaxServed,
  busesMoved: 8, totalRuns: 14, totalHoursMoving: 32, vehicles: [],
});
const missing = (date: string) => ({ ...ledger(date), missing: true, coverage: null, totalKmTracked: null, busesMoved: null, totalRuns: null });

const trips = (date: string) => ({
  date,
  lines: [{ routeId: "rawai-airport", trips: [8, 8.5, 9, 9.5, 12].map((h) => {
    const departMs = Date.parse(`${date}T00:00:00+07:00`) + h * 3_600_000;
    return { plate: "10-1207", dir: "fwd", departMs, arriveMs: departMs + 7_200_000, minutes: 120 };
  }) }],
});

function answer(days: unknown[], period: unknown[] | null = [], pending: string[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const failed = String(url).includes("/period") && period === null;
    return {
      ok: !failed,
      status: failed ? 503 : 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => (String(url).includes("/period") ? { ok: true, days: period, pending } : { ok: true, days }),
    };
  }));
}

describe("Study", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("leaves out a day whose service is still running after midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-27T01:53:00+07:00"));
    answer([], [trips("2026-12-25")]);
    render(<Study />);
    expect(await screen.findByText(/to Fri 25 Dec/)).toBeInTheDocument();
    expect(screen.queryByText("Sat 26 Dec")).toBeNull();
  });

  it("says riders are not counted when every counter read zero", async () => {
    answer([ledger(yesterday)]);
    render(<Study />);
    expect(await screen.findByText("Not counted.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Day by day" })).getByText("not counted")).toBeInTheDocument();
  });

  it("never calls a day empty while the server is still working it out", async () => {
    answer([ledger(yesterday)], [], [yesterday]);
    render(<Study />);
    expect((await screen.findAllByText("still being worked out")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("being worked out").length).toBeGreaterThan(0);
  });

  it("reports the count when a counter worked", async () => {
    answer([ledger(yesterday, 2, 31)]);
    render(<Study />);
    expect(await screen.findByText("31 riders")).toBeInTheDocument();
  });

  it("never turns a missing day into zeros", async () => {
    answer([missing(yesterday)]);
    render(<Study />);
    expect(await screen.findByText(/nothing to add up/)).toBeInTheDocument();
    expect(screen.getByText("no record")).toBeInTheDocument();
    expect(screen.queryByText("0 km")).toBeNull();
  });

  it("draws a row for every day, and opens a day in Trips", async () => {
    answer([], [trips(yesterday), trips(addDays(yesterday, -1)), trips(addDays(yesterday, -2))]);
    render(<Study />);
    const links = await screen.findAllByRole("link", { name: /^Open / });
    expect(new Set(links.map((a) => a.getAttribute("href"))).size).toBe(WINDOW_DAYS);
    expect(links.at(-1)!.getAttribute("href")).toContain(`date=${yesterday}&line=rawai-airport`);
    expect(screen.getByText("150")).toBeInTheDocument();
    expect(screen.getByText("longer than an hour on every one of the 3 days")).toBeInTheDocument();
  });

  it("offers another try when the record of trips does not answer", async () => {
    answer([ledger(yesterday)], null);
    render(<Study />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  });
});
