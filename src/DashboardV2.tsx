/**
 * Phuket Smart Bus v2 — One Page, One Story
 *
 * The simulation IS the product. Watch a day unfold:
 * Flights land → Passengers arrive → Buses collect them → Revenue accumulates
 *
 * Every number traces back to the demand-supply chain. Nothing decorative.
 *
 * Two views on the same engine:
 *   · Operations (default) — three columns: demand / map+fleet / supply
 *   · Insights             — full-width queue timeline + cumulative chart
 *
 * Switching views does NOT alter the simulation clock — both views share it.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeSimState,
  getDayInfo,
  getHourlyDemandSupply,
  getLiveTotals
} from "./engine/simulation";
import {
  getClockState,
  getSimulatedMinutes,
  setSimulatedMinutes,
  setClockOverride,
  resetClockAnchor,
  startDaySweep,
  SERVICE_START,
  DAY_TARGET_END,
  DAY_SPEED,
  setMeasuredAirportSupply,
  type MeasuredAirportSupply,
} from "./engine/fleetSimulator";
import { measuredSupplyByDow } from "./engine/measuredSupply";
import type { SlimDay } from "@shared/insights";
import { bangkokDow, getLiveFeedState, getLiveMapVehicles, startLiveFeed, subscribeLiveFeed } from "./engine/liveOps";
import { getLiveAirportSupply } from "./engine/fleetSimulator";
import { getLiveServiceState, startLiveService, subscribeLiveService } from "./engine/liveService";
import { bangkokServiceDate, getBangkokNowFractionalMinutes } from "./engine/time";
import {
  buildFlightHourBuckets,
  getOpsFlightSchedule,
  getSimulationDay,
  setSimulationDay
} from "./engine/opsFlightSchedule";
import { getHeadlineMetrics } from "./engine/headlineMetrics";
import { getMapVehicles } from "./engine/mapVehicleSnapshot";
import { getHourlyBalance, getOperatorFleet, getQueueTimeline, getHourPeaks } from "./engine/v2OpsPanel";
import { Counter } from "./components/v2/V2Shared";
import { V2LiveMap, type V2MapHandle } from "./components/v2/V2LiveMap";
import { SimulationControls } from "./components/v2/SimulationControls";
import { OperatingEquation, HourAnalysis } from "./components/v2/DemandSupplyGapRail";
import { FlightTimeline } from "./components/v2/FlightTimeline";
import { HourlyBalanceChart } from "./components/v2/HourlyBalanceChart";
import { OperatorFleetPanel } from "./components/v2/OperatorFleetPanel";
import { InsightsTimeline } from "./components/v2/InsightsTimeline";
import { InsightsSummaryPanel } from "./components/v2/InsightsSummaryPanel";
import { ToolkitPanel } from "./components/v2/ToolkitPanel";
import { OpsBriefing } from "./components/v2/OpsBriefing";
import { PhuketConditionsStrip } from "./components/v2/PhuketConditionsStrip";
import { BusPlanPanel } from "./components/v2/BusPlanPanel";
import { TelemetryStatusModal } from "./components/v2/TelemetryStatusModal";
import { DayReportModal } from "./components/v2/DayReportModal";
import { LiveFleetPanel } from "./components/v2/LiveFleetPanel";
import { LiveFeedBar } from "./components/v2/LiveFeedBar";
import { LiveServiceBlock } from "./components/v2/LiveServiceBlock";
import { appPath, researchPath } from "./lib/paths";

type ViewMode = "operations" | "insights" | "toolkit" | "live";

/** LIVE = real PKSB buses on the real clock; SIMULATION = the replay engine. */
type OpsSource = "live" | "sim";

/** LIVE, unless the reader asks for SIMULATION (`?source=sim`, or `?demo=`).
 *  The console never changes to SIMULATION by itself. It used to when no bus
 *  was reporting or the feed was down for two minutes: a modelled fleet and
 *  modelled baht then replaced the real ones on a wall nobody was touching.
 *  LIVE has its own words for "connecting", "quiet" and "unreachable". */
function getInitialSource(): OpsSource {
  if (typeof window === "undefined") return "live";
  const params = new URLSearchParams(window.location.search);
  return params.has("demo") || params.get("source") === "sim" ? "sim" : "live";
}

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
}

function getInitialViewMode(): ViewMode {
  if (typeof window === "undefined") return "operations";
  const requested = new URLSearchParams(window.location.search).get("view");
  return requested === "insights" || requested === "toolkit" ? requested : "operations";
}

/** 1440×900 is the design reference; wall screens scale up, never down.
 * Width-only scaling clipped the body on common 16:9 displays because the
 * header/footer consumed more than their share of the zoomed height. */
function getOpsViewport(): { width: number; height: number } {
  if (typeof window === "undefined") return { width: 1440, height: 900 };
  return { width: window.innerWidth, height: window.innerHeight };
}

function formatClockLabel(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = Math.floor(min % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} BKK`;
}

export default function DashboardV2() {
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
  const [simDay, setSimDayState] = useState(() => getSimulationDay());
  const [state, setState] = useState(() => computeSimState());
  const [metrics, setMetrics] = useState(() => getHeadlineMetrics());
  const dailyFlights = useMemo(() => getOpsFlightSchedule(), [simDay]);
  const hourlyFlights = useMemo(() => buildFlightHourBuckets(dailyFlights), [dailyFlights]);
  const [clockState, setClockState] = useState(getClockState());

  // One-time snapshot for the streaming cells' STATIC placeholders — captured
  // once so they render correct opening values (no 0-flash) yet never change
  // across re-renders, so the 4Hz coarse setState can't re-bind/clobber the
  // text the rAF writes into these refs.
  const [initFrame] = useState(() => {
    const t = getSimulatedMinutes();
    return {
      tot: getLiveTotals(t),
      clock: formatClockLabel(t),
    };
  });

  // Imperative handle to the map's marker layer (driven per frame) + refs for
  // the streaming money/pax cells. These cells render STATIC placeholders in
  // JSX and are written ONLY by the rAF loop below — never bound to React
  // state, or the 4Hz coarse setState would clobber the live text.
  const mapRef = useRef<V2MapHandle>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const revEarnedRef = useRef<HTMLSpanElement>(null);
  const paxRef = useRef<HTMLSpanElement>(null);
  const tripsRef = useRef<HTMLSpanElement>(null);
  const kmRef = useRef<HTMLSpanElement>(null);
  const co2Ref = useRef<HTMLSpanElement>(null);
  const demandQueueRef = useRef<HTMLElement>(null);
  const missedRef = useRef<HTMLElement>(null);
  const walkedRef = useRef<HTMLElement>(null);
  const collectedRef = useRef<HTMLElement>(null);
  const couldHaveRef = useRef<HTMLElement>(null);

  // End-of-day report: opens by itself when the DAY·60s sweep freezes on
  // 24:00 (the sweep flag is armed by the button, disarmed by any scrub),
  // and on demand from the DAY REPORT button.
  const [isReportOpen, setIsReportOpen] = useState(false);

  // ── bus supply: the departures the real buses made, or the timetable ────
  // The simulation runs on the Airport line as it actually ran (latest
  // recorded day of the same weekday); TIMETABLE switches back to the
  // published PKSB schedule for comparison.
  const [measured, setMeasured] = useState<Partial<Record<number, MeasuredAirportSupply>>>({});
  const [supplyMode, setSupplyMode] = useState<"ran" | "timetable">("ran");
  useEffect(() => {
    let alive = true;
    fetch(researchPath("/api/research/period"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { days?: SlimDay[] } | null) => { if (alive && d?.days) setMeasured(measuredSupplyByDow(d.days)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    setMeasuredAirportSupply(supplyMode === "ran" ? measured : {});
    setState(computeSimState());
  }, [measured, supplyMode]);
  const ranOn = supplyMode === "ran" ? measured[simDay] ?? null : null;
  const supplyLabel = ranOn
    ? `AS RAN · ${new Date(`${ranOn.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).toUpperCase()}`
    : "TIMETABLE";
  const sweepArmedRef = useRef(false);

  // Day picker: switch the engine's active day and replay it from 05:30.
  // All engine memos are keyed on the day, so every panel re-derives; the rAF
  // loop repaints buses/money on the next frame (getSimulatedMinutes changed).
  const handleDayChange = (dow: number) => {
    setSimulationDay(dow);
    setSimulatedMinutes(SERVICE_START);
    setSimDayState(dow);
    setState(computeSimState());
    setClockState(getClockState());
  };

  // One-touch cinematic: sweep the whole service day in ~60s, then freeze.
  const handleStartDaySweep = () => {
    setIsReportOpen(false);
    sweepArmedRef.current = true;
    startDaySweep();
    setClockState(getClockState());
  };

  const arrivalsToday = dailyFlights.filter((flight) => flight.type === "arr");
  const departuresToday = dailyFlights.filter((flight) => flight.type === "dep");
  const currentHourBucket = hourlyFlights[Math.floor(state.simMinutes / 60) % 24] ?? hourlyFlights[0];
  const responsePct = state.paxWantBus > 0 ? Math.round((state.paxBoarded / state.paxWantBus) * 100) : 100;
  // Honest split: "waiting" is the queue RIGHT NOW; "walked away" is
  // cumulative abandonment. The old serviceGap (demand − boarded) summed
  // both into one fake "waiting" number.
  const serviceGap = state.paxAtAirport;
  const standbyBusesNeeded = Math.ceil(serviceGap / 25);
  const currentDemandPax = currentHourBucket?.arrivalPax ?? 0;

  // Hourly demand-supply balance rows. Memoized by the engine.
  const hourlyBalance = getHourlyBalance();
  const currentBalance = hourlyBalance[Math.floor(state.simMinutes / 60) % 24];
  const hourPeaks = getHourPeaks();

  // Schedule-derived fleet metrics — LAND routes only. Ferry vessels are
  // not buses; counting them produced "74 buses required" absurdity.
  const currentHourly = getHourlyDemandSupply()[Math.floor(state.simMinutes / 60) % 24];
  const currentSupplySeats = currentHourly?.busSeatsAvailable ?? 0;
  const currentBusDemand = currentHourly?.busDemandPax ?? 0;

  // Per-vehicle operations panel rows
  const operatorRows = getOperatorFleet();

  // Bus plan panel: which vehicle the operator is looking at. Hover sets it,
  // click pins it (hover-out no longer clears), × or clicking empty map unpins.
  const [focus, setFocus] = useState<{ id: string | null; pinned: boolean }>({ id: null, pinned: false });
  const handleFocusVehicle = (id: string | null, pinned: boolean) => {
    setFocus((prev) => {
      if (pinned) return { id, pinned: true };
      if (prev.pinned) return prev; // hover doesn't override a pin
      return { id, pinned: false };
    });
  };
  const focusedRow = focus.id ? operatorRows.find((r) => r.vehicleId === focus.id) ?? null : null;

  // Queue timeline snapshots
  const queueTimeline = getQueueTimeline();

  // Wall-screen scaling: zoom the .v2 element itself. `zoom` on the document
  // root is unreliable in current Chrome (standardized zoom ignores it),
  // which is why /ops rendered microscopic on large displays. A JS-computed
  // factor on a normal element is honored everywhere. All fonts inside the
  // Axiom block are fixed px, so zoom is the single scale mechanism.
  const [{ width, height }, setOpsViewport] = useState(getOpsViewport);
  const opsScale = Math.min(2.5, Math.max(1, Math.min(width / 1440, height / 900)));
  // Below the wall layout's working area, give the map a full-width briefing.
  const isCompact = width < 1440 || height < 880;
  useEffect(() => {
    const onResize = () => setOpsViewport(getOpsViewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const [isTelemetryModalOpen, setIsTelemetryModalOpen] = useState(false);

  // ── LIVE ⇄ SIMULATION ──────────────────────────────────────────────────
  // The tracker is polled for as long as the console is open. The week
  // archive is /api/collect/tick (a minute cron), not this screen.
  const [source, setSource] = useState(getInitialSource);
  const [live, setLive] = useState(() => getLiveFeedState());
  useEffect(() => {
    const stop = startLiveFeed();
    const refresh = () => setLive(getLiveFeedState());
    const unsubscribe = subscribeLiveFeed(refresh);
    const tick = setInterval(refresh, 1000); // "feed 6s old", "seen 40s" tick
    return () => { stop(); unsubscribe(); clearInterval(tick); };
  }, []);
  // The day's SERVICE, from the record: which trips the buses ran, how long
  // they took, what is still due. The tracker says where the buses are; this
  // says what the service did. Polled on its own, slower cadence — the record
  // does not change by the second.
  const [service, setService] = useState(() => getLiveServiceState());
  useEffect(() => {
    const stop = startLiveService();
    const refresh = () => setService(getLiveServiceState());
    const unsubscribe = subscribeLiveService(refresh);
    return () => { stop(); unsubscribe(); };
  }, []);
  const liveAvailable = live.summary.busesReporting > 0 && live.feedAgeSec !== null && live.feedAgeSec < 120;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const liveSummary = live.summary;
  // The day's record: the trips the buses ran, counted for the whole fleet and
  // for the airport line on its own. Null until the record answers, and the
  // wall says "observed since" instead of claiming a day it has not seen.
  const recordTrips = service.day ? service.day.lines.reduce((sum, l) => sum + l.trips.length, 0) : null;
  const recordAirportTrips = service.day
    ? service.day.lines.find((l) => l.routeId === "rawai-airport")?.trips.length ?? 0
    : 0;
  const recordKm = service.day?.fleet?.date === service.day?.date ? service.day?.fleet?.km ?? null : null;
  const recordDate = service.day?.date;
  const currentServiceDate = bangkokServiceDate(Date.now());
  const recordStatus = recordDate === currentServiceDate ? service.status : "offline";
  const recordLabel = recordStatus === "live" ? "today’s tracker record" : `last tracker record · ${recordDate}`;
  const serviceBasis = recordDate
    ? recordLabel
    : service.status === "idle" ? "reading tracker record" : "tracker record unavailable";
  const supplyBasis = source === "live"
    ? getLiveAirportSupply()
      ? recordStatus === "live" ? "recorded departures + still due" : `last recorded departures · ${recordDate}`
      : "published timetable · live record unavailable"
    : undefined;
  // The current browser window may have an observed zero. A browser that
  // has not observed any service yet has no number, not a zero-trip day.
  const observedSince = liveSummary.observedSinceMin;
  const observedTrips = recordTrips ?? (observedSince !== null ? liveSummary.tripsCompleted : null);
  const observedKm = recordKm ?? (observedSince !== null ? liveSummary.kmDriven : null);
  const observedBasis = observedSince !== null ? `GPS since ${hhmm(observedSince)}` : "no record";
  const tripBasis = recordTrips !== null ? recordLabel : observedBasis;
  const kmBasis = recordKm !== null ? recordLabel : observedBasis;

  const chooseSource = (next: OpsSource) => {
    setSource(next);
    const url = new URL(window.location.href);
    url.searchParams.set("source", next);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  };

  // LIVE runs the demand model on the real Bangkok clock and today's weekday,
  // so the flight board, equation and balance chart describe THIS hour while
  // the map shows real buses. Leaving LIVE hands the replay clock back.
  useEffect(() => {
    if (source !== "live") return;
    const dow = bangkokDow(Date.now());
    setSimulationDay(dow);
    setSimDayState(dow);
    setClockOverride(() => getBangkokNowFractionalMinutes());
    setState(computeSimState());
    return () => {
      setClockOverride(null);
      resetClockAnchor();
      setState(computeSimState());
      setClockState(getClockState());
    };
  }, [source]);

  // Any "replay this hour" click (hour tables, balance chart, flight board)
  // made while LIVE switches to SIMULATION at that hour. It is not written to
  // the address: one stray click must not keep a wall on SIMULATION after a reload.
  useEffect(() => {
    const onScrub = () => {
      if (sourceRef.current === "live") setSource("sim");
    };
    window.addEventListener("pksb:scrub-to-hour", onScrub);
    return () => window.removeEventListener("pksb:scrub-to-hour", onScrub);
  }, []);

  const handleViewModeChange = (next: Exclude<ViewMode, "live">) => {
    setViewMode(next);
    const url = new URL(window.location.href);
    if (next === "operations") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  };

  // ── The heartbeat: rAF loop + failsafe, two cadences ───────────────────
  // Per frame (~60fps): read the continuous clock ONCE, then drive the two
  // must-be-smooth surfaces imperatively from that single minute — the map
  // markers (road-snapped, no teleport) and the money/pax refs (smooth climb,
  // no 1.2s Counter lag). Buses and money share the one cached minute so they
  // can never desync. Coarse work (the analytic panels) is gated to ~4Hz
  // inside the same loop — they only change on hour/flight boundaries.
  //
  // A coarse setInterval failsafe runs alongside rAF and only does real work
  // if rAF hasn't ticked in >150ms — a live wall display must never silently
  // freeze if rAF is throttled (occluded window, embedded/kiosk browser
  // quirks). Zero overhead when rAF is healthy (the common case).
  useEffect(() => {
    let raf = 0;
    let lastFrameT = -1;
    let lastCoarseMs = 0;
    let lastFrameMs = 0;
    let stopped = false;

    const writeFrame = (t: number) => {
      if (sourceRef.current === "live") {
        // Real buses, tweened between tracker fixes. The live money cells are
        // React-bound (they change per trip, not per frame).
        mapRef.current?.syncNow(getLiveMapVehicles());
        if (clockRef.current) clockRef.current.textContent = formatClockLabel(t);
        return;
      }
      const totals = getLiveTotals(t);
      const vehicles = getMapVehicles(t);
      mapRef.current?.syncNow(vehicles);

      if (clockRef.current) clockRef.current.textContent = formatClockLabel(t);

      if (revEarnedRef.current) revEarnedRef.current.textContent = `฿${totals.revenueThb.toLocaleString()}`;
      if (missedRef.current) missedRef.current.textContent = `฿${totals.lostRevenueThb.toLocaleString()}`;
      if (walkedRef.current) walkedRef.current.textContent = totals.paxAbandoned.toLocaleString();
      if (paxRef.current) paxRef.current.textContent = totals.paxDelivered.toLocaleString();
      if (tripsRef.current) tripsRef.current.textContent = totals.tripsCompleted.toLocaleString();
      if (kmRef.current) kmRef.current.textContent = totals.kmDriven.toLocaleString();
      if (co2Ref.current) co2Ref.current.textContent = totals.co2SavedKg.toLocaleString();
      if (demandQueueRef.current) demandQueueRef.current.textContent = totals.waiting.toLocaleString();
      // wanted = boarded + not served + waiting, all from one atMinute().
      if (collectedRef.current) collectedRef.current.textContent = totals.paxBoarded.toLocaleString();
      if (couldHaveRef.current) couldHaveRef.current.textContent = totals.paxWantBus.toLocaleString();
    };

    const runFrame = () => {
      lastFrameMs = performance.now();
      const t = getSimulatedMinutes(); // the single mutate-and-advance per frame
      if (t !== lastFrameT) {
        lastFrameT = t;
        writeFrame(t);
        // The DAY·60s sweep clamps + pauses on DAY_TARGET_END; that freeze is
        // the cue for the debrief. Scrubbing/speed changes clear runOnce in
        // the engine, so a manual pause elsewhere never triggers it.
        if (sweepArmedRef.current) {
          const clock = getClockState();
          if (clock.speed !== DAY_SPEED) {
            sweepArmedRef.current = false; // a manual speed/scrub left the sweep
          } else if (t >= DAY_TARGET_END - 0.01 && clock.mode === "paused") {
            sweepArmedRef.current = false;
            setIsReportOpen(true);
          }
        }
        if (lastFrameMs - lastCoarseMs >= 250) {
          lastCoarseMs = lastFrameMs;
          setState(computeSimState());
          setMetrics(getHeadlineMetrics());
          setClockState(getClockState());
        }
      }
    };

    const tick = () => {
      if (stopped) return;
      runFrame();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const heartbeat = setInterval(() => {
      if (stopped) return;
      if (performance.now() - lastFrameMs > 150) runFrame();
    }, 150);

    // A backgrounded tab pauses rAF; on return, re-anchor the clock so it does
    // not leap by hidden-duration × speed (which would teleport every bus once).
    const onVisible = () => {
      if (document.visibilityState === "visible") resetClockAnchor();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return (
    <div className={`v2 v2--${viewMode}${isCompact && (viewMode === "operations" || viewMode === "live") ? " v2--compact-ops" : ""}`} style={{ zoom: opsScale }} data-source={source}>
      {/* Actionable Intelligence Banner — numbers from the engine, not vibes */}
      {source === "sim" && serviceGap > 25 && viewMode !== "operations" && viewMode !== "live" && (
        <div className="v2-alert-banner">
          <span className="v2-alert-banner__icon">⚠</span>
          <div className="v2-alert-banner__content">
            <strong>Model: {serviceGap.toLocaleString()} riders waiting at the airport curb.</strong>
            <span>At 25 seats each, test {standbyBusesNeeded} extra departures to clear that queue.</span>
          </div>
        </div>
      )}

      <header className="v2-header">
        <div className="v2-header__brand">
          <span className="v2-header__eyebrow">
            <span className="v2-header__eyebrow-full">Investor &amp; Ops Console</span>
            <span className="v2-header__eyebrow-compact">Investor Ops</span>
          </span>
          <h1>Phuket Smart Bus</h1>
          <span className="v2-header__sub">Fund the right hour · cut SOVs · bank avoided CO₂ as evidence</span>
        </div>
        <div className="v2-header__story">
          <span className="v2-header__story-label">Right now</span>
          <strong className="v2-header__story-value">
            {currentDemandPax.toLocaleString()} arriving pax this hour
          </strong>
          <span className="v2-header__story-detail">
            {currentBalance
              ? <>Bus pool {currentBalance.busEligiblePax} · seats {currentBalance.busSeats} · <span className={`v2-header__story-status v2-header__story-status--${currentBalance.status}`}>
                  {currentBalance.status.toUpperCase()}
                  {currentBalance.gapPax !== 0 && (currentBalance.gapPax > 0 ? ` −${currentBalance.gapPax}` : ` +${-currentBalance.gapPax}`)}
                </span>
              </>
              : `${state.paxAtAirport} waiting · ${responsePct}% capture`}
          </span>
          {hourPeaks.worstShortfallHour != null && hourPeaks.worstShortfallGap > 0 && (
            <span className="v2-header__story-detail">
              Peak shortfall {hourPeaks.worstShortfallGap} pax @ {String(hourPeaks.worstShortfallHour).padStart(2, "0")}:00
            </span>
          )}
        </div>
        <nav className="v2-mode-toggle" aria-label="Dashboard views" role="tablist">
          <button
            className={`v2-mode-btn ${viewMode === 'operations' || viewMode === 'live' ? 'is-active' : ''}`}
            onClick={() => handleViewModeChange('operations')}
            role="tab"
            aria-selected={viewMode === 'operations' || viewMode === 'live'}
          >OPS</button>
          <button
            className={`v2-mode-btn ${viewMode === 'insights' ? 'is-active' : ''}`}
            onClick={() => handleViewModeChange('insights')}
            role="tab"
            aria-selected={viewMode === 'insights'}
          >INSIGHTS</button>
          <button
            className={`v2-mode-btn ${viewMode === 'toolkit' ? 'is-active' : ''}`}
            onClick={() => handleViewModeChange('toolkit')}
            role="tab"
            aria-selected={viewMode === 'toolkit'}
          >TOOLKIT</button>
        </nav>
        {/* One clock, one state — the audit's §4D. Day + time + speed + play/pause
            in a single chip. No more four-row decode; one read, one truth. */}
        <div className="v2-header__clock" role="status" aria-live="off">
          <span className="v2-header__live" aria-hidden="true" />
          <span className="v2-header__day">{getDayInfo().label}</span>
          <span className="v2-header__sep" aria-hidden="true">·</span>
          <span className="v2-header__time" ref={clockRef}>{initFrame.clock}</span>
          <span className="v2-header__sep" aria-hidden="true">·</span>
          <span className="v2-header__speed">
            {source === "live" ? "REAL TIME" : `${clockState.speed}× ${clockState.mode === 'playing' ? '▶' : '⏸'}`}
          </span>
        </div>

        {/* Data source: real PKSB buses on the real clock, or the replay. */}
        <div className="v2-source" role="group" aria-label="Data source">
          <button
            type="button"
            className={`v2-source__btn v2-source__btn--live ${source === "live" ? "is-active" : ""} ${liveAvailable ? "is-available" : ""}`}
            aria-pressed={source === "live"}
            onClick={() => chooseSource("live")}
            title="Phuket Smart Bus tracker positions and service records when available. Demand and fares are estimates."
          >
            <span className="v2-telemetry-dot" aria-hidden="true" />
            LIVE{liveSummary.busesReporting > 0 ? ` · ${liveSummary.busesReporting}` : ""}
          </button>
          <button
            type="button"
            className={`v2-source__btn ${source === "sim" ? "is-active" : ""}`}
            aria-pressed={source === "sim"}
            onClick={() => chooseSource("sim")}
            title="Replay any day from the timetable + flight demand model"
          >
            {viewMode === "insights" ? "Replay" : "SIMULATION"}
          </button>
          {/* Deep link to the dedicated Fleet Detail screen — every data point
              per real bus (raw GPS, pax counter, odometer, day ledger). Always
              visible (works in SIM too — the day ledger survives either way). */}
          <a
            className="v2-source__btn v2-source__btn--fleet"
            href={appPath("/fleet")}
            title="Every data point the live tracker sent, per real bus"
          >
            FLEET
          </a>
          {/* Deep link to the Real-Bus Study screen — daily/weekly/monthly
              aggregates of the KV archive, side-by-side with modelled boarders
              from the flight schedule. */}
          <a
            className="v2-source__btn v2-source__btn--fleet"
            href={appPath("/study")}
            title="Patient, consistent, true numbers from the live tracker"
          >
            STUDY
          </a>
          {/* Capacity command — the single-screen dispatcher view. Live
              operation + live gap + live recommendation, one number per
              decision. */}
          <a
            className="v2-source__btn v2-source__btn--fleet"
            href={appPath("/capacity")}
            title="Capacity by direction — tracker evidence and a published-timetable scenario"
          >
            CAPACITY
          </a>
        </div>

        {source === "live" ? (
          <LiveFeedBar
            status={live.status}
            detail={live.detail}
            feedAgeSec={live.feedAgeSec}
            busesReporting={liveSummary.busesReporting}
            observedSinceMin={liveSummary.observedSinceMin}
            countersOnline={liveSummary.paxOnBoardNow !== null}
            serviceBasis={serviceBasis}
            onOpenDevices={() => setIsTelemetryModalOpen(true)}
          />
        ) : (
          <SimulationControls
            compact={isCompact && (viewMode === "operations" || viewMode === "live")}
            clockState={clockState}
            onClockStateChange={setClockState}
            simDay={simDay}
            onDayChange={handleDayChange}
            onStartDaySweep={handleStartDaySweep}
            onOpenDayReport={() => setIsReportOpen(true)}
            supplyLabel={Object.keys(measured).length ? supplyLabel : null}
            supplyTitle={ranOn
              ? `Airport line runs the ${ranOn.southbound.length} departures from the airport and ${ranOn.northbound.length} trips to it that the trackers recorded on ${ranOn.date} (complete trips only; the published timetable has 20 each way). Click for the timetable.`
              : "Airport line runs the published PKSB timetable. Click for the departures the real buses made."}
            onToggleSupply={() => setSupplyMode((m) => (m === "ran" ? "timetable" : "ran"))}
          />
        )}
      </header>

      {viewMode === 'toolkit' ? (
        // TOOLKIT view — the research this console was built to serve
        <ToolkitPanel
          clockLabel={state.clockLabel}
          flightsLanded={state.landedFlights.length}
          arrivingPax={state.totalArrPax}
          likelyRiders={state.paxWantBus}
          boarded={state.paxBoarded}
          waiting={state.paxAtAirport}
          walkedAway={state.paxAbandoned}
          revenueThb={state.revenueThb}
          missedThb={state.lostRevenueThb}
          movingBuses={metrics.fleet.movingBuses}
          onOpenSystem={() => handleViewModeChange('operations')}
        />
      ) : viewMode === 'insights' ? (
        // INSIGHTS view — one-screen bridge from toolkit evidence to decision
        <main className="v2-body v2-body--insights">
          <InsightsSummaryPanel
            rows={hourlyBalance}
            points={queueTimeline}
            currentWaiting={state.paxAtAirport}
            expandNotes={width >= 1200}
          />
          <section className="v2-insights-main">
            <InsightsTimeline points={queueTimeline} simMinutes={state.simMinutes} />
            <HourlyBalanceChart rows={hourlyBalance} simMinutes={state.simMinutes} mode="priority" supplyBasis={supplyBasis} />
          </section>
        </main>
      ) : isCompact ? (
        <OpsBriefing
          mapRef={mapRef}
          waiting={state.paxAtAirport}
          movingBuses={metrics.fleet.movingBuses}
          boarded={state.paxBoarded}
          abandoned={state.paxAbandoned}
          earnedThb={state.revenueThb}
          lostThb={state.lostRevenueThb}
          currentDemandPax={currentDemandPax}
          currentBusDemand={currentBusDemand}
          currentSupplySeats={currentSupplySeats}
          hourNow={hourlyBalance.find((row) => row.hour === Math.floor(state.simMinutes / 60) % 24)}
          nextDeparture={state.nextDeparture}
          hourlyBalance={hourlyBalance}
          service={source === "live" ? service.service ?? null : null}
          serviceStatus={recordDate ? recordStatus : service.status}
          live={source === "live" ? {
            gps: liveAvailable && live.status === "live" ? "current" : liveSummary.busesReporting > 0 ? "last-seen" : "unavailable",
            feedStatus: live.status,
            busesMoving: liveSummary.busesMoving,
            trips: observedTrips,
            tripBasis,
            km: observedKm,
            kmBasis,
            supplyBasis,
            riders: liveSummary.riders,
            ridersCounted: liveSummary.ridersCounted,
            fareThb: liveSummary.fareThb,
          } : null}
        />
      ) : (
        // OPERATIONS view — one decision rail, one geographic truth
        <main className="v2-body v2-body--operations">
          <section className="v2-map" aria-label="Fleet map">
            <div className="v2-map__stage">
              <V2LiveMap
                ref={mapRef}
                live={source === "live"}
                onFocusVehicle={handleFocusVehicle}
                focusedVehicleId={focus.id}
                onOpenTelemetryModal={() => setIsTelemetryModalOpen(true)}
              />
              <BusPlanPanel
                row={focusedRow}
                pinned={focus.pinned}
                onClose={() => setFocus({ id: null, pinned: false })}
              />
            </div>
            <div className="v2-map__overlay">
              {source === "live"
                ? <span className="v2-map__stat">{liveSummary.busesReporting} live · {liveSummary.busesMoving} moving</span>
                : <span className="v2-map__stat"><Counter value={operatorRows.length} /> PKSB buses out · <Counter value={operatorRows.filter((r) => r.status === "MOVING").length} /> on a trip and moving</span>}
              {state.nextDeparture !== null && (
                <span className="v2-map__next">Next departure: {state.nextDeparture} min</span>
              )}
            </div>
          </section>

          <aside className="v2-side-rail">
            {/* Distinct keys: the SIMULATION cells are ref-written per frame, so
                React must never reuse those DOM nodes for LIVE (it would update
                text nodes the rAF loop already replaced and freeze stale ฿). */}
            <div className="v2-side-rail__first">
            {source === "live" ? (
              <div className="v2-side-rail__story" key="story-live">
                <div className="v2-side-rail__story-card">
                  <span className="v2-side-rail__story-label">Buses reporting</span>
                  <strong className="v2-side-rail__story-value">{liveSummary.busesReporting.toLocaleString()}</strong>
                  <span className="v2-side-rail__story-detail">
                    {liveSummary.busesOnLine} on a line · {liveSummary.busesMoving} moving
                    {liveSummary.paxOnBoardNow !== null ? ` · ${liveSummary.paxOnBoardNow} on board now` : ""}
                  </span>
                </div>
                <div className="v2-side-rail__story-card">
                  <span className="v2-side-rail__story-label">{recordTrips === null ? "Trips observed" : `Trips · ${recordLabel}`}</span>
                  <strong className="v2-side-rail__story-value">
                    {observedTrips?.toLocaleString() ?? "—"}
                  </strong>
                  <span className="v2-side-rail__story-detail">
                    {recordTrips === null
                      ? observedSince === null ? "No service record available yet" : `GPS since ${hhmm(observedSince)} · ${liveSummary.kmDriven.toLocaleString()} km`
                      : `${recordAirportTrips} airport line · ${recordTrips - recordAirportTrips} other lines`}
                  </span>
                </div>
                <div className="v2-side-rail__story-card v2-side-rail__story-card--earned">
                  <span className="v2-side-rail__story-label">Riders today</span>
                  <strong className="v2-side-rail__story-value">{liveSummary.riders > 0 ? liveSummary.riders.toLocaleString() : "—"}</strong>
                  <span className="v2-side-rail__story-detail">
                    {liveSummary.riders > 0
                      ? `${liveSummary.ridersCounted.toLocaleString()} counted · ${(liveSummary.riders - liveSummary.ridersCounted).toLocaleString()} modelled`
                      : "not measured — passenger counters read 0"}
                  </span>
                </div>
                <div className="v2-side-rail__story-card v2-side-rail__story-card--earned">
                  <span className="v2-side-rail__story-label">Fares today</span>
                  <strong className="v2-side-rail__story-value">{liveSummary.riders > 0 ? `฿${liveSummary.fareThb.toLocaleString()}` : "—"}</strong>
                  <span className="v2-side-rail__story-detail">{liveSummary.riders > 0 ? "riders × fare" : "unknown until counters report"}</span>
                </div>
              </div>
            ) : (
              <div className="v2-side-rail__story v2-side-rail__story--hero v2-headline" key="story-sim">
                <span className="v2-headline__label">Missed today · modelled</span>
                <strong className="v2-headline__value" ref={missedRef}>฿{initFrame.tot.lostRevenueThb.toLocaleString()}</strong>
                <span className="v2-headline__why">fares missed in the model · ฿100 each</span>
                <p className="v2-headline__sum">
                  <span><b ref={couldHaveRef}>{initFrame.tot.paxWantBus.toLocaleString()}</b> wanted</span>
                  <span>= <b ref={collectedRef}>{initFrame.tot.paxBoarded.toLocaleString()}</b> boarded</span>
                  <span>+ <b ref={walkedRef}>{initFrame.tot.paxAbandoned.toLocaleString()}</b> not served</span>
                  <span>+ <b ref={demandQueueRef}>{initFrame.tot.waiting.toLocaleString()}</b> waiting</span>
                </p>
                {serviceGap > 25 && (
                  <p className="v2-headline__queue">
                    Model: test {standbyBusesNeeded} standby {standbyBusesNeeded === 1 ? "bus" : "buses"} at 25 seats each. Verify the queue before dispatch.
                  </p>
                )}
              </div>
            )}

            {/* The first screen of the rail: three answers — how much did we
                lose, what do we do now, which bus is it — and the fleet table
                takes whatever height is left so it always reaches the fold.
                Everything after it scrolls in its own region.
                The hour-by-hour analysis used to sit BETWEEN the headline and
                the fleet table, which put 1,652px of content in a 527px rail
                and the fleet table 1,482px below the fold. */}
              <OperatingEquation
                rows={hourlyBalance}
                simMinutes={state.simMinutes}
                flights={dailyFlights}
                supplyBasis={supplyBasis}
              />
              <details className="v2-flight-disclosure">
                <summary>Flight timeline · modelled schedule</summary>
                <FlightTimeline flights={dailyFlights} simMinutes={state.simMinutes} />
              </details>
              {source === "live" && (
                <LiveServiceBlock service={service.service ?? null} status={recordDate ? recordStatus : service.status} error={service.error} />
              )}
              {source === "live"
                ? <LiveFleetPanel summary={liveSummary} status={live.status} detail={live.detail} />
                : <OperatorFleetPanel rows={operatorRows} waitingAtCurb={state.paxAtAirport} nextDepartureMin={state.nextDeparture} />}
            </div>
            <div className="v2-side-rail__rest">
              <PhuketConditionsStrip />
              <HourAnalysis rows={hourlyBalance} simMinutes={state.simMinutes} flights={dailyFlights} />
            </div>
          </aside>

        </main>
      )}

      <footer className="v2-footer">
        {source === "live" ? (
        // LIVE accumulator: observed supply (buses, trips, km) and estimated
        // money. No "walked away" cell — GPS can't see who didn't board.
        <div className="v2-accum" key="accum-live">
          <div className="v2-accum__item">
            <span className="v2-accum__val">{liveSummary.busesReporting}</span>
            <span className="v2-accum__label">Buses Reporting</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val">{observedTrips?.toLocaleString() ?? "—"}</span>
            <span className="v2-accum__label">Trips · {tripBasis}</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val">{observedKm?.toLocaleString() ?? "—"}</span>
            <span className="v2-accum__label">Km · {kmBasis}</span>
          </div>
          <div className="v2-accum__item v2-accum__item--accent">
            <span className="v2-accum__val">{liveSummary.riders > 0 ? liveSummary.riders.toLocaleString() : "—"}</span>
            <span className="v2-accum__label">{liveSummary.riders === 0 ? "Riders · not measured" : liveSummary.ridersCounted === liveSummary.riders ? "Riders · counted" : "Riders · partly modelled"}</span>
          </div>
          <div className="v2-accum__item v2-accum__item--accent">
            <span className="v2-accum__val">{liveSummary.riders > 0 ? `฿${liveSummary.fareThb.toLocaleString()}` : "—"}</span>
            <span className="v2-accum__label">Fares · riders × ฿100{liveSummary.observedSinceMin !== null ? ` · since ${hhmm(liveSummary.observedSinceMin)}` : ""}</span>
          </div>
          <div className="v2-accum__item v2-accum__item--green">
            {/* CO₂ is riders × km × a factor. With no rider measured it is unknown, not zero. */}
            <span className="v2-accum__val">{liveSummary.riders > 0 ? `${liveSummary.co2SavedKg.toLocaleString()} kg` : "—"}</span>
            <span className="v2-accum__label">{liveSummary.riders > 0 ? "CO₂ · estimated vs taxi" : "CO₂ · needs riders"}</span>
          </div>
        </div>
        ) : (
        <>
        {/* Accumulator bar. The streaming cells (trips/km/pax/money/CO₂) render
            STATIC opening placeholders and are ref-written by the rAF loop each
            frame — never re-bound to React state, so the 4Hz coarse re-render
            can't clobber the buttery live numbers. Buses Now / Avg Load stay
            React-bound (they change slowly, coarse cadence is imperceptible). */}
        <div className="v2-accum" key="accum-sim">
          <div className="v2-accum__item">
            <span className="v2-accum__val"><Counter value={operatorRows.length} /></span>
            <span className="v2-accum__label">PKSB buses out</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val" ref={tripsRef}>{initFrame.tot.tripsCompleted.toLocaleString()}</span>
            <span className="v2-accum__label">Trips done · airport line</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val" ref={kmRef}>{initFrame.tot.kmDriven.toLocaleString()}</span>
            <span className="v2-accum__label">Bus-km · airport line</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val" ref={paxRef}>{initFrame.tot.paxDelivered.toLocaleString()}</span>
            <span className="v2-accum__label">Riders delivered</span>
          </div>
          <div className="v2-accum__item v2-accum__item--accent">
            <span className="v2-accum__val" ref={revEarnedRef}>฿{initFrame.tot.revenueThb.toLocaleString()}</span>
            <span className="v2-accum__label">Fares · delivered × ฿100</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val"><span ref={co2Ref}>{initFrame.tot.co2SavedKg.toLocaleString()}</span> kg</span>
            <span className="v2-accum__label">CO₂ saved vs taxi</span>
          </div>
          <div className="v2-accum__item">
            <span className="v2-accum__val">{metrics.now.avgLoadPct}%</span>
            <span className="v2-accum__label">Avg load · airport line</span>
          </div>
        </div>
        </>
        )}
      </footer>

      <TelemetryStatusModal
        isOpen={isTelemetryModalOpen}
        onClose={() => setIsTelemetryModalOpen(false)}
      />
      <DayReportModal
        isOpen={isReportOpen}
        simDay={simDay}
        onClose={() => setIsReportOpen(false)}
        onReplay={handleStartDaySweep}
      />
    </div>
  );
}
