/**
 * RiderDecisionCard — the core decision engine for a passenger.
 *
 * Answers the two essential human questions:
 *   1. "How long do I wait?"
 *   2. "Should I take the bus or Grab/taxi?"
 *
 * Follows STYLE.md: Braun control-surface feel, hairlines, one accent,
 * tabular figures, concrete comparison, 0 radius.
 */

import type React from "react";
import { appPath } from "../../lib/paths";

interface RiderDecisionCardProps {
  stopName: string;
  directionLabel: string | null;
  liveEtaMin: number | null;
  scheduled: { min: number; time: string } | null;
  compareOpen?: boolean;
  children?: React.ReactNode;
}

export function RiderDecisionCard({
  stopName,
  directionLabel,
  liveEtaMin,
  scheduled,
  compareOpen = false,
  children
}: RiderDecisionCardProps) {
  // Both estimates are already scoped to the selected stop and direction.
  const wait = directionLabel && liveEtaMin !== null && liveEtaMin >= 0
    ? { min: Math.round(liveEtaMin), live: true }
    : directionLabel && scheduled ? { min: scheduled.min, live: false }
    : null;

  // Fares from the pricing table in CLAUDE.md: bus ฿100, Grab ฿400–1,000 by
  // destination, ฿750 the corridor average. Grab's dispatch time is not
  // measured anywhere, so it is not stated.
  const busFare = 100;
  const taxiFare = 750;
  const savingsThb = taxiFare - busFare;

  const isQuickWait = wait !== null && wait.min <= 20;
  const isModerateWait = wait !== null && wait.min > 20 && wait.min <= 35;
  const kind = wait === null ? "is-neutral" : isQuickWait ? "is-recommended" : isModerateWait ? "is-neutral" : "is-warning";
  // Where the number comes from, as a clause of its own. Welded onto the
  // noun it read as the bus being 85 minutes away FROM its own GPS.
  const basis = wait?.live ? "estimated from GPS and recorded trip pace" : "from the published timetable";

  return (
    <section className="pa-decision" aria-labelledby="pa-decision-title">
      {/* The verdict below states the answer; this heading names the region
          for assistive tech without spending two lines restating it. */}
      <header className="pa-decision__head sr-only">
        <span className="pa-decision__kicker">Traveler Decision · at {stopName}</span>
        <h2 id="pa-decision-title">Should you wait for the bus?</h2>
      </header>

      {/* Answer the question before asking a traveller to read two comparison
          records. The supporting arithmetic remains one disclosure away. */}
      <div className={`pa-decision__verdict ${kind}`}>
        <div className="pa-decision__verdict-title">
          {!directionLabel ? (
            <strong>Choose a direction to compare the wait</strong>
          ) : wait === null ? (
            <strong>No reliable wait estimate at {stopName}</strong>
          ) : isQuickWait ? (
            <strong>Take the bus · save ฿{savingsThb}</strong>
          ) : isModerateWait ? (
            <strong>Worth the wait: save ฿{savingsThb} for {wait.min} min</strong>
          ) : (
            <strong>Short on time? Check taxi availability</strong>
          )}
        </div>
        <p className="pa-decision__verdict-text">
          {!directionLabel
            ? `Bus ฿${busFare} · Grab about ฿${taxiFare} on this corridor.`
            : wait === null
            ? `Grab is about ฿${taxiFare}; the bus is ฿${busFare} when one comes. The board above updates every few seconds.`
            : `${directionLabel} · ${wait.min === 0 && wait.live ? "reported at this stop" : `about ${wait.min} min`} — ${basis}.`}
        </p>
      </div>

      {/* Ticket Action Cards (Directly attached to the decision) */}
      {children}

      <details className="pa-decision__detail" open={compareOpen || undefined}>
        <summary>Compare bus and Grab</summary>
        <div className="pa-decision__grid">
          <div className="pa-decision__option pa-decision__option--bus">
            <div className="pa-decision__badge">Smart Bus</div>
            <div className="pa-decision__cost">
              <span className="pa-decision__amount">฿{busFare}</span>
              <span className="pa-decision__unit">flat fare</span>
            </div>
            <div className="pa-decision__wait">
              <span className="pa-decision__metric">
                {wait === null ? "No wait estimate" : wait.live ? `${wait.min} min` : `Next ${scheduled?.time}`}
              </span>
              <small className="pa-decision__caption">
                {wait === null ? "Check the directional board" : wait.live ? "GPS + recorded pace" : `scheduled · in ${wait.min} min`}
              </small>
            </div>
            <ul className="pa-decision__perks">
              <li>Air-conditioned</li>
              <li>Dedicated luggage space</li>
              <li>Pay driver cash or PromptPay</li>
            </ul>
          </div>

          <div className="pa-decision__option pa-decision__option--taxi">
            <div className="pa-decision__badge pa-decision__badge--muted">Grab / Taxi</div>
            <div className="pa-decision__cost">
              <span className="pa-decision__amount">~฿{taxiFare}</span>
              <span className="pa-decision__unit">avg corridor fare</span>
            </div>
            <div className="pa-decision__wait">
              <span className="pa-decision__metric">On request</span>
              <small className="pa-decision__caption">no timetable to wait for</small>
            </div>
            <ul className="pa-decision__perks">
              <li>Private vehicle</li>
              <li>Direct door-to-door</li>
              <li>Subject to surge pricing</li>
            </ul>
          </div>
        </div>
      </details>

      {/* The what-if lives where it is real: the operations console runs the
          fleet-size comparison on the recorded service. Here it was a toggle
          over hard-coded revenue and CO₂ figures that no model produced. */}
      <p className="pa-decision__ops">
        Why do buses come so rarely? <a href={appPath("/ops")}>See what more buses would carry</a>
      </p>
    </section>
  );
}
