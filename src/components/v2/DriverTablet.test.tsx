// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import * as fleetSimulator from "../../engine/fleetSimulator";
import { DriverTablet, stopsAhead } from "./DriverTablet";

const bus = () => {
  const plates = fleetSimulator.getVehiclesNow().filter((v) => v.vehicleId.includes("rawai") || v.routeId === "rawai-airport").map((v) => v.licensePlate);
  return plates.map((p) => fleetSimulator.getVehicleDetail(p)).find((d) => d && d.nextStopIdx >= 0)!;
};

describe("DriverTablet", () => {
  beforeEach(() => fleetSimulator.setClockOverride(() => 12 * 60));
  afterEach(() => { vi.restoreAllMocks(); fleetSimulator.setClockOverride(null); });

  it("opens on a simulated bus with road ahead when no plate is asked for, and says it is simulated", () => {
    render(<DriverTablet plate="" />);
    expect(screen.getByText("Next stop")).toBeInTheDocument();
    expect(screen.getByText("Simulated bus, not a real one")).toBeInTheDocument();
  });

  it("shows no lateness and no passenger count, because nothing measures them", () => {
    const { container } = render(<DriverTablet plate={bus().vehicle.licensePlate} />);
    expect(container.textContent).not.toMatch(/\b(early|late|passengers?|full)\b/i);
  });

  it("says the trip is over at the terminal", () => {
    const d = bus();
    vi.spyOn(fleetSimulator, "getVehicleDetail").mockReturnValue({ ...d, nextStopIdx: -1, etaToNextStopMin: null, stops: d.stops.map((s) => ({ ...s, passed: true, etaMinutes: null })) });
    render(<DriverTablet plate={d.vehicle.licensePlate} />);
    expect(screen.getByText("End of the trip")).toBeInTheDocument();
    expect(screen.queryByText("Next stop")).toBeNull();
  });

  it("does not place a real plate: it offers simulated buses and the real ones", () => {
    render(<DriverTablet plate="10-1204" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Bus 10-1204 is not running in the simulation");
    expect(screen.getByRole("link", { name: "See the real buses" })).toHaveAttribute("href", "/fleet");
  });

  it("keeps the next and the last stop, and never lets two names touch", () => {
    const d = bus();
    const half = () => 60;
    const ahead = stopsAhead(d.stops, 1000, half);
    const left = d.stops.filter((s) => !s.passed);
    expect(ahead[0]!.stop).toBe(left[0]);
    expect(ahead.at(-1)!.stop).toBe(left.at(-1));
    for (let i = 2; i < ahead.length; i++) expect(ahead[i]!.at - ahead[i - 1]!.at).toBeGreaterThanOrEqual(134);
  });
});
