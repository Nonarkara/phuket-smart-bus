// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PassengerApp } from "./PassengerApp";
import * as environment from "../../engine/environmentSimulator";

vi.mock("../../engine/fleetSimulator", () => ({
  getAirportDepartures: () => [780],
  getPublishedAirportDepartures: () => [780],
  getSupplyVersion: () => 0,
  getMeasuredAirportSupply: () => null,
  getPublishedTravelMinutesFromAirport: () => 70,
  // headlineMetrics reads getVehiclesNow + getSimulatedMinutes; the test
  // doesn't exercise the operator pane, so empty values are fine.
  getVehiclesNow: () => [],
  getSimulatedMinutes: () => 750,
  // simulation.computeSimState pulls these; empty array keeps the engine
  // a no-op for the chrome-only assertions this file makes.
  getAirportboundTrips: () => [],
  SERVICE_START: 330,
  SERVICE_END: 1440,
  DAY_TARGET_END: 1440,
  DAY_SPEED: 1110,
}));

vi.mock("../../engine/time", () => ({
  getBangkokNowFractionalMinutes: () => 750,
  // The headline-metrics engine pulls in fleetSimulator → which loads
  // parseScheduleEntries from this module. The PassengerApp test only
  // checks the chrome (countdown, decision panel, ticket copy), not the
  // engine's internal math, so the timetable parser can be a no-op stub.
  parseScheduleEntries: () => [],
  buildTimetableSummary: () => ({}),
  getBangkokNowMinutes: () => 750,
  formatClockLabel: (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`,
  parseClockMinutes: () => 0
}));

vi.mock("../../engine/liveOps", () => ({
  getLiveBusesRaw: () => [],
  getLiveFeedState: () => ({ status: "connecting", lastOkMs: null }),
  getLiveLedgerSnapshot: () => ({ vehicles: {} }),
  startLiveFeed: () => () => {},
  subscribeLiveFeed: () => () => {},
}));
vi.mock("./RiderMap", () => ({ RiderMap: () => null }));
vi.mock("../v2/V2LiveMap", () => ({ V2LiveMap: () => null }));
globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;

vi.mock("../../engine/adsbFlights", () => ({
  ADSB_POLL_MS: 45_000,
  fetchAdsbAroundHkt: () => new Promise(() => {}),
  buildScheduleFlightBeads: () => []
}));

describe("PassengerApp", () => {
  it.each([
    [0, "Modelled waves 0 m"],
    [undefined, "Modelled waves —"],
    [2.7, "Modelled waves 2.7 m"],
  ] as const)("shows the source of a %s m estimate in the desktop portal", async (height, label) => {
    const snapshot = environment.getEnvironmentSnapshot();
    const source = vi.spyOn(environment, "getEnvironmentSnapshot")
      .mockReturnValue({ ...snapshot, waveHeightM: height });
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(min-width: 960px)",
      addEventListener() {},
      removeEventListener() {},
    }));
    try {
      render(<PassengerApp />);
      expect(await screen.findByText(label)).toBeInTheDocument();
      expect(screen.queryByText(/boats (cleared|barred)/i)).toBeNull();
    } finally {
      source.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("shows the timetable-based passenger decision before the ticket choices", () => {
    render(<PassengerApp />);

    expect(screen.getByRole("heading", { name: "Next buses" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Toward Rawai" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Should you wait for the bus?" })).toBeInTheDocument();
    expect(screen.getByText("Smart Bus")).toBeInTheDocument();
    expect(screen.getByText("Grab / Taxi")).toBeInTheDocument();
    // the fleet-size what-if is the console's, not a toggle over made-up figures on the phone
    expect(screen.getByRole("link", { name: /See what more buses would carry/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Buses \(1[24] buses\)/ })).toBeNull();
    expect(screen.getByText("Connecting to live trackers…")).toBeInTheDocument();
    expect(screen.getByText("Next scheduled bus leaves in")).toBeInTheDocument();
    expect(screen.getByText("30:00")).toBeInTheDocument();
    expect(screen.getByText(/70 min to Patong/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try single ride/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try 3-day pass/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Will the terminal get busy?" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /official AOT live flight status/i })).toHaveAttribute(
      "href",
      "https://phuket.airportthai.co.th/flight"
    );
    expect(document.documentElement).toHaveClass("passenger-site-mode");
  });

  it("turns a destination request into a single-ride boarding token", async () => {
    const user = userEvent.setup();
    render(<PassengerApp />);

    await user.click(screen.getByRole("button", { name: /Try single ride/i }));
    await user.click(screen.getByRole("button", { name: "Patong Beach" }));
    await user.click(screen.getByRole("button", { name: /Preview ticket/i }));

    expect(screen.getByRole("heading", { name: /not valid for boarding/i })).toBeInTheDocument();
    expect(screen.getByText("Patong Beach")).toBeInTheDocument();
    expect(screen.getByText(/no request sent/i)).toBeInTheDocument();
  });

  it("keeps the 3-day checkout explicitly in test mode", async () => {
    const user = userEvent.setup();
    render(<PassengerApp />);

    await user.click(screen.getByRole("button", { name: /Try 3-day pass/i }));
    expect(screen.getByRole("group", { name: "Example test card" })).toBeInTheDocument();
    expect(screen.getByText("test mode")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Generate demo pass/i }));

    expect(screen.getByText("72 hours from first scan")).toBeInTheDocument();
  });
});
