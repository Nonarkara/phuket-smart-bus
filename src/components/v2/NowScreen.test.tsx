// @vitest-environment jsdom
import { flightGapIn, flightGapNote, flightGapShort } from "../../engine/nowReadout";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveOpsSummary } from "../../engine/liveOps";
import { getHourlyBalance, type HourlyBalance } from "../../engine/v2OpsPanel";
import type { AirportService } from "../../engine/liveService";
import { bangkokServiceDate } from "../../engine/time";
import type { DrawnBus } from "./NowDrawing";
import { LiveTotals, NowScreen, type NowLive, type NowReplay } from "./NowScreen";

const rows = getHourlyBalance();
const silent: NowLive = {
  feed: "offline",
  summary: { rows: [], busesReporting: 0, busesOnLine: 0, busesMoving: 0, trips: 0, km: 0, riders: 0, ridersCounted: 0, fareThb: 0 } as unknown as LiveOpsSummary,
  service: null, record: "offline", trips: null, tripBasis: "no record", km: null, kmBasis: "no record", missed: null,
};

const replay = {
  opening: { missed: "฿10", wanted: "10", boarded: "5", notServed: "4", waiting: "1", delivered: "3", fares: "฿300", trips: "2", km: "100", co2: "9" },
  refs: Object.fromEntries(["missed", "wanted", "boarded", "notServed", "waiting", "delivered", "fares", "trips", "km", "co2"].map((k) => [k, createRef<HTMLElement>()])),
  busesOut: 3,
} as unknown as NowReplay;

const LEFT = { airport: [495, 540, 700, 780], rawai: [405, 465, 800] };
/** Today's record: two waits at the airport, one of them long, and one bus from Rawai. */
const service = (over: Partial<AirportService> = {}) => ({
  date: bangkokServiceDate(Date.now()), computedAt: new Date().toISOString(), shortRuns: [],
  southbound: { departed: [495, 540, 665], unrecordedMin: [600, 630], nextPublishedMin: 750, stillDue: 9, gapNow: { sinceMin: 55, lastMin: 665, usualMin: 30, long: false } },
  northbound: { departed: [690], unrecordedMin: [], nextPublishedMin: 750, stillDue: 9, gapNow: { sinceMin: 30, lastMin: 690, usualMin: null, long: false } },
  ...over,
}) as unknown as AirportService;

/** A page as the live screen or the replay gets it; `size` picks the wide or the tall drawing. */
function show({ hour = rows[12], live = null, size = [1440, 900], buses = [], onBus = () => {}, more = {} }: {
  hour?: HourlyBalance; live?: NowLive | null; size?: [number, number]; buses?: DrawnBus[]; onBus?: (id: string) => void; more?: Partial<ComponentProps<typeof NowScreen>>;
} = {}) {
  return render(
    <NowScreen width={size[0]} height={size[1]} dateLabel="Tue" clock="12:00" minute={720} replayLeft={live ? null : LEFT} buses={buses}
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
      const text = container.querySelector(".nb-hour:last-of-type a")!.textContent!;
      const gap = flightGapIn(row.hour);
      if (gap && row.busesToAdd === 0) expect(text).toBe(`No flight data for ${gap} this hour, so no estimate`);
      else if (row.busesToAdd > 0) expect(text).toMatch(new RegExp(`^This hour is ${row.busesToAdd} trips? short`));
      else expect(text).toBe("Enough seats this hour, by estimate");
      unmount();
      const day = show({ hour: row });
      expect(day.container.querySelector(".is-rawai .nb-figure")!.textContent).toBe(row.busesToAdd > 0 ? String(row.busesToAdd) : gap ? "No data" : "Enough");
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
    expect(show({ live: silent }).container.querySelector(".nb-hour:last-of-type")!.textContent).toContain("by estimate");
  });

  it("counts only the buses on the drawing, and names the rest", () => {
    const town = bus({ id: "live-10-1230", plate: "10-1230", lat: 7.88, lng: 98.6, moving: false });
    const picked: string[] = [];
    const { container } = show({ live: { ...silent, feed: "live", summary: { ...silent.summary, busesReporting: 2 } }, buses: [bus(), town], onBus: (id) => picked.push(id) });
    expect(container.querySelector(".nb-key")!.textContent).toBe("1 moving0 standing1 more elsewhere");
    fireEvent.keyDown(screen.getByRole("button", { name: "Bus 10-1196, moving" }), { key: "Enter" });
    expect(picked).toEqual(["live-10-1196"]);
  });

  it("draws every wait at both ends, marks the long one and says it in words", () => {
    const heard = { ...silent, service: service(), record: "live" } as NowLive;
    const { container } = show({ live: heard });
    const waits = (end: string, only = "") => [...container.querySelectorAll(`.${end} .wd-wait${only} title`)].map((t) => t.textContent);
    expect(waits("is-airport")).toEqual(["45 min without a bus", "125 min without a bus", "55 min without a bus"]);
    expect(waits("is-airport", ".is-long")).toEqual(["125 min without a bus"]);
    expect(waits("is-rawai", ".is-running")).toEqual(["30 min without a bus"]);
    expect(container.querySelector(".nb-how h2")!.textContent).toBe("The longest wait today was 125 minutes at the airport, 09:00 to 11:05");
    expect(container.querySelector(".is-airport .nb-end")!.textContent).toContain("2 not seen leaving");
  });

  it("says when the record is late or missing, and never draws another day as today", () => {
    const readAt = service({ computedAt: `${new Date().toISOString().slice(0, 10)}T04:20:00.000Z` }); // 11:20 in Bangkok
    const late = show({ live: { ...silent, service: readAt, record: "offline" } }).container;
    expect(late.querySelector(".nb-how h2")!.textContent).toBe("The record is read up to 11:20. What left since then is not known.");
    expect(late.querySelectorAll(".is-running")).toHaveLength(0);
    expect(late.querySelectorAll(".wd-unread")).toHaveLength(2);
    cleanup();
    const old = show({ live: { ...silent, service: service({ date: "2020-01-01" }), record: "offline" } }).container;
    expect(old.querySelector(".nb-how")!.textContent).toContain("The last record we hold is from 2020-01-01.");
    expect(old.querySelector(".nb-row .wd")).toBeNull();
    cleanup();
    const none = { departed: [], unrecordedMin: [], nextPublishedMin: 750, stillDue: 9, gapNow: null } as unknown as AirportService["southbound"];
    expect(show({ live: { ...silent, service: service({ southbound: none, northbound: none }), record: "live" } }).container.querySelector(".nb-how h2")!.textContent).toBe("No airport bus has left yet today");
  });

  it("shows only the simulated buses that have left by the replay's own clock", () => {
    const { container } = show();
    expect(container.querySelectorAll(".is-airport .wd-wait title")).toHaveLength(3); // two done, one running
    expect(container.querySelectorAll(".is-airport .nb-how, .is-airport .wd-mark.is-hollow")).toHaveLength(1);
  });

  it("closes the bus card with Escape and gives the keyboard back to the bus", () => {
    let closed = 0;
    const page = (focusedId: string | null) => (
      <NowScreen width={1440} height={900} dateLabel="" clock="" minute={720} replayLeft={LEFT} buses={[bus()]} focusedId={focusedId}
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

  it("says the basis of every rider figure and the hours the flight list lacks", () => {
    const { container } = show({});
    expect(container.textContent).toContain(flightGapShort());
    expect(flightGapNote()).toBe("Typical day: one captured flight list, scaled to AOT's 2025 average of 47,874 passengers a day. No flight data: no arrivals 14:00 to 18:00 and no departures 10:00 to 14:00 and 18:00 to 19:00. The hour figures beside those blank hours are probably too high. A late-December day is probably busier.");
  });
});
