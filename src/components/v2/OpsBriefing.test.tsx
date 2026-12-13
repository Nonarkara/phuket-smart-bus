// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { getHourlyBalance } from "../../engine/v2OpsPanel";
import { OpsBriefing } from "./OpsBriefing";

vi.mock("./V2LiveMap", () => ({ V2LiveMap: () => null }));

const rows = getHourlyBalance();

function headline(hourNow: (typeof rows)[number], waiting: number) {
  const view = render(
    <OpsBriefing
      mapRef={createRef()} waiting={waiting} movingBuses={0} boarded={0} abandoned={0} earnedThb={0} lostThb={0}
      currentDemandPax={0} currentBusDemand={hourNow.busEligiblePax} currentSupplySeats={hourNow.busSeats}
      hourNow={hourNow} nextDeparture={null} hourlyBalance={rows}
    />
  );
  const text = view.container.querySelector(".v2-brief__decision h2")!.textContent;
  view.unmount();
  return text;
}

describe("OpsBriefing", () => {
  it("headlines the same buses-to-add as the wall, every hour, queue or no queue", () => {
    expect(rows.some((row) => row.busesToAdd > 0)).toBe(true);
    for (const row of rows) for (const waiting of [0, 300]) {
      if (row.busesToAdd > 0) expect(headline(row, waiting)).toMatch(new RegExp(`^Add ${row.busesToAdd} bus`));
      else expect(headline(row, waiting)).toBe("No seat shortfall this hour");
    }
  });
});
