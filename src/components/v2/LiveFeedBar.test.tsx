// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { LiveFeedBar } from "./LiveFeedBar";

describe("LiveFeedBar", () => {
  it("separates live fleet telemetry from modelled demand and riders", () => {
    render(
      <LiveFeedBar
        status="live"
        detail={null}
        feedAgeSec={12}
        busesReporting={8}
        observedSinceMin={480}
        countersOnline={false}
        serviceBasis="today’s tracker record"
      />
    );

    expect(screen.getByText(/8 buses sending/i)).toBeInTheDocument();
    // The basis line names where each number comes from. The record is the
    // day's service — measured, not observed by this tab; demand and riders
    // are still the model, and the bar says so.
    expect(screen.getByText(/Where the buses are: their own GPS/i)).toBeInTheDocument();
    expect(screen.getByText(/Trips: today’s tracker record/i)).toBeInTheDocument();
    expect(screen.getByText(/Riders missed: an estimate from the flights/i)).toBeInTheDocument();
    expect(screen.getByText(/Riders on board: no counter/i)).toBeInTheDocument();
  });

  it("says when a counter does report", () => {
    render(
      <LiveFeedBar
        status="live"
        detail={null}
        feedAgeSec={12}
        busesReporting={8}
        observedSinceMin={480}
        countersOnline={true}
        serviceBasis="tracker record unavailable"
      />
    );
    expect(screen.getByText(/Riders on board: counted on some buses/i)).toBeInTheDocument();
    expect(screen.getByText(/Trips: tracker record unavailable/i)).toBeInTheDocument();
  });
});
