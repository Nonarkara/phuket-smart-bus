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

  it("answers for a place, then changes its mind for a family of four", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "patong");
    expect(screen.getByRole("heading", { name: "Take the bus." })).toBeInTheDocument();
    expect(screen.getByText("Domestic, Exit 3")).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "One traveller more" }));
    expect(screen.getByRole("heading", { name: "Take a car." })).toBeInTheDocument();
    expect(screen.getByText(/For 4 people the bus saves only/)).toBeInTheDocument();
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
