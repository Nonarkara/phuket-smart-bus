/**
 * Capacity Command — one screen, one question: are we meeting demand right
 * now, and where do we need to add buses?
 *
 * Layout (top → bottom):
 *   1. Extra departures for the selected hour, split by direction
 *   2. Tracker evidence and the separate modelled queue snapshot
 *   3. Operating equation — demand and seats for each direction
 *   4. 24-hour capacity forecast — coloured bars, current hour outlined
 *   5. Live strip — feed status, sources, polls, ledger day
 *   6. Two columns: top 3 actions + next 6 hours detail
 *   7. Fleet snapshot — top 12 buses currently on the road
 *
 * Every number traces to the same engine:
 *   demand / supply / gap → getHourlyBalance()
 *   recommendation       → busesToAdd (whole 25-seat buses)
 *   money                → getDayDebrief() (THB at operator's published fare)
 *   current fleet        → getOperatorFleet() + the live feed
 *   clock                → getSimulatedMinutes() (LIVE: real BKK; SIM: replay)
 *
 * Design ethos: 2024 ops console, not 1980s data terminal. Restrained color,
 * generous whitespace, hierarchy carried by typography weight and size, not
 * by borders and chips. Dr Non's house rules (no gradients, no shadows, no
 * rounded corners) still hold.
 */
import { useEffect, useMemo, useState } from "react";
import { getDayInfo, getLiveTotals } from "../../engine/simulation";
import { bangkokDow, FRESH_FIX_MS, getLiveBusesRaw, getLiveFeedState, startLiveFeed, subscribeLiveFeed } from "../../engine/liveOps";
import {
  directionalCapacity,
  getHourlyBalance,
  getOperatorFleet,
  getDayDebrief,
} from "../../engine/v2OpsPanel";
import { BUS_CAPACITY } from "../../engine/demandSupplyEngine";
import { setSimulationDay } from "../../engine/opsFlightSchedule";
import { BANGKOK_TIME_ZONE, getBangkokNowMinutes } from "../../engine/time";
import { appPath } from "../../lib/paths";

function fixIsFresh(updatedAt: string, now: number) {
  const age = now - Date.parse(updatedAt);
  return age >= 0 && age <= FRESH_FIX_MS;
}

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
}

function bkkTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: BANGKOK_TIME_ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(d);
}

function fmtN(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString();
}

function fmtThb(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1_000_000) return `${n < 0 ? "−" : ""}฿${(Math.abs(n) / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${n < 0 ? "−" : ""}฿${(Math.abs(n) / 1_000).toFixed(1)}k`;
  return `${n < 0 ? "−" : ""}฿${Math.round(Math.abs(n)).toLocaleString()}`;
}

function computeOpsScale(): number {
  if (typeof window === "undefined") return 1;
  const widthScale = window.innerWidth / 1440;
  const heightScale = window.innerHeight / 900;
  return Math.min(2.5, Math.max(1, Math.min(widthScale, heightScale)));
}

function shouldUseCompact(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 1360 || window.innerHeight < 820;
}

type OpsSource = "live" | "sim";

function getInitialSource(): OpsSource {
  if (typeof window === "undefined") return "live";
  const params = new URLSearchParams(window.location.search);
  const r = params.get("source");
  return r === "sim" || (r === null && params.has("demo")) ? "sim" : "live";
}

function readClock(source: OpsSource, replayHour: number | null, now: number) {
  const localMinutes = getBangkokNowMinutes(new Date(now));
  return {
    minute: source === "live" ? localMinutes : (replayHour ?? Math.floor(localMinutes / 60)) * 60 + 30,
    dow: bangkokDow(now),
  };
}

export function Capacity() {
  const [source, setSource] = useState<OpsSource>(getInitialSource);
  const [replay, setReplay] = useState<{ hour: number; anchoredAt: number } | null>(null);
  const [clock, setClock] = useState(() => readClock(getInitialSource(), null, Date.now()));

  const [liveFeed, setLiveFeed] = useState(() => getLiveFeedState());
  const [liveBuses, setLiveBuses] = useState(() => getLiveBusesRaw());
  const [now, setNow] = useState(() => Date.now());

  const [opsScale, setOpsScale] = useState(() => computeOpsScale());
  const [isCompact, setIsCompact] = useState(() => shouldUseCompact());
  useEffect(() => {
    const onResize = () => {
      setOpsScale(computeOpsScale());
      setIsCompact(shouldUseCompact());
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // There is no map on this route. The model needs a civil minute, not a
  // frame clock. A selected replay hour stays put until the operator moves on.
  useEffect(() => {
    const anchor = replay?.anchoredAt ?? Date.now();
    const clockAt = () => readClock(source, replay?.hour ?? null, source === "live" ? Date.now() : anchor);
    const tick = () => {
      const next = clockAt();
      setSimulationDay(next.dow);
      setClock((previous) => previous.minute === next.minute && previous.dow === next.dow ? previous : next);
    };
    const first = clockAt();
    setSimulationDay(first.dow);
    setClock(first);
    const timer = source === "live" ? setInterval(tick, 1000) : undefined;
    return () => {
      clearInterval(timer);
    };
  }, [source, replay]);

  // Subscribe to live feed
  useEffect(() => {
    if (source !== "live") return;
    const refresh = () => {
      setNow(Date.now());
      setLiveFeed(getLiveFeedState());
      setLiveBuses(getLiveBusesRaw());
    };
    const unsub = subscribeLiveFeed(refresh);
    const stop = startLiveFeed();
    refresh();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { stop(); unsub(); clearInterval(tick); };
  }, [source]);

  // Engine state
  const { minute: simMin, dow } = clock;
  // The first effect synchronizes the shared weekday used by the existing engine.
  const balance = getHourlyBalance();
  const debrief = useMemo(() => getDayDebrief(), [dow, balance]);
  const totals = useMemo(() => getLiveTotals(simMin), [simMin, balance]);
  const operatorFleet = useMemo(() => source === "sim" ? getOperatorFleet(simMin) : [], [source, simMin, balance]);

  const currentHour = Math.floor(simMin / 60) % 24;
  const currentBalance = balance[currentHour];
  const nextHours = balance.slice(currentHour, currentHour + 6);

  // Live state
  const liveReporting = liveBuses.filter((b) => fixIsFresh(b.updatedAt, now));
  const liveMoving = liveReporting.filter((b) => b.speedKph > 4);
  const liveAgeSec = liveFeed.lastOkMs === null ? null : Math.max(0, Math.round((now - liveFeed.lastOkMs) / 1000));
  const required = directionalCapacity(currentBalance.inGapPax, currentBalance.outGapPax);
  const hasFreshFixes = liveReporting.length > 0;
  const fleetReadout = hasFreshFixes
    ? `${liveMoving.length} moving · ${liveReporting.length} reporting`
    : "Unknown · no fresh fixes";

  // All hours that need attention, ranked by severity
  const topActionsAll = useMemo(() => {
    return balance
      .filter((r) => r.busesToAdd > 0 || r.emptySeatsPax >= BUS_CAPACITY)
      .map((r) => ({
        hour: r.hour,
        inGap: r.inGapPax,
        outGap: r.outGapPax,
        busesToAdd: r.busesToAdd,
        emptySeats: r.emptySeatsPax,
        verdict: r.status,
        missedThb: r.missedThb,
        severity: r.busesToAdd * 10 + Math.max(r.inGapPax, r.outGapPax),
      }))
      .sort((a, b) => b.severity - a.severity);
  }, [balance]);
  const topActions = topActionsAll.slice(0, 3);

  const chooseSource = (next: OpsSource) => {
    if (next === "live") setReplay(null);
    setSource(next);
    const url = new URL(window.location.href);
    url.searchParams.set("source", next);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  };

  const inspectHour = (hour: number) => {
    setReplay({ hour, anchoredAt: replay?.anchoredAt ?? Date.now() });
    chooseSource("sim");
  };

  const dayInfo = getDayInfo();

  return (
    <div className={`v2 v2--operations capacity ${isCompact ? "capacity--compact" : ""}`} style={{ zoom: opsScale, minHeight: "100vh" }}>
      {/* ── Header ────────────────────────────────────────────────────── */}
      <header className="capacity__header">
        <div className="capacity__brand">
          <span className="capacity__eyebrow">Capacity Command</span>
          <h1>Phuket Smart Bus</h1>
        </div>

        <div className="capacity__meta">
          <span style={{ fontWeight: 600, color: "var(--ax-ink)" }}>{dayInfo.label}</span>
          <span className="capacity__time">{hhmm(simMin)}</span>
          <span className="capacity__bkk">{source === "live" ? "BKK" : "REPLAY"}</span>
        </div>

        <div className="capacity__source">
          <button
            type="button"
            className={`capacity__source-btn ${source === "live" ? "is-active" : ""}`}
            aria-pressed={source === "live"}
            onClick={() => chooseSource("live")}
          >
            Live fleet
          </button>
          <button
            type="button"
            className={`capacity__source-btn ${source === "sim" ? "is-active" : ""}`}
            aria-pressed={source === "sim"}
            onClick={() => chooseSource("sim")}
          >
            Replay
          </button>
          <a className="capacity__source-btn" href={appPath("/ops")}>OPS</a>
          <a className="capacity__source-btn" href={appPath("/study")}>STUDY</a>
          <a className="capacity__source-btn" href={appPath("/fleet")}>FLEET</a>
        </div>
      </header>

      <div className="capacity__overview">
      <section className="capacity__decision" aria-labelledby="capacity-hour">
        <div className="capacity__decision-head">
          <h2 id="capacity-hour">Capacity at {hhmm(currentHour * 60)}</h2>
          <label className="capacity__inspect">
            Inspect hour
            <select value={currentHour} onChange={(event) => inspectHour(Number(event.target.value))}>
              {balance.map((row) => <option key={row.hour} value={row.hour}>{hhmm(row.hour * 60)}</option>)}
            </select>
          </label>
        </div>
        <p className="capacity__decision-total">
          <strong>{currentBalance.busesToAdd > 0 ? "+" : ""}{currentBalance.busesToAdd}</strong>
          <span>extra {currentBalance.busesToAdd === 1 ? "departure" : "departures"} in the model</span>
        </p>
        <table className="capacity__directions" aria-label="Modelled capacity by direction">
          <thead><tr><th scope="col">Direction</th><th scope="col">Riders*</th><th scope="col">Seats†</th><th scope="col">Gap</th><th scope="col">Extra trips</th></tr></thead>
          <tbody>
            {[
              { label: "Toward island", riders: currentBalance.busEligiblePax, seats: currentBalance.busSeats, ...required.island },
              { label: "Toward airport", riders: currentBalance.outEligiblePax, seats: currentBalance.outSeats, ...required.airport },
            ].map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th><td>{fmtN(row.riders)}</td><td>{fmtN(row.seats)}</td>
                <td className={row.short ? "is-shortfall" : undefined}>
                  {row.short ? `${fmtN(row.short)} short` : row.seats > row.riders ? `${fmtN(row.seats - row.riders)} spare` : "Even"}
                </td>
                <td>{row.departures > 0 ? "+" : ""}{row.departures}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="capacity__basis">* Modelled demand · † Published timetable · {BUS_CAPACITY} seats per extra departure</p>
        <p className="capacity__basis">Spare seats don’t cross directions. Check real boardings before dispatch.</p>
      </section>

      <aside className="capacity__observation" aria-label="Fleet and queue evidence">
      <dl className="capacity__evidence">
        <div>
          <dt>{source === "live" ? "Tracker snapshot · last 3 min" : "Replay · fleet is simulated"}</dt>
          <dd>{source === "live" ? fleetReadout : `${operatorFleet.filter((row) => row.status === "MOVING").length} moving in the model`}</dd>
          {source === "live" && liveFeed.status === "offline" && <dd className="capacity__basis">Relay unavailable{hasFreshFixes ? " · showing recent fixes" : ""}</dd>}
        </div>
        <div>
          <dt>Modelled airport queue</dt>
          <dd>{fmtN(totals.waiting)} waiting at {hhmm(simMin)}</dd>
        </div>
      </dl>

      {/* ── Live strip ──────────────────────────────────────────────── */}
      {source === "live" && (
        <details className="capacity__diagnostics">
          <summary>Tracker diagnostics</summary>
          <section className="capacity__live-strip">
          <div className="capacity__live-cell">
            <span className="capacity__live-label">Feed</span>
            <strong className="capacity__live-value">{liveFeed.status.toUpperCase()}</strong>
            <span className="capacity__live-sub">{liveAgeSec === null ? "No successful poll" : `${bkkTime(liveFeed.fetchedAtMs ? new Date(liveFeed.fetchedAtMs).toISOString() : null)} fetched · ${liveAgeSec}s ago`}</span>
          </div>
          <div className="capacity__live-cell">
            <span className="capacity__live-label">Sources</span>
            <strong className="capacity__live-value">{liveFeed.sources?.keyless ? "keyless" : "—"} {liveFeed.sources?.token ? "+ token" : ""}</strong>
            <span className="capacity__live-sub">edge relay from po-smartbus.phuket.cloud</span>
          </div>
          <div className="capacity__live-cell">
            <span className="capacity__live-label">Polls</span>
            <strong className="capacity__live-value">{liveFeed.okCount}/{liveFeed.pollCount}</strong>
            <span className="capacity__live-sub">ok / total · {liveFeed.pollCount === 0 ? "warming up" : `${Math.round((liveFeed.okCount / liveFeed.pollCount) * 100)}%`}</span>
          </div>
          <div className="capacity__live-cell">
            <span className="capacity__live-label">Ledger day</span>
            <strong className="capacity__live-value">{liveFeed.ledgerDate}</strong>
            <span className="capacity__live-sub">Bangkok calendar · rolls at midnight</span>
          </div>
          </section>
        </details>
      )}
      </aside>
      </div>

      {/* ── 24-hour capacity forecast ───────────────────────────────── */}
      <section className="capacity__forecast">
        <div className="capacity__section-head">
          <h2>24-hour capacity forecast</h2>
          <span className="capacity__forecast-legend">
            <span><span className="capacity__legend-swatch capacity__legend-swatch--shortfall" />shortfall</span>
            <span><span className="capacity__legend-swatch capacity__legend-swatch--tight" />tight</span>
            <span><span className="capacity__legend-swatch capacity__legend-swatch--balanced" />balanced</span>
            <span><span className="capacity__legend-swatch capacity__legend-swatch--surplus" />surplus</span>
          </span>
        </div>
        <div className="capacity__forecast-scroll" role="region" aria-label="24-hour forecast chart" tabIndex={0}>
        <div className="capacity__forecast-strip">
          {balance.map((r) => {
            const max = Math.max(1, ...balance.map((x) => Math.max(x.busEligiblePax + x.outEligiblePax, x.busSeats + x.outSeats)));
            const demandH = Math.max(0, ((r.busEligiblePax + r.outEligiblePax) / max) * 100);
            const supplyH = Math.max(0, ((r.busSeats + r.outSeats) / max) * 100);
            const isNow = r.hour === currentHour;
            const isPast = r.hour < currentHour;
            return (
              <div
                key={r.hour}
                className={`capacity__hour capacity__hour--${r.status} ${isNow ? "is-now" : ""} ${isPast ? "is-past" : ""}`}
                title={`${hhmm(r.hour * 60)} — ${r.status}, ${Math.max(0, r.inGapPax)} short toward island, ${Math.max(0, r.outGapPax)} short toward airport, ${r.busesToAdd} extra departures`}
              >
                <div className="capacity__hour-bars">
                  <div className="capacity__hour-bar capacity__hour-bar--demand" style={{ height: `${demandH}%` }} />
                  <div className="capacity__hour-bar capacity__hour-bar--supply" style={{ height: `${supplyH}%` }} />
                </div>
                <div className="capacity__hour-label">{String(r.hour).padStart(2, "0")}</div>
                {r.busesToAdd > 0 && (
                  <div className="capacity__hour-badge">+{r.busesToAdd}</div>
                )}
              </div>
            );
          })}
        </div>
        </div>
        <div className="capacity__forecast-axis">
          Modelled riders (light) vs published seats (green) · each badge totals extra departures across both directions
        </div>
      </section>

      {/* ── Two-column grid: actions + next 6 hours ────────────────── */}
      <section className="capacity__grid">
        <div className="capacity__panel">
          <header className="capacity__section-head">
            <h2>Hours to investigate</h2>
            <span className="capacity__section-meta">{debrief.shortHours} shortfall hrs · {debrief.lightHours} light hrs</span>
          </header>
          {topActions.length === 0 ? (
            <div className="capacity__panel-empty">No hourly shortfalls or large seat surpluses in this scenario.</div>
          ) : (
            <ol className="capacity__actions">
              {topActions.map((a, i) => (
                <li key={a.hour} className={`capacity__action capacity__action--${a.verdict}`}>
                  <span className="capacity__action-num">0{i + 1}</span>
                  <span className="capacity__action-hour">{String(a.hour).padStart(2, "0")}:00</span>
                  <span className="capacity__action-text">
                    {a.busesToAdd > 0
                      ? <><strong>{a.busesToAdd} extra {a.busesToAdd === 1 ? "departure" : "departures"}</strong> · {Math.max(0, a.inGap)} short toward island, {Math.max(0, a.outGap)} toward airport</>
                      : <><strong>{a.emptySeats}</strong> spare seats in the model</>}
                  </span>
                  <span className={`capacity__action-money ${a.busesToAdd === 0 ? "is-light" : ""}`}>
                    {a.busesToAdd > 0 ? `${fmtThb(a.missedThb)} modelled missed fares` : "check actual loads"}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="capacity__panel">
          <header className="capacity__section-head">
            <h2>Hourly detail</h2>
            <span className="capacity__section-meta">Select a time to replay</span>
          </header>
          <table className="capacity__hours-table">
            <thead>
              <tr>
                <th>Hr</th>
                <th className="capacity__num">Demand</th>
                <th className="capacity__num">Supply</th>
                <th className="capacity__num">Short<br />island / airport</th>
                <th>Verdict</th>
                <th className="capacity__num">Missed fares*</th>
              </tr>
            </thead>
            <tbody>
              {nextHours.map((r) => {
                const isNow = r.hour === currentHour;
                return (
                  <tr key={r.hour} className={`capacity__hours-row capacity__hours-row--${r.status} ${isNow ? "is-now" : ""}`}>
                    <td><button className="capacity__hour-link" type="button" onClick={() => inspectHour(r.hour)}>{hhmm(r.hour * 60)}</button></td>
                    <td className="capacity__num">{fmtN(r.busEligiblePax + r.outEligiblePax)}</td>
                    <td className="capacity__num">{fmtN(r.busSeats + r.outSeats)}</td>
                    <td className={`capacity__num ${r.busesToAdd > 0 ? "is-shortfall" : ""}`}>
                      {fmtN(Math.max(0, r.inGapPax))} / {fmtN(Math.max(0, r.outGapPax))}
                    </td>
                    <td>
                      <span className={`capacity__verdict capacity__verdict--${r.status}`}>{r.status}</span>
                      {r.busesToAdd > 0 && <span className="capacity__verdict-add">+{r.busesToAdd} trips</span>}
                    </td>
                    <td className="capacity__num">{fmtThb(r.missedThb)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="capacity__basis">* Modelled, not farebox receipts</p>
        </div>
      </section>

      {/* ── Live fleet snapshot ───────────────────────────────────── */}
      <section className="capacity__panel">
        <header className="capacity__section-head">
          <h2>{source === "live" ? "Live fleet" : "Fleet snapshot"}</h2>
          <span className="capacity__section-meta">
            {source === "live" ? "Tracker fixes · load not measured" : `${operatorFleet.length} buses in the model`}
          </span>
        </header>
        <table className="capacity__fleet-table">
          <thead>
            <tr>
              <th>Plate</th>
              <th>Route</th>
              <th>Heading</th>
              <th className="capacity__num">{source === "live" ? "km/h" : "Trip progress"}</th>
              <th className="capacity__num">{source === "live" ? "Load" : "Modelled load"}</th>
              <th>State</th>
              <th>{source === "live" ? "Last seen (BKK)" : "Modelled ETA"}</th>
            </tr>
          </thead>
          <tbody>
            {source === "live" ? (
              [...liveReporting, ...liveBuses.filter((bus) => !fixIsFresh(bus.updatedAt, now))].slice(0, 12).map((bus) => {
                const isFresh = fixIsFresh(bus.updatedAt, now);
                const state = !isFresh ? "stale" : bus.speedKph > 4 ? "in_transit" : "dwelling";
                return (
                  <tr key={bus.plate} className={`capacity__fleet-row capacity__fleet-row--${state}`}>
                    <td><strong>{bus.plate}</strong></td>
                    <td>{bus.routeId ?? <span className="capacity__dim">identifying</span>}</td>
                    <td>{bus.destination || <span className="capacity__dim">—</span>}</td>
                    <td className="capacity__num">{isFresh ? bus.speedKph.toFixed(0) : "—"}</td>
                    <td className="capacity__num"><span className="capacity__dim">—</span></td>
                    <td><span className={`capacity__state capacity__state--${state}`}>{state}</span></td>
                    <td>{bkkTime(bus.updatedAt)}</td>
                  </tr>
                );
              })
            ) : (
              operatorFleet.slice(0, 12).map((row) => (
                <tr key={row.vehicleId} className={`capacity__fleet-row capacity__fleet-row--${row.status.toLowerCase()}`}>
                  <td><strong>{row.plate}</strong></td>
                  <td>{row.routeId}</td>
                  <td>{row.direction}</td>
                  <td className="capacity__num">{row.tripProgressPct === null ? "—" : `${row.tripProgressPct}%`}</td>
                  <td className="capacity__num">{row.load}/{row.capacity} ({row.loadPct}%)</td>
                  <td><span className={`capacity__state capacity__state--${row.status.toLowerCase()}`}>{row.status}</span></td>
                  <td>{row.etaMin !== null ? `ETA ${row.etaMin}m` : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <footer className="capacity__footer">
        <span>
          <strong>Modelled at {hhmm(simMin)}</strong> · {fmtN(totals.paxBoarded)} boardings · {fmtThb(totals.revenueThb)} fares · {fmtThb(totals.lostRevenueThb)} missed fares
        </span>
        <span>
          Published timetable + flight demand model. Extra departures are not vehicles to buy. {source === "live" && "Only the fleet snapshot uses tracker fixes."}
        </span>
      </footer>
    </div>
  );
}
