// @vitest-environment jsdom
import { flightGapIn, flightGapNote, flightGapShort } from "../../engine/nowReadout";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveOpsSummary } from "../../engine/liveOps";
import { getHourlyBalance, type HourlyBalance } from "../../engine/v2OpsPanel";
import type { BusRun } from "../../engine/dayLines";
import type { DrawnBus } from "./NowDrawing";
import { LiveTotals, NowScreen, type NowLive, type NowReplay } from "./NowScreen";

const rows = getHourlyBalance();
const silent: NowLive = {
  feed: "offline",
  summary: { rows: [], busesReporting: 0, busesOnLine: 0, busesMoving: 0, trips: 0, km: 0, riders: 0, ridersCounted: 0, fareThb: 0 } as unknown as LiveOpsSummary,
  service: null, record: "offline", trips: null, tripBasis: "no record", km: null, kmBasis: "no record",
};

const replay = {
  opening: { missed: "฿10", wanted: "10", boarded: "5", notServed: "4", waiting: "1", delivered: "3", fares: "฿300", trips: "2", km: "100", co2: "9" },
  refs: Object.fromEntries(["missed", "wanted", "boarded", "notServed", "waiting", "delivered", "fares", "trips", "km", "co2"].map((k) => [k, createRef<HTMLElement>()])),
  busesOut: 3,
} as unknown as NowReplay;

/** A page as the live screen or the replay gets it; `size` picks the wide or the tall drawing. */
function show({ hour = rows[12], live = null, size = [1440, 900], buses = [], runs = null, onBus = () => {}, more = {} }: {
  hour?: HourlyBalance; live?: NowLive | null; size?: [number, number]; buses?: DrawnBus[]; runs?: BusRun[] | null; onBus?: (id: string) => void; more?: Partial<ComponentProps<typeof NowScreen>>;
} = {}) {
  return render(
    <NowScreen width={size[0]} height={size[1]} dateLabel="Tue" clock="12:00" minute={720} onSource={() => {}} runs={runs} buses={buses}
      focusedId={null} onBus={onBus} onBackground={() => {}} busCard={null} streetMap={null} hour={hour}
      live={live} replay={live ? null : replay} replayControls={null} {...more}>{null}</NowScreen>
  );
}

const bus = (over: Partial<DrawnBus> = {}): DrawnBus => ({ id: "live-10-1196", plate: "10-1196", lat: 7.9, lng: 98.3, heading: 0, moving: true, airportLine: true, ...over });

afterEach(cleanup);

describe("NowScreen", () => {
  it("advises the same buses-to-add as the hour table, every hour, live and replayed", () => {
    expect(rows.some((row) => row.busesToAdd > 0)).toBe(true);
    for (const row of rows) {
      const { container, unmount } = show({ hour: row, live: silent });
      const text = container.querySelector(".nb-hour a")!.textContent!;
      const gap = flightGapIn(row.hour);
      if (gap && row.busesToAdd === 0) expect(text).toBe(`No flight data for ${gap} this hour, so no estimate`);
      else if (row.busesToAdd > 0) expect(text).toMatch(new RegExp(`^This hour needs ${row.busesToAdd} more trip`));
      else expect(text).toBe("Enough seats this hour, by estimate");
      unmount();
      const day = show({ hour: row });
      expect(day.container.querySelector(".nb-end.is-right .nb-figure")!.textContent).toBe(row.busesToAdd > 0 ? String(row.busesToAdd) : gap ? "No data" : "Enough");
      day.unmount();
    }
  });

  it.each([[1440, 900], [390, 844]] as [number, number][])("says unknown, never zero, when the trackers and the record are both silent (%i px)", (w, h) => {
    const { container } = show({ live: silent, size: [w, h] });
    expect(screen.getAllByText("Unknown")).toHaveLength(2);
    expect(screen.getByText("Bus trackers are not answering")).toBeTruthy();
    expect(screen.getByText("Riders: unknown")).toBeTruthy();
    container.querySelectorAll(".nb-hour, svg, .nb-clock").forEach((e) => e.remove()); // the estimate, the hour marks, the time
    expect(container.textContent).not.toMatch(/\b0\b|counter|moving|standing/i);
  });

  it("never shows modelled riders or fares as measured ones", () => {
    const modelled = { ...silent, feed: "live", summary: { ...silent.summary, riders: 40, fareThb: 4000 } } as NowLive;
    show({ live: modelled });
    expect(screen.getByText("Riders: no counter")).toBeTruthy();
    cleanup();
    const { container } = render(<LiveTotals live={modelled} />);
    expect(container.textContent).not.toMatch(/40|4,000/);
  });

  it("says that every figure of the hour and of the money is an estimate", () => {
    const { container } = show();
    for (const end of container.querySelectorAll(".nb-end")) expect(end.textContent).toContain("by estimate");
    cleanup();
    expect(show({ live: silent }).container.querySelector(".nb-hour")!.textContent).toContain("by estimate");
  });

  it("counts only the buses on the drawing, and names the rest", () => {
    const town = bus({ id: "live-10-1230", plate: "10-1230", lat: 7.88, lng: 98.6, moving: false });
    const picked: string[] = [];
    const { container } = show({ live: { ...silent, feed: "live", summary: { ...silent.summary, busesReporting: 2 } }, buses: [bus(), town], onBus: (id) => picked.push(id) });
    expect(container.querySelector(".nb-key")!.textContent).toBe("1 moving0 standing1 more elsewhere");
    fireEvent.keyDown(screen.getByRole("button", { name: "Bus 10-1196, moving" }), { key: "Enter" });
    expect(picked).toEqual(["live-10-1196"]);
  });

  it("says when the lines are late or missing, and never writes over them", () => {
    const heard = { ...silent, record: "live" } as NowLive;
    const run: BusRun = { key: "a", plate: "10-1196", dir: "fwd", seen: [[[600, 0], [640, 20000]]], silent: [] };
    const note = (c: HTMLElement) => c.querySelector(".nb-note")?.textContent;
    expect(note(show({ live: silent, runs: [run], more: { runsFailed: true, runsUpTo: 680 } }).container)).toBeUndefined();
    expect(screen.getByText("Lines read up to 11:20. What ran since then is not known.")).toBeTruthy();
    cleanup();
    expect(note(show({ live: heard, runs: [] }).container)).toBe("No airport bus has run yet today");
    cleanup();
    expect(note(show({ live: silent }).container)).toContain("Today’s bus record is not answering");
  });

  it("closes the bus card with Escape and gives the keyboard back to the bus", () => {
    let closed = 0;
    const page = (focusedId: string | null) => (
      <NowScreen width={1440} height={900} dateLabel="" clock="" minute={720} onSource={() => {}} runs={null} buses={[bus()]} focusedId={focusedId}
        onBus={() => {}} onBackground={() => { closed += 1; }} busCard={focusedId && <p>card</p>} streetMap={null} hour={rows[12]} live={null} replay={replay} replayControls={null}>{null}</NowScreen>
    );
    const { container, rerender } = render(page(null));
    const marker = screen.getByRole("button", { name: "Bus 10-1196, moving" });
    marker.focus();
    rerender(page("live-10-1196"));
    const card = container.querySelector(".nb-card")!;
    expect(document.activeElement).toBe(card);
    fireEvent.keyDown(card, { key: "Escape" });
    expect(closed).toBe(1);
    rerender(page(null));
    expect(document.activeElement).toBe(marker);
  });

  it("says the missed figure is names its basis and the blank hours, and names the hours the flight list lacks", () => {
    const { container } = show({});
    expect(container.textContent).toContain(flightGapShort());
    expect(flightGapNote()).toBe("Typical day: one captured flight list, scaled to AOT's 2025 average of 47,874 passengers a day. No flight data: no arrivals 14:00 to 18:00 and no departures 10:00 to 14:00 and 18:00 to 19:00. The hour figures beside those blank hours are probably too high. A late-December day is probably busier.");
  });
});
