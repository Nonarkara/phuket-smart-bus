import { useMemo } from "react";
import type { QueueTimelinePoint, HourlyBalance } from "../../engine/v2OpsPanel";

interface InsightsSummaryPanelProps {
  rows: HourlyBalance[];
  points: QueueTimelinePoint[];
  currentWaiting: number;
  expandNotes?: boolean;
}

function fmtClock(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/**
 * InsightsSummaryPanel — Executive Command Sidebar
 *
 * Provides a high-clarity bridge between research data and operational decisions:
 * 1. Priority Bottleneck Action (the single worst hour and how to fix it)
 * 2. Live Airport Curb Queue Monitor (instantaneous passengers at risk of abandoning)
 * 3. Daily Demand Capture vs Leakage Ledger (cumulative performance)
 * 4. Operational Law (the structural reason behind the mismatch)
 */
export function InsightsSummaryPanel({ rows, points, currentWaiting, expandNotes }: InsightsSummaryPanelProps) {
  const summary = useMemo(() => {
    const last = points.at(-1);
    const worst = [...rows].sort(
      (left, right) => right.missedThb - left.missedThb || right.busesToAdd - left.busesToAdd
    )[0];
    const capturePct = last && last.demandCum > 0
      ? Math.round((last.boardedCum / last.demandCum) * 100)
      : null;

    return { last, worst, capturePct };
  }, [points, rows]);

  if (!summary.last || !summary.worst) return null;

  const demandAtWorst = summary.worst.busEligiblePax + summary.worst.outEligiblePax;
  const seatsAtWorst = summary.worst.busSeats + summary.worst.outSeats;
  const deficitAtWorst = Math.max(0, summary.worst.inGapPax) + Math.max(0, summary.worst.outGapPax);
  const busesNeeded = summary.worst.busesToAdd;
  const curbSeverity = currentWaiting >= 100 ? "critical" : currentWaiting >= 35 ? "elevated" : "nominal";

  return (
    <aside className="v2-insights-rail" aria-label="Research to operations summary">
      <header className="v2-insights-rail__head">
        <span className="v2-insights-rail__eyebrow">Airport corridor · demand model</span>
        <h2>Where would an extra bus help?</h2>
      </header>

      {/* ── Priority Action Card ─────────────────────────────────────── */}
      <section className="v2-insights-card v2-insights-card--priority" aria-label="Priority operational decision">
        <div className="v2-insights-card__badge">
          <span className="v2-insights-card__tag">Highest modelled fare gap</span>
          <span className="v2-insights-card__time">{fmtClock(summary.worst.hour)}</span>
        </div>
        <div className="v2-insights-card__impact">
          <strong>฿{summary.worst.missedThb.toLocaleString()}</strong>
          <small>modelled fares not captured</small>
        </div>
        <div className="v2-insights-card__metrics">
          <div>
            <span>Demand</span>
            <strong>{demandAtWorst.toLocaleString()} pax</strong>
          </div>
          <div>
            <span>Seats</span>
            <strong>{seatsAtWorst.toLocaleString()}</strong>
          </div>
          <div>
            <span>Unfilled demand</span>
            <strong className="text-neg">{deficitAtWorst.toLocaleString()}</strong>
          </div>
        </div>
        <div className="v2-insights-card__action">
          <span className="v2-insights-card__action-icon">↳</span>
          <p>
            {busesNeeded > 0
              ? <>Test <strong>{busesNeeded} extra 25-seat {busesNeeded === 1 ? "departure" : "departures"}</strong> at {fmtClock(summary.worst.hour)}. Short by {Math.max(0, summary.worst.inGapPax)} seats toward the island and {Math.max(0, summary.worst.outGapPax)} toward the airport.</>
              : <>No same-hour seat shortage. Check the previous hour and when riders abandoned the queue.</>}
          </p>
        </div>
      </section>

      <details className="v2-insights-notes" open={expandNotes}>
        <summary>Queue and daily model totals</summary>
      <section className={`v2-insights-card v2-insights-card--curb v2-insights-card--${curbSeverity}`} aria-label="Current airport curb queue">
        <div className="v2-insights-card__badge">
          <span className="v2-insights-card__tag">Airport curb · modelled</span>
          <span className={`v2-curb-status v2-curb-status--${curbSeverity}`}>
            {curbSeverity === "critical" ? "Surge Underway" : curbSeverity === "elevated" ? "Queue Building" : "Nominal"}
          </span>
        </div>
        <div className="v2-insights-curb-stat">
          <strong className="v2-insights-curb-num">{currentWaiting.toLocaleString()}</strong>
          <div className="v2-insights-curb-desc">
            <span>passengers waiting</span>
            <small>The model removes a rider after 60 minutes of waiting.</small>
          </div>
        </div>
      </section>

      {/* ── Daily Conversion Ledger ──────────────────────────────────── */}
      <section className="v2-insights-card v2-insights-card--ledger" aria-label="Daily conversion ledger">
        <div className="v2-insights-card__badge">
          <span className="v2-insights-card__tag">Airport arrivals · full day</span>
          <span className="v2-insights-card__pct">{summary.capturePct === null ? "No demand" : `${summary.capturePct}% boarded`}</span>
        </div>

        {/* Visual progress bar */}
        {summary.capturePct !== null && <div className="v2-conversion-bar" role="img" aria-label={`${summary.capturePct}% of expected riders boarded`}>
          <div className="v2-conversion-bar__fill v2-conversion-bar__fill--captured" style={{ width: `${summary.capturePct}%` }} title={`Captured: ${summary.capturePct}%`} />
          <div className="v2-conversion-bar__fill v2-conversion-bar__fill--lost" style={{ width: `${Math.round(100 * summary.last.abandonedCum / summary.last.demandCum)}%` }} title="Stopped waiting" />
        </div>}

        <div className="v2-ledger-grid">
          <div className="v2-ledger-item v2-ledger-item--demand">
            <span>Total Demand</span>
            <strong>{summary.last.demandCum.toLocaleString()}</strong>
            <small>bus-eligible arrivals</small>
          </div>
          <div className="v2-ledger-item v2-ledger-item--boarded">
            <span>Boarded &amp; Won</span>
            <strong>{summary.last.boardedCum.toLocaleString()}</strong>
            <small>฿{(summary.last.boardedCum * 100).toLocaleString()}</small>
          </div>
          <div className="v2-ledger-item v2-ledger-item--lost">
            <span>Stopped waiting</span>
            <strong>{summary.last.abandonedCum.toLocaleString()}</strong>
            <small>฿{(summary.last.abandonedCum * 100).toLocaleString()} lost</small>
          </div>
        </div>
      </section>

      {/* ── Operational Law ──────────────────────────────────────────── */}
      <footer className="v2-insights-doctrine">
        <span className="v2-insights-doctrine__eyebrow">The Core Operational Law</span>
        <p>
          <strong>Flight arrivals bunch up; the bus timetable doesn't.</strong> The model shows when that mismatch could leave people waiting. It cannot tell us whether they took a taxi or whether an extra departure would pay for itself.
        </p>
      </footer>
      </details>
    </aside>
  );
}

