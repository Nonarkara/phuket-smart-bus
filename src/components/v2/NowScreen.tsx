import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { LiveFeedStatus, LiveOpsSummary, LiveVehicleRow } from "../../engine/liveOps";
import type { AirportService } from "../../engine/liveService";
import { FARE_THB } from "../../engine/demandSupplyEngine";
import type { HourlyBalance } from "../../engine/v2OpsPanel";
import { airportVerdict, longestWait, flightGapIn, flightGapShort, hourAdvice, unseenDepartures, type RecordStatus } from "../../engine/nowReadout";
import type { BusRun } from "../../engine/dayLines";
import { usePhuketWeather } from "../../engine/weatherFeed";
import { recordNotice, useRecordHealth } from "../../engine/collectorHealthFeed";
import { floodReading } from "../../../shared/weather";
import { appPath } from "../../lib/paths";
import { ROUTE_SHORT, seen } from "./LiveFleetPanel";
import { MainNav, systemName } from "./MainNav";
import { isDrawn, NowDrawing, tallLayout, wideLayout, type DrawnBus, type DrawnWait } from "./NowDrawing";
import { toKm, toPage } from "../passenger/view";
import { BusShape } from "../passenger/IslandMap";
import { Sheet } from "../passenger/Sheet";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-600.css";
import { flightDataGapHours } from "../../engine/opsFlightSchedule";
import { twoFigures } from "../../engine/missedToday";
import "./now.css";

/** What the live tiles read. Everything here is measured, or says it is not. */
export type NowLive = {
  feed: LiveFeedStatus;
  summary: LiveOpsSummary;
  service: AirportService | null;
  record: RecordStatus;
  trips: number | null;
  tripBasis: string;
  km: number | null;
  kmBasis: string;
  /** Modelled riders nobody carried so far, and which buses they were weighed against. Null before the day has any. */
  missed: { riders: number; against: string } | null;
};

/** The replay's opening values. The heartbeat writes the refs every frame after that. */
export type NowReplay = {
  opening: { missed: string; wanted: string; boarded: string; notServed: string; waiting: string; delivered: string; fares: string; trips: string; km: string; co2: string };
  refs: Record<"missed" | "wanted" | "boarded" | "notServed" | "waiting", RefObject<HTMLElement | null>> &
    Record<"delivered" | "fares" | "trips" | "km" | "co2", RefObject<HTMLElement | null>>;
  busesOut: number;
};

type Props = {
  /** The size of the first screen, in the page's own pixels. */
  width: number;
  height: number;
  dateLabel: ReactNode;
  clock: ReactNode;
  /** Minute of the service day. */
  minute: number;
  /** The day's runs; null while there are none to show. */
  runs: readonly BusRun[] | null;
  /** The last try to read them got no answer. */
  runsFailed?: boolean;
  /** Minute of the last good read, when that is no longer recent. */
  runsUpTo?: number | null;
  buses: readonly DrawnBus[];
  focusedId: string | null;
  onBus: (id: string) => void;
  onBackground: () => void;
  /** The card of the bus the reader picked. */
  busCard: ReactNode;
  streetMap: ReactNode;
  hour: HourlyBalance | undefined;
  live: NowLive | null;
  replay: NowReplay | null;
  replayControls: ReactNode;
  /** The evidence under the first screen. */
  children: ReactNode;
};

const people = (n: number) => n.toLocaleString();

/** Which bus shape means what, with how many of each are on the drawing. */
function MarkerKey({ buses, beyond }: { buses: readonly DrawnBus[]; beyond: number }) {
  const moving = buses.filter((b) => b.moving).length;
  return (
    <p className="nb-key">
      <span><svg width="26" height="14" aria-hidden="true"><g transform="translate(13 7)"><BusShape moving /></g></svg>{moving} moving</span>
      <span><svg width="26" height="14" aria-hidden="true"><g transform="translate(13 7)"><BusShape moving={false} /></g></svg>{buses.length - moving} standing</span>
      {beyond > 0 && <span className="nb-quiet">{beyond} more elsewhere</span>}
    </p>
  );
}

/** The modelled hour, always with the word "estimate" and a way to its working. */
function HourLine({ hour }: { hour: HourlyBalance | undefined }) {
  if (!hour) return null;
  return (
    <p className="nb-hour">
      <a href="#seats-by-hour">{hourAdvice(hour.busesToAdd, hour.hour)}</a>
      <span>{people(hour.busEligiblePax + hour.outEligiblePax)} riders for {people(hour.busSeats + hour.outSeats)} seats</span>
    </p>
  );
}

function LiveEnd({ live, side }: { live: NowLive; side: "southbound" | "northbound" }) {
  const from = side === "southbound" ? "from the airport" : "from Rawai";
  const verdict = airportVerdict(live.service, live.record);
  const rhythm = verdict.rhythms.find((r) => r.key === side);
  if (!rhythm || !live.service) {
    return (
      <>
        <strong className="nb-figure is-word is-unknown">Unknown</strong>
        <p>when a bus last left <b>{from}</b></p>
      </>
    );
  }
  // With the last bus gone, the day's own figure is the useful one.
  const wait = rhythm.figure === "Done" ? longestWait(live.service[side].departed) : null;
  if (wait) {
    return (
      <>
        <strong className="nb-figure is-long">{wait.min}</strong>
        <p>min was the longest wait today <b>{from}</b></p>
        <p className="nb-quiet">{clockOf(wait.fromMin)} to {clockOf(wait.toMin)}</p>
        <p className="nb-quiet">No more buses due</p>
      </>
    );
  }
  return (
    <>
      <strong className={`nb-figure ${/^\d+$/.test(rhythm.figure) ? "" : "is-word"} ${rhythm.long ? "is-long" : ""}`}>{rhythm.figure}</strong>
      <p>{rhythm.detail} <b>{from}</b></p>
      {rhythm.usual && <p className={rhythm.long ? "nb-warn" : "nb-quiet"}>{rhythm.usual}</p>}
    </>
  );
}

/** What the day's record holds for one end of the line. Nothing without a record. */
function LiveEndDay({ live, side }: { live: NowLive; side: "southbound" | "northbound" }) {
  if (!live.service || live.record !== "live") return null;
  const unseen = unseenDepartures(live.service, live.record).rows.find((r) => r.side === side);
  const dir = live.service[side];
  const wait = dir.nextPublishedMin === null ? null : longestWait(dir.departed);
  return (
    <>
      {wait && (
        <>
          <p>Longest wait today</p>
          <p><b className="nb-warn">{wait.min} min</b>, {clockOf(wait.fromMin)} to {clockOf(wait.toMin)}</p>
        </>
      )}
      <p><b>{dir.departed.length} left today</b></p>
      {dir.stillDue > 0 && <p className="nb-quiet">{dir.stillDue} still due</p>}
      {unseen && (
        <>
          <p><a href="#airport-record">Not seen leaving</a></p>
          <p className="nb-warn"><b>{unseen.times.join(", ")}</b>{unseen.more > 0 && ` and ${unseen.more} more`}</p>
        </>
      )}
    </>
  );
}

/** Riders nobody carried so far today. GPS cannot see them, so this is the model's day run against the buses recorded. */
function MissedToday({ missed }: { missed: NonNullable<NowLive["missed"]> }) {
  return (
    <p className="nb-missed">
      <a href="#seats-by-hour"><b>{people(twoFigures(missed.riders))}</b> riders missed so far today</a>
      <span className="nb-quiet">by estimate, against {missed.against}. {flightDataGapHours().arr.length > 0 && "Some hours have no flight data."}</span>
    </p>
  );
}

function LiveFacts({ live }: { live: NowLive }) {
  const { summary, feed } = live;
  const flood = floodReading(usePhuketWeather(), Date.now());
  const tracked = feed === "live" || feed === "quiet";
  // Counted riders only. The ledger also carries modelled ones, and those are
  // never shown as measured.
  const riders = summary.ridersCounted;
  return (
    <>
      <p>
        <a href="#every-bus">
          {tracked ? `${summary.busesReporting} of ${summary.rows.length} buses heard` : feed === "connecting" ? "Connecting to the trackers" : "Bus trackers are not answering"}
        </a>
      </p>
      <p className="nb-quiet">
        {riders > 0 ? `${people(riders)} riders counted` : tracked ? "Riders: no counter" : "Riders: unknown"}
      </p>
      <p><a href="#conditions">Flood: {flood.headline.toLowerCase()}</a></p>
      {flood.state === "old" && flood.readAt && <p className="nb-quiet">rain gauges last read {flood.readAt}</p>}
    </>
  );
}

function ReplayMissed({ replay }: { replay: NowReplay }) {
  return (
    <>
      <strong className="nb-figure is-money" ref={replay.refs.missed}>{replay.opening.missed}</strong>
      <p>in fares missed so far, <b><a href="#seats-by-hour">by estimate</a></b></p>
      <p className="nb-quiet"><a href="#seats-by-hour">{flightGapShort()}</a></p>
    </>
  );
}

function ReplayHour({ hour }: { hour: HourlyBalance | undefined }) {
  if (!hour) return null;
  const n = hour.busesToAdd;
  const gap = flightGapIn(hour.hour);
  const noEstimate = gap !== null && n === 0;
  return (
    <>
      <strong className={`nb-figure ${n > 0 && !noEstimate ? "" : "is-word"}`}>{noEstimate ? "No data" : n > 0 ? n : "Enough"}</strong>
      <p>
        {noEstimate
          ? `no flight data for ${gap} this hour, `
          : n > 0 ? `${n === 1 ? "trip" : "trips"} short this hour, ` : "seats this hour, "}
        <b>{noEstimate ? "no estimate" : "by estimate"}</b>
      </p>
      <p className="nb-working"><a href="#seats-by-hour">{people(hour.busEligiblePax + hour.outEligiblePax)} riders for {people(hour.busSeats + hour.outSeats)} seats</a></p>
    </>
  );
}

function ReplayRiders({ replay }: { replay: NowReplay }) {
  const { opening: o, refs: r } = replay;
  return (
    <>
    <p className="nb-quiet">Riders, by estimate</p>
    <dl className="nb-sum">
      <div><dd ref={r.wanted}>{o.wanted}</dd><dt>wanted a bus</dt></div>
      <div><dd ref={r.boarded}>{o.boarded}</dd><dt>boarded</dt></div>
      <div><dd ref={r.notServed}>{o.notServed}</dd><dt>not served</dt></div>
      <div><dd ref={r.waiting}>{o.waiting}</dd><dt>waiting now</dt></div>
    </dl>
    </>
  );
}

function ReplayDone({ replay }: { replay: NowReplay }) {
  const { opening: o, refs: r } = replay;
  return (
    <>
    <p className="nb-quiet">Service, by estimate</p>
    <dl className="nb-sum">
      <div><dd ref={r.trips}>{o.trips}</dd><dt>trips</dt></div>
      <div><dd ref={r.km}>{o.km}</dd><dt>km driven</dt></div>
      <div><dd ref={r.delivered}>{o.delivered}</dd><dt>delivered</dt></div>
      <div><dd ref={r.fares}>{o.fares}</dd><dt>in fares</dt></div>
      <div><dd ref={r.co2}>{o.co2}</dd><dt>kg CO₂ saved</dt></div>
    </dl>
    </>
  );
}

const MAST = 58;
const NO_RUNS: readonly BusRun[] = [];
const NO_WAITS: readonly DrawnWait[] = [];
const clockOf = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.floor(m) % 60).padStart(2, "0")}`;

/** The picked bus's card. It takes the keyboard, and gives it back to the bus when it closes. */
function BusCard({ at, children }: { at: { x: number; y: number }; children: ReactNode }) {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    el.current?.focus({ preventScroll: true });
    return () => { if (document.activeElement === document.body) opener?.focus({ preventScroll: true }); };
  }, [opener]);
  return <div ref={el} className="nb-card" tabIndex={-1} onClick={(e) => e.stopPropagation()} style={{ left: at.x, top: at.y }}>{children}</div>;
}

/**
 * NOW: one drawing. The airport road lies on the island, and the day's runs
 * lie beside it on the same scale, so the reader sees where the buses are and
 * where the long waits were. The words stand in the sea at the end of the road
 * they are about. The evidence sits below the first screen.
 */
export function NowScreen({ width, height, dateLabel, clock, minute, runs, runsFailed, runsUpTo, buses, focusedId, onBus, onBackground, busCard, streetMap, hour, live, replay, replayControls, children }: Props) {
  const wide = width >= 960 && width / height >= 1.15 && height >= (live ? 600 : 640);
  const phone = width < 720;
  const [street, setStreet] = useState(false);
  const foot = replay ? 104 : width < 1280 ? 66 : 46;
  // A tall page gives the drawing what the masthead, the figures and the foot leave.
  const drawingHeight = wide ? height : Math.max(420, Math.min(height - (phone ? 300 : 262) - (replay ? (phone ? 150 : 60) : live?.missed ? 58 : 0), width * 1.5));
  const layout = useMemo(() => (wide ? wideLayout(width, height, MAST, foot) : tallLayout(width, drawingHeight)), [wide, width, height, foot, drawingHeight]);
  const place = live ? "now" : "replay";
  const verdict = live ? airportVerdict(live.service, live.record) : null;
  // Said only where there are no lines to read. Lines and a note never share the space.
  const noLines = live && (runs === null
    ? verdict!.rhythms.length === 0 ? [verdict!.headline, verdict!.note] : [runsFailed ? "Today’s lines are not answering" : "Today’s lines are loading", null]
    : runs.length === 0 ? ["No airport bus has run yet today", null] : null);
  const { chart } = layout;
  // The longest wait at each end, marked where it happened.
  const waits = live?.service && live.record === "live"
    ? (["southbound", "northbound"] as const).flatMap((side) => {
      const wait = longestWait(live.service![side].departed);
      return wait ? [{ end: side === "southbound" ? "airport" as const : "rawai" as const, ...wait }] : [];
    })
    : NO_WAITS;
  const shown = buses.filter((b) => isDrawn(layout, b));
  const beyond = buses.length - shown.length;
  // With no bus heard, how many move or stand is unknown, not zero.
  const key = (!live || live.summary.busesReporting > 0) && <MarkerKey buses={shown} beyond={beyond} />;
  const streetLink = (
    <button type="button" className="nb-link" onClick={() => setStreet(true)}>Street map</button>
  );

  const drawing = (
    <NowDrawing
      width={width} height={drawingHeight} layout={layout} now={minute} runs={runs ?? NO_RUNS} upTo={runsUpTo ?? null} buses={buses} nameSize={phone ? 14 : wide ? 18 : 16}
      focusedId={focusedId} onBus={onBus} waits={waits}
      label={live ? "The airport road on the island with the buses heard now, and today’s runs along it" : "The airport road on the island with the replayed buses, and the day’s runs along it"}
    />
  );
  // Placed where the bus was when it was picked, so the card does not run away from the hand.
  const cardAt = useMemo(() => {
    const bus = buses.find((b) => b.id === focusedId);
    if (!bus || !isDrawn(layout, bus)) return null;
    const p = toPage(layout.view, toKm(bus.lat, bus.lng));
    return { x: Math.max(12, Math.min(p.x - 150, width - 332)), y: Math.min(p.y + 20, drawingHeight - 210) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId, layout, width, drawingHeight]);
  const card = busCard && cardAt && !street && <BusCard key={focusedId} at={cardAt}>{busCard}</BusCard>;
  const note = noLines && (
    <div className="nb-note" role="status" style={{ left: chart.left + 16, top: chart.top + 24, width: chart.right - chart.left - 32 }}>
      <strong>{noLines[0]}</strong>{noLines[1] && <span>{noLines[1]}</span>}
    </div>
  );
  const start = live ? <LiveEnd live={live} side="southbound" /> : <ReplayMissed replay={replay!} />;
  const end = live ? <LiveEnd live={live} side="northbound" /> : <ReplayHour hour={hour} />;
  const startDay = live ? <LiveEndDay live={live} side="southbound" /> : <ReplayRiders replay={replay!} />;
  const endDay = live ? <LiveEndDay live={live} side="northbound" /> : <ReplayDone replay={replay!} />;
  const hourLine = live && <HourLine hour={hour} />;
  const facts = live ? <LiveFacts live={live} /> : <><p className="nb-day">{dateLabel}</p><p><a href="#every-bus">{replay!.busesOut} buses out</a></p></>;
  const missed = live?.missed && <MissedToday missed={live.missed} />;
  const saving = recordNotice(useRecordHealth());
  const caption = (
    <p className="nb-caption">
      {live && saving && <><span className="nb-warn">{saving}</span>{" "}</>}
      {runs && runsUpTo != null
        ? <span className="nb-warn">Lines read up to {clockOf(runsUpTo)}. What ran since then is not known.</span>
        : <>Each line is one bus: <b className="is-fwd">yellow</b> to Rawai, white to the airport. {waits.length > 0 ? <><span className="nb-warn">Salmon</span> is the day’s longest wait.</> : "A wide gap is a long wait."}{live && " Dots: not seen."}</>}
    </p>
  );

  return (
    <div className={`nb ${wide ? "is-wide" : "is-tall"} ${live ? "is-live" : "is-replay"}`}
      onKeyDown={(e) => { if (e.key === "Escape" && focusedId && !street) onBackground(); }}>
      <header className="nb-mast">
        <h1>{verdict ? <><span aria-hidden="true">Phuket Smart Bus</span><span className="sr-only">Phuket Smart Bus. {verdict.headline}</span></> : systemName(place)}</h1>
        <MainNav current={place} className="now-nav--head" />
        <p className="nb-date">{dateLabel}</p>
        <strong className="nb-clock">{clock}</strong>
      </header>

      {wide ? (
        <main className="nb-first" style={{ height }} onClick={onBackground}>
          {drawing}{note}
          <div className="nb-corner is-left" style={{ bottom: height - chart.top + 22 }}>
            {key}
            {streetLink}
          </div>
          <div className="nb-corner is-right" style={{ bottom: height - chart.top + 22 }}>{missed}{facts}</div>
          {/* Distinct keys: the replay cells are written per frame, so React
              must never reuse those nodes for the live words. */}
          <section key={live ? "live-a" : "sim-a"} className="nb-end is-left" style={{ top: chart.top - 12, bottom: height - chart.bottom, width: chart.left - 62 }}>
            {start}
            <div className="nb-end__foot">{startDay}</div>
          </section>
          <section key={live ? "live-b" : "sim-b"} className="nb-end is-right" style={{ top: chart.top - 12, bottom: height - chart.bottom, width: width - chart.right - 48 }}>
            {end}
            {live && <div className="nb-end__foot">{endDay}</div>}
          </section>
          <div className="nb-foot" style={{ left: chart.left, right: 28, top: chart.bottom + 6 }}>
            {caption}{hourLine}{replay && <div className="nb-done">{endDay}</div>}
          </div>
          {replayControls && <div className="nb-controls">{replayControls}</div>}
          {card}
        </main>
      ) : (
        <main className="nb-first" onClick={onBackground}>
          <div className="nb-ends">
            <section key={live ? "live-a" : "sim-a"} className="nb-end is-left">{start}</section>
            <section key={live ? "live-b" : "sim-b"} className="nb-end is-right">{end}</section>
          </div>
          {missed}
          {replayControls && <div className="nb-controls">{replayControls}</div>}
          <div className="nb-drawing" style={{ height: drawingHeight }}>{drawing}{note}{card}</div>
          <div className="nb-under">
            <div className="nb-days">
              <section key={live ? "live-c" : "sim-c"} aria-label={live ? "From the airport today" : "Riders so far"}>{startDay}</section>
              <section key={live ? "live-d" : "sim-d"} aria-label={live ? "From Rawai today" : "Service so far"}>{endDay}</section>
            </div>
            {caption}
            {hourLine}
            <div className="nb-facts">{key}{streetLink}{facts}</div>
          </div>
        </main>
      )}
      <div className="now-evidence">{children}</div>
      <MainNav current={place} className="now-nav--foot" />
      {street && <Sheet title="Street map" close="Close" bleed onClose={() => { setStreet(false); onBackground(); }}><div className="nb-street" role="region" aria-label="Fleet map">{streetMap}{busCard && <div className="nb-card is-corner">{busCard}</div>}</div></Sheet>}
    </div>
  );
}

/** One evidence tile under the first screen. */
export function Evidence({ id, title, size = "half", modelled, children }: { id: string; title: string; size?: "half" | "wide"; modelled?: boolean; children: ReactNode }) {
  return (
    <section id={id} className={`now-evidence__tile is-${size} ${modelled ? "is-modelled" : ""}`} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  );
}

/** Today's live totals, each with where it came from. */
export function LiveTotals({ live }: { live: NowLive }) {
  const riders = live.summary.ridersCounted;
  const rows: [string, string, string][] = [
    ["Trips", live.trips?.toLocaleString() ?? "—", live.tripBasis],
    ["Km", live.km?.toLocaleString() ?? "—", live.kmBasis],
    ["Riders", riders > 0 ? riders.toLocaleString() : "—", riders > 0 ? "counted" : "not measured"],
    ["Fares", riders > 0 ? `฿${(riders * FARE_THB).toLocaleString()}` : "—", riders > 0 ? "counted riders × ฿100" : "unknown until counters report"],
  ];
  return (
    <dl className="now-totals">
      {rows.map(([label, value, basis]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd><dd className="now-totals__basis">{basis}</dd></div>
      ))}
    </dl>
  );
}

/** One real bus, as its tracker reports it. Opens when the bus is selected on the map. */
export function LiveBusCard({ row, pinned, onClose }: { row: LiveVehicleRow | null; pinned: boolean; onClose: () => void }) {
  if (!row) return null;
  return (
    <aside className={`v2-plan ${pinned ? "is-pinned" : ""}`} aria-live="polite" aria-label={`Bus ${row.plate}`}>
      <header className="v2-plan__head">
        <div>
          <span className="v2-plan__kicker">{row.routeId ? ROUTE_SHORT[row.routeId] : "Line not known yet"}</span>
          <strong className="v2-plan__plate">{row.plate}</strong>
        </div>
        {pinned && <button type="button" className="v2-plan__close" onClick={onClose} aria-label="Close">×</button>}
      </header>
      <dl className="v2-plan__facts">
        <div><dt>Speed</dt><dd>{row.speedKph} km/h</dd></div>
        <div><dt>Heading to</dt><dd>{row.destination && row.destination !== "-" ? row.destination : "Unknown"}</dd></div>
        <div><dt>Last seen</dt><dd>{seen(row.lastSeenSec)} ago</dd></div>
      </dl>
      {pinned && <a className="now-button" href={appPath("/fleet")}>See it on Buses</a>}
    </aside>
  );
}

/** The screens of the real day that are not one of its places. */
export function AlsoHere({ onDevices }: { onDevices: () => void }) {
  return (
    <nav className="now-also" aria-label="More screens">
      <a className="now-button" href={appPath("/study")}>Weekly archive</a>
      <a className="now-button" href={`${appPath("/v2")}?view=toolkit`}>Research toolkit</a>
      <button type="button" className="now-button" onClick={onDevices}>Tracker devices</button>
    </nav>
  );
}
