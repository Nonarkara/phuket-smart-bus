// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PassengerApp } from "./PassengerApp";
import { RIDER_TEXT } from "./riderText";

vi.mock("../../engine/liveOps", () => ({
  getLiveBusesRaw: () => [],
  getLiveFeedState: () => ({ status: "connecting", lastOkMs: null }),
  getLiveLedgerSnapshot: () => ({ vehicles: {} }),
  startLiveFeed: () => () => {},
  subscribeLiveFeed: () => () => {},
}));
vi.mock("./RiderMap", () => ({ RiderMap: () => null }));

const stopAt = (index: number, routeId = "rawai-airport") => localStorage.setItem("pksb-rider-stop", JSON.stringify({ routeId, index }));

describe("PassengerApp", () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T05:30:00Z") }); // 12:30 in Bangkok
  });
  afterEach(() => { vi.useRealTimers(); });

  it("opens on the airport pass with the next published bus and says it is the timetable", () => {
    render(<PassengerApp />);
    const pass = within(screen.getByRole("region", { name: "Phuket Airport" }));
    expect(pass.getByText("13:00")).toBeInTheDocument();
    expect(pass.getByText("in 30 min")).toBeInTheDocument();
    expect(pass.getByText("by the timetable")).toBeInTheDocument();
    expect(pass.getByText("Rawai Beach", { selector: "dd" })).toBeInTheDocument();
    expect(pass.getByText("Terminal 2")).toBeInTheDocument();
    expect(pass.getByText("฿100")).toBeInTheDocument();
    expect(screen.getByText("The bus saves about ฿650 if you can wait 30 min.")).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("passenger-site-mode");
  });

  it("gives no time and no advice at a two-way stop until a direction is chosen", async () => {
    stopAt(5); // Surin Beach
    render(<PassengerApp />);
    expect(screen.queryByText("by the timetable")).toBeNull();
    expect(screen.queryByText(/฿750/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "To Rawai Beach" }));
    expect(screen.getByRole("button", { name: "To Rawai Beach" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("by the timetable")).toBeInTheDocument();
    // ฿750 is the airport road's average, and this trip does not touch the airport.
    expect(screen.queryByText(/฿750/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "To Phuket Airport" }));
    expect(screen.getByText(/฿750/)).toBeInTheDocument();
  });

  it("says there is no time where the timetable names no such stop", async () => {
    stopAt(7); // Cafe De Mar
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "To Phuket Airport" }));
    expect(screen.getByText("No time to show")).toBeInTheDocument();
    expect(screen.getByText(/we have no time for the next one/)).toBeInTheDocument();
  });

  it("leaves the airport taxi comparison off the local lines", () => {
    stopAt(0, "patong-old-bus-station");
    render(<PassengerApp />);
    expect(screen.getByText("฿50")).toBeInTheDocument();
    expect(screen.queryByText(/฿750/)).toBeNull();
  });

  it("sends the Dragon Line the one way it is published", () => {
    stopAt(0, "dragon-line");
    render(<PassengerApp />);
    expect(screen.queryByText("Which way are you going?")).toBeNull();
    expect(screen.getByText("Old Town loop")).toBeInTheDocument();
  });

  it("puts focus back on the button that opened the ticket steps", async () => {
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "See ticket options" }));
    await userEvent.click(screen.getByRole("button", { name: "Back to next buses" }));
    expect(screen.getByRole("button", { name: "See ticket options" })).toHaveFocus();
  });

  it("changes every word with the language and remembers it", async () => {
    const { unmount } = render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "ไทย" }));
    expect(screen.getByRole("button", { name: RIDER_TEXT.th.seeTickets })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("th");
    unmount();
    render(<PassengerApp />);
    expect(screen.getByRole("button", { name: RIDER_TEXT.th.changeStop })).toBeInTheDocument();
  });

  it("turns a place into an example ticket that is not valid for boarding", async () => {
    render(<PassengerApp />);
    await userEvent.click(screen.getByRole("button", { name: "See ticket options" }));
    await userEvent.click(screen.getByRole("button", { name: "Try a single ride" }));
    expect(screen.getByRole("button", { name: /Preview the ticket/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Patong Beach" }));
    await userEvent.click(screen.getByRole("button", { name: /Preview the ticket/ }));
    expect(screen.getByRole("heading", { name: /not valid for boarding/i })).toBeInTheDocument();
    expect(screen.getByText("Patong Beach")).toBeInTheDocument();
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
