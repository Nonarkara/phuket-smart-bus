// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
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

Element.prototype.scrollIntoView = () => {}; // jsdom has none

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

  it("puts a grade in every window of the bus, Green open first, and says why for the one tapped", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "patong");
    expect(screen.getByRole("button", { name: "G Green, 3 of 3" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/One balloon is one kilogram/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "B Budget, 3 of 3" }));
    expect(screen.getByText(/A sedan takes four people, or two with two big bags/)).toBeInTheDocument();
    expect(screen.queryByText(/One balloon is one kilogram/)).toBeNull();
    expect([...document.querySelectorAll(".ar-mark[data-letter=B]")].map((m) => m.getAttribute("data-grade"))).toEqual(["3", "2", "1", "1", "1"]);
  });

  it("says the CO₂ the bus spares, and says so when a full car is as light", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "patong");
    await userEvent.click(screen.getByRole("button", { name: "and 2–4 kg of CO₂" }));
    expect(screen.getByText(/The bus is usually the lightest way/)).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "One traveller more" }));
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "One big bag fewer" }));
    expect(screen.queryByRole("button", { name: /kg of CO₂/ })).toBeNull();
    expect(screen.getByText(/a car is about as light for each of you/)).toBeInTheDocument();
  });

  it("lets the slider drive the bus, with the sea on its right at Karon and a real hill after Kamala", async () => {
    render(<Arrive />);
    await userEvent.selectOptions(screen.getByRole("combobox"), "kata");
    const drive = screen.getByRole("slider", { name: "Drive the bus" });
    expect(drive).toHaveAttribute("aria-valuetext", "13:00  Airport");
    fireEvent.change(drive, { target: { value: "940" } });
    expect(drive.getAttribute("aria-valuetext")).toMatch(/The sea is on the right/);
    fireEvent.change(drive, { target: { value: "620" } });
    expect(drive.getAttribute("aria-valuetext")).toMatch(/On the hill, \d+ m up/);
  });

  it("opens on the place of a shared card, and ignores one it does not know", () => {
    window.history.replaceState(null, "", "/?to=surin");
    const { unmount } = render(<Arrive />);
    expect(screen.getByRole("combobox")).toHaveValue("surin");
    unmount();
    window.history.replaceState(null, "", "/?to=nowhere");
    render(<Arrive />);
    expect(screen.getByRole("heading", { name: "Where are you going?" })).toBeInTheDocument();
    window.history.replaceState(null, "", "/");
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
