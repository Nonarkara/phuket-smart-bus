// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { RiderDecisionCard } from "./RiderDecisionCard";

const timetable = { min: 30, time: "16:00" };

describe("RiderDecisionCard never states a wait it does not have", () => {
  it("a live bus gives the wait, and says where it came from", () => {
    render(<RiderDecisionCard directionLabel="Toward Rawai" stopName="Phuket Airport" liveEtaMin={12.4} scheduled={timetable} />);
    expect(screen.getByText("12 min")).toBeInTheDocument();
    expect(screen.getByText("GPS + recorded pace")).toBeInTheDocument();
    expect(screen.getByText(/Take the bus/)).toBeInTheDocument();
    expect(screen.getByText(/Toward Rawai · about 12 min — estimated from GPS and recorded trip pace/)).toBeInTheDocument();
  });

  it("at the airport with no live bus, the answer is the timetable's, in real minutes", () => {
    render(<RiderDecisionCard directionLabel="Toward Rawai" stopName="Phuket Airport" liveEtaMin={null} scheduled={timetable} />);
    expect(screen.getByText("Next 16:00")).toBeInTheDocument();
    expect(screen.getByText("scheduled · in 30 min")).toBeInTheDocument();
    expect(screen.getByText(/Worth the wait: save ฿650 for 30 min/)).toBeInTheDocument();
  });

  it("does not invent a wait when both estimates are unavailable", () => {
    const { container } = render(<RiderDecisionCard directionLabel="Toward Airport" stopName="Rawai Beach" liveEtaMin={null} scheduled={null} />);
    expect(screen.getByText("No wait estimate")).toBeInTheDocument();
    expect(screen.getByText(/No reliable wait estimate at Rawai Beach/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/35/);
    expect(container.textContent).not.toMatch(/16:00/);
  });

  it("preserves the timetable's next-day qualifier", () => {
    render(<RiderDecisionCard directionLabel="Toward Rawai" stopName="Phuket Airport" liveEtaMin={null} scheduled={{ min: 1005, time: "tomorrow 08:15" }} />);
    expect(screen.getByText("Next tomorrow 08:15")).toBeInTheDocument();
    expect(screen.getByText("scheduled · in 1005 min")).toBeInTheDocument();
    expect(screen.getByText(/Short on time/)).toBeInTheDocument();
  });

  it("never recommends a bus when the direction is not selected", () => {
    render(<RiderDecisionCard directionLabel={null} stopName="Patong" liveEtaMin={4} scheduled={timetable} />);
    expect(screen.getByText("Choose a direction to compare the wait")).toBeInTheDocument();
    expect(screen.queryByText(/Take the bus/)).not.toBeInTheDocument();
  });

  it("carries no invented revenue or CO₂ figures — the what-if lives on the console", () => {
    const { container } = render(<RiderDecisionCard directionLabel="Toward Rawai" stopName="Phuket Airport" liveEtaMin={12} scheduled={null} />);
    expect(container.textContent).not.toMatch(/38,000|64,000|1,600 kg|Daily Revenue/);
    expect(container.querySelector('a[href$="/ops"]')).not.toBeNull();
  });
});
