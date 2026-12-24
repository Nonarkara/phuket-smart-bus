// @vitest-environment jsdom

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { LiveBus } from "@shared/pksbFeed";

const bus = (plate: string, more: Partial<LiveBus> = {}): LiveBus => ({
  plate, lat: 7.9, lng: 98.3, speedKph: 32, heading: 180, updatedAt: new Date().toISOString(),
  routeId: "rawai-airport", destination: "Rawai", feed: "token", online: true,
  paxOnBoard: 0, paxUp: 0, paxDown: 0, odometerM: null, ...more,
} as LiveBus);
const feed = vi.hoisted(() => ({ buses: [] as unknown[] }));

vi.mock("../../engine/liveOps", async (original) => ({
  ...await original<typeof import("../../engine/liveOps")>(),
  getLiveBusesRaw: () => feed.buses,
  getLiveFeedState: () => ({ status: "live", lastOkMs: Date.now() }),
  startLiveFeed: () => () => {},
  subscribeLiveFeed: () => () => {},
}));

import { FleetDetail } from "./FleetDetail";

const fix = (min: number, more = {}) => ({
  plate: "10-1207", fix_ms: Date.now() - (30 - min) * 60_000, lat: 7.9 + min * 0.002, lng: 98.3, speed_kph: 30, heading: 0, odometer_m: null, online: 1,
  route_id: null, destination: null, pax_on_board: 0, pax_up: 0, pax_down: 0, feed: "token", received_ms: null, ...more,
});

function answer(rows: unknown[] | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const fixes = String(url).includes("/fixes");
    return { ok: !fixes || rows !== null, status: fixes && rows === null ? 503 : 200, headers: new Headers({ "content-type": "application/json" }), json: async () => (fixes ? { ok: true, rows } : { ok: true, lines: [], days: [] }) };
  }));
}

describe("FleetDetail", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/fleet/raw?bus=10-1207");
    feed.buses = [bus("10-1207"), bus("10-1240", { feed: "keyless", routeId: null, destination: "" } as Partial<LiveBus>)];
  });
  afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

  it("tells one bus's day and never turns an unsent field into a number", async () => {
    answer([fix(0), fix(1), fix(2)]);
    render(<FleetDetail />);
    expect(await screen.findByText("3 positions")).toBeInTheDocument();
    expect(screen.getByText("no counter")).toBeInTheDocument();
    expect(screen.getAllByText("not sent").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole("link", { name: "Download this day as a table" }).getAttribute("href")).toMatch(/plate=10-1207&format=csv$/);
  });

  it("says a day without positions is empty, not that the bus did not run", async () => {
    answer([]);
    render(<FleetDetail />);
    expect(await screen.findByText(/It may have rested, or its tracker was silent/)).toBeInTheDocument();
  });

  it("offers another try when the record does not answer", async () => {
    answer(null);
    render(<FleetDetail />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("lists every bus in the table, finds one, and opens it", async () => {
    answer([]);
    render(<FleetDetail />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const table = screen.getByRole("region", { name: "Every bus" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByText("not counted")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "1240" } });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    await act(async () => { fireEvent.click(within(table).getByRole("button", { name: "10-1240" })); });
    expect(screen.getByRole("heading", { name: "10-1240" })).toBeInTheDocument();
    expect(window.location.search).toBe("?bus=10-1240");
  });
});
