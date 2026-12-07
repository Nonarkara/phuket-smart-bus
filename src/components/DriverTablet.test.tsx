// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import * as fleetSimulator from "../engine/fleetSimulator";
import { DriverTablet } from "./DriverTablet";

describe("DriverTablet", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens an active simulated bus instead of a missing-bus dead end when plate is empty", () => {
    const { container } = render(<DriverTablet plate="" />);
    expect(container.querySelector(".driver-tablet--missing")).toBeNull();
    expect(container.querySelector(".driver-tablet__brand-plate")?.textContent?.trim()).toBeTruthy();
  });

  it("renders TRIP LOG · LAST STOPS REACHED during terminal layover when all stops are passed", () => {
    const realVehicles = fleetSimulator.getVehiclesNow().filter(
      (v) => !v.vehicleId.startsWith("ferry-") && !v.vehicleId.startsWith("orange-") && v.polylineMeters != null
    );
    const sample = fleetSimulator.getVehicleDetail(realVehicles[0]!.licensePlate);
    expect(sample).not.toBeNull();

    vi.spyOn(fleetSimulator, "getVehicleDetail").mockReturnValue({
      ...sample!,
      nextStopIdx: -1,
      etaToNextStopMin: null,
      stops: sample!.stops.map((s) => ({ ...s, passed: true, etaMinutes: null })),
    });

    render(<DriverTablet plate={sample!.vehicle.licensePlate} />);

    expect(screen.getByText("TRIP COMPLETE")).toBeInTheDocument();
    expect(screen.getByText("TRIP LOG · LAST STOPS REACHED")).toBeInTheDocument();
    expect(screen.queryByText("UPCOMING STOPS")).toBeNull();
  });
});
