// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveOpsSummary } from "../../engine/liveOps";
import { getHourlyBalance, type HourlyBalance } from "../../engine/v2OpsPanel";
import { LiveTotals, NowScreen, type NowLive } from "./NowScreen";

const rows = getHourlyBalance();
const silent: NowLive = {
  feed: "offline",
  summary: { rows: [], busesReporting: 0, busesOnLine: 0, busesMoving: 0, trips: 0, km: 0, riders: 0, ridersCounted: 0, fareThb: 0 } as unknown as LiveOpsSummary,
  service: null, record: "offline", trips: null, tripBasis: "no record", km: null, kmBasis: "no record",
};

function show(hour: HourlyBalance | undefined, live: NowLive | null = null) {
  return render(
    <NowScreen stacked={false} dateLabel="Tue" clock="12:00" onSource={() => {}} map={null} hour={hour}
      nextDepartureMin={null} live={live} replay={null} replayControls={null}>{null}</NowScreen>
  );
}

afterEach(cleanup);

describe("NowScreen", () => {
  it("advises the same buses-to-add as the hour table, every hour", () => {
    expect(rows.some((row) => row.busesToAdd > 0)).toBe(true);
    for (const row of rows) {
      const { container, unmount } = show(row);
      const text = container.querySelector(".now-tile--hour h2")!.textContent;
      if (row.busesToAdd > 0) expect(text).toMatch(new RegExp(`^Add ${row.busesToAdd} bus`));
      else expect(text).toBe("Enough seats this hour, by estimate");
      unmount();
    }
  });

  it("says unknown, never zero, when the trackers and the record are both silent", () => {
    const { container } = show(rows[12], silent);
    expect(screen.getByText("Departed: unknown")).toBeTruthy();
    expect(screen.getByText("No signal")).toBeTruthy();
    expect(screen.getByText("Riders: unknown")).toBeTruthy();
    const measured = [...container.querySelectorAll(".now-tile:not(.is-modelled)")].map((t) => t.textContent).join(" ");
    expect(measured).not.toMatch(/\b0\b/);
  });

  it("never shows modelled riders or fares as measured ones", () => {
    const modelled = { ...silent, feed: "live", summary: { ...silent.summary, riders: 40, fareThb: 4000 } } as NowLive;
    show(rows[12], modelled);
    expect(screen.getByText("Riders: unknown")).toBeTruthy();
    cleanup();
    const { container } = render(<LiveTotals live={modelled} />);
    expect(container.textContent).not.toMatch(/40|4,000/);
  });

  it("does not blame the counters when the trackers are silent", () => {
    const { container } = show(rows[12], silent);
    expect(container.textContent).not.toMatch(/counter/i);
  });

  it("stripes the modelled tiles only", () => {
    const { container } = show(rows[12], silent);
    const striped = [...container.querySelectorAll(".now-tiles > .is-modelled")];
    expect(striped).toHaveLength(1);
    expect(striped[0]!.className).toContain("now-tile--hour");
  });
});
