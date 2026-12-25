// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Arrive } from "./Arrive";

vi.mock("../../engine/liveOps", () => ({
  getLiveBusesRaw: () => [],
  getLiveFeedState: () => ({ status: "connecting", lastOkMs: null }),
  getLiveLedgerSnapshot: () => ({ vehicles: {} }),
  startLiveFeed: () => () => {},
  subscribeLiveFeed: () => () => {},
}));
const stays = readFileSync("public/data/stays.json", "utf8");

describe("Arrive", () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn((url: string) => (String(url).includes("stays.json") ? Promise.resolve(new Response(stays)) : new Promise(() => {}))) as unknown as typeof fetch;
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T05:00:00Z") }); // 12:00 in Bangkok
  });
  afterEach(() => { vi.useRealTimers(); });

  it("asks where first, and gives no answer before there is a place", () => {
    render(<Arrive />);
    expect(screen.getByRole("heading", { name: "Where are you going?" })).toBeInTheDocument();
    expect(screen.queryByText(/^Take/)).toBeNull();
    expect(screen.getByText("Out at 12:30")).toBeInTheDocument();
  });

  it("says bus for one and for a family, and always how much later it is", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "kata");
    expect(screen.getByText("Domestic, Exit 3")).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "One traveller more" }));
    expect(screen.getByText("4 big bags")).toBeInTheDocument(); // one each, until they say otherwise
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "One big bag fewer" }));
    expect(screen.getByRole("heading", { name: "Take the bus." })).toBeInTheDocument();
    expect(screen.getByText("Save ฿400–800")).toBeInTheDocument();
    expect(screen.getByText(/For the 4 of you, .+You arrive about .+ later than by car/)).toBeInTheDocument();
  });

  it("adds a short ride where the stop is far, and says taxi where no bus goes", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "naiharn");
    expect(screen.getByRole("heading", { name: "Take the bus, then a short ride." })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox"), "maikhao");
    expect(screen.getByRole("heading", { name: "Take a taxi." })).toBeInTheDocument();
    expect(screen.getByText(/14,269/)).toBeInTheDocument();
  });

  it("names the other airport buses, and never shows them as live", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "oldtown");
    expect(screen.getByRole("heading", { name: "Take the orange bus." })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox"), "chalong");
    expect(screen.getByRole("heading", { name: "Take bus 8580." })).toBeInTheDocument();
    expect(screen.getByText("Leaves by 13:40")).toBeInTheDocument();
    expect(screen.getAllByText(/Not tracked/).length).toBeGreaterThan(1);
  });

  it("gives an answer beside every hotel while its name is typed", async () => {
    render(<Arrive />);
    await userEvent.type(screen.getByRole("searchbox"), "kat");
    const rows = await screen.findAllByRole("button", { name: /Bus, save up to ฿/ });
    expect(rows[0]).toHaveTextContent(/^Kata/);
    expect(rows.length).toBeGreaterThan(3);
  });

  it("lets a night arrival see what the first bus would give", async () => {
    vi.setSystemTime(new Date("2026-12-24T18:00:00Z")); // 01:00 in Bangkok
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "patong");
    expect(screen.getByRole("heading", { name: "Take a taxi." })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "See the answer for the next bus" }));
    expect(screen.getByText("Out at 08:00")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Take the bus." })).toBeInTheDocument();
  });

  it("grades every way on eight letters, and says why when one is opened", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "patong");
    const budget = screen.getByRole("button", { name: /^B Budget Bus 3 Van 2 App 1 Taxi 1 Rent 1$/ });
    await userEvent.click(budget);
    expect(budget).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/A sedan takes four people, or two with two big bags/)).toBeInTheDocument();
  });

  it("finds a hotel by name and takes its area with it", async () => {
    render(<Arrive />);
    const field = screen.getByRole("searchbox", { name: "Your hotel" });
    await userEvent.type(field, "patong merlin");
    await userEvent.click(await screen.findByRole("button", { name: /Patong Merlin Hotel/ }));
    expect(screen.getByRole("combobox")).toHaveValue("patong");
    expect(screen.getByRole("link", { name: "Open the walk in Google Maps" })).toHaveAttribute("href", expect.stringContaining("travelmode=walking"));
  });

  it("says so when a hotel is not in the list", async () => {
    render(<Arrive />);
    await userEvent.type(screen.getByRole("searchbox"), "zzzz");
    expect(await screen.findByText(/Not in our list/)).toBeInTheDocument();
  });

  it("opens the six steps from the question mark", async () => {
    render(<Arrive />);
    await userEvent.click(screen.getByRole("button", { name: "How to use this page" }));
    const sheet = within(screen.getByRole("dialog", { name: "How to use this page" }));
    expect(sheet.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toContain("Go to Domestic, Exit 3");
  });
});
