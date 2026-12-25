// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LINES } from "../v2/fleetRows";
import { PassengerApp } from "./PassengerApp";
import { RIDER_TEXT } from "./riderText";

const live = vi.hoisted(() => ({ buses: [] as unknown[] }));
vi.mock("../../engine/liveOps", () => ({
  getLiveBusesRaw: () => live.buses,
  getLiveFeedState: () => ({ status: "connecting", lastOkMs: null }),
  getLiveLedgerSnapshot: () => ({ vehicles: {} }),
  startLiveFeed: () => () => {},
  subscribeLiveFeed: () => () => {},
}));
vi.mock("./RiderMap", () => ({ RiderMap: () => null }));

const stopAt = (index: number, routeId = "rawai-airport") => localStorage.setItem("pksb-rider-stop", JSON.stringify({ routeId, index, name: LINES.find((l) => l.routeId === routeId)!.stops[index]!.name }));

describe("PassengerApp", () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    localStorage.clear();
    live.buses = [];
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T05:30:00Z") }); // 12:30 in Bangkok
  });
  afterEach(() => { vi.useRealTimers(); });

  const board = (name: string | RegExp) => within(screen.getByRole("region", { name }));

  it("opens at the airport with the next published bus and says it is the timetable", () => {
    render(<PassengerApp />);
    const page = board("Phuket Airport");
    expect(page.getByRole("heading", { name: /^Phuket Airport ?, Domestic Terminal, Exit 3$/ })).toBeInTheDocument();
    expect(page.getByText("13:00")).toBeInTheDocument();
    expect(page.getByText("in 30 min")).toBeInTheDocument();
    expect(page.getByText("by the timetable")).toBeInTheDocument();
    expect(page.getByText("฿100 to any beach.")).toBeInTheDocument();
    expect(page.getByText("A taxi is about ฿750.")).toBeInTheDocument();
    // Each beach has its own time, in the order the bus reaches it.
    const road = page.getByRole("list", { name: "to Rawai Beach" });
    const said = within(road).getAllByRole("listitem").map((li) => li.textContent!);
    expect(said.map((x) => x.slice(5))).toEqual(["Surin", "Kamala", "Patong", "Karon", "Kata", "Rawai"]);
    expect([...said].sort()).toEqual(said);
    expect(document.documentElement).toHaveClass("passenger-site-mode");
  });

  it("shows both ways at a two-way stop, then the one that is chosen, and moves focus to it", async () => {
    stopAt(5); // Surin Beach
    render(<PassengerApp />);
    const ways = within(screen.getByRole("group", { name: "Which way are you going?" })).getAllByRole("button");
    expect(ways).toHaveLength(2);
    for (const way of ways) expect(way).toHaveTextContent(/by the timetable/);
    expect(screen.queryByText(/฿750/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^To Rawai Beach/ }));
    expect(screen.getByRole("heading", { name: "Surin Beach" })).toHaveFocus();
    // ฿750 is the airport road's average, and this trip does not touch the airport.
    expect(screen.queryByText(/฿750/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "To Phuket Airport instead" }));
    expect(screen.getByText(/฿750/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "To Rawai Beach instead" })).toHaveFocus();
  });

  it("gives a stop the timetable skips the time of the stop before it, and names that stop", async () => {
    stopAt(7); // Cafe De Mar: airport-bound buses reach Phuket Fantasea first
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: /^To Phuket Airport/ }));
    expect(screen.getByText("at Phuket Fantasea, by the timetable")).toBeInTheDocument();
    expect(screen.queryByText("No time to show")).toBeNull();
  });

  it("carries a GPS bus down the road at the timetable's ride time, not onto the next published run", async () => {
    // Old Town line, 12:30. A bus 2 km before Vachira is minutes away; the next published one is later.
    stopAt(4, "patong-old-bus-station");
    const line = LINES.find((l) => l.routeId === "patong-old-bus-station")!;
    const at = line.stops[7]!;
    live.buses = [{ id: "a", plate: "10-1200", vehicleId: "a", lat: at.lat, lng: at.lng, heading: 90, speedKph: 30, routeId: line.routeId, destination: "Old Town", paxOnBoard: null, updatedAt: new Date().toISOString(), feed: "token" }];
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ pace: { [line.routeId]: 3 }, trips: 9 }))) as unknown as typeof fetch;
    render(<PassengerApp />);
    await userEvent.click(await screen.findByRole("button", { name: /^To Old Town.*GPS/ }));
    const min = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
    const here = min(screen.getByText(/^about \d/).textContent!.slice(6));
    const town = min(within(screen.getByRole("list", { name: /to Old Town/ })).getAllByRole("listitem")[0]!.textContent!);
    expect(town - here).toBeGreaterThan(0);
    expect(town - here).toBeLessThanOrEqual(20);
  });

  it("does not trust a Patong-line stop saved by its old place in the list", () => {
    localStorage.setItem("pksb-rider-stop", JSON.stringify({ routeId: "patong-old-bus-station", index: 12 }));
    render(<PassengerApp />);
    expect(screen.getByRole("heading", { name: /^Phuket Airport/ })).toBeInTheDocument();
  });

  it("leaves the airport taxi fare off the local lines", () => {
    stopAt(0, "patong-old-bus-station");
    render(<PassengerApp />);
    expect(screen.getByText("฿50 for any distance.")).toBeInTheDocument();
    expect(screen.queryByText(/฿750/)).toBeNull();
  });

  it("sends the Dragon Line the one way it is published", () => {
    stopAt(0, "dragon-line");
    render(<PassengerApp />);
    expect(screen.queryByRole("group", { name: "Which way are you going?" })).toBeNull();
    expect(screen.getAllByText(/Old Town loop/).length).toBeGreaterThan(0);
  });

  it("changes the stop from a list of every line and gives focus back", async () => {
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: /I am at another stop/ }));
    expect(screen.getByRole("button", { name: "Phuket Airport" })).toHaveAttribute("aria-current", "true");
    await userEvent.click(screen.getByRole("button", { name: "Karon Circle" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Karon Circle" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /I am at another stop/ })).toHaveFocus();
  });

  it("changes the stop from a place on the island", async () => {
    render(<PassengerApp entry="stops" />);
    const island = within(screen.getByRole("group", { name: "Main places" }));
    expect(island.getByRole("button", { name: "Airport" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(island.getByRole("button", { name: "Old Town" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Sanamchai" })).toBeInTheDocument();
  });

  it("does not ask a rider on the free line to pay the crew", async () => {
    stopAt(0, "dragon-line");
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "How to pay" }));
    expect(screen.getByRole("heading", { name: "This bus is free." })).toBeInTheDocument();
    expect(screen.queryByText("Pay the crew on the bus")).toBeNull();
  });

  it("puts focus back on the button that opened the ticket steps", async () => {
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "How to pay" }));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "How to pay" })).toHaveFocus();
  });

  it("changes every word with the language and remembers it", async () => {
    const { unmount } = render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "ไทย" }));
    expect(screen.getByRole("button", { name: RIDER_TEXT.th.howToPay })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("th");
    unmount();
    render(<PassengerApp />);
    expect(screen.getByRole("button", { name: new RegExp(RIDER_TEXT.th.anotherStop) })).toBeInTheDocument();
  });

  it("turns a place into an example ticket that is not valid for boarding", async () => {
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "How to pay" }));
    await userEvent.click(screen.getByRole("button", { name: "Try a single ride" }));
    expect(screen.getByRole("button", { name: /Preview the ticket/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Patong" }));
    await userEvent.click(screen.getByRole("button", { name: /Preview the ticket/ }));
    expect(screen.getByRole("heading", { name: /not valid for boarding/i })).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getAllByText("Patong").length).toBe(2); // on the island and on the stub
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Patong" })).toBeNull();
    expect(screen.getByText(/Nothing has been booked or paid/)).toBeInTheDocument();
  });

  it("shows a test card on the pass preview and takes no card details", async () => {
    render(<PassengerApp entry="pass" />);
    expect(screen.getByRole("group", { name: "Example test card" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Make an example pass" }));
    expect(screen.getByText("72 hours from the first scan")).toBeInTheDocument();
  });
});
