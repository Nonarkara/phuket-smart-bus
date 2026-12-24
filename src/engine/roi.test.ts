import { describe, expect, it } from "vitest";
import { ROI_CONSTANTS } from "./roi";

describe("shared factors", () => {
  it("constants are sourced (visible to the buyer)", () => {
    // These are the numbers the buyer's CFO will challenge — make sure
    // they exist in the export so they can be displayed in a footnote.
    expect(ROI_CONSTANTS.avgArrivingPaxPerDay).toBeGreaterThan(2000);
    expect(ROI_CONSTANTS.operatingCostPerBusYear).toBeGreaterThan(0);
    expect(ROI_CONSTANTS.systemCapexPerBus).toBeGreaterThan(0);
    expect(ROI_CONSTANTS.co2KgPerPaxKmCar).toBeGreaterThan(ROI_CONSTANTS.co2KgPerPaxKmBus);
    expect(ROI_CONSTANTS.grabMarkupOverBus).toBeGreaterThan(0);
  });
});
