import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { LiveFeedStatus, LiveOpsSummary, LiveVehicleRow } from "../../engine/liveOps";
import type { AirportService } from "../../engine/liveService";
import { FARE_THB } from "../../engine/demandSupplyEngine";
import type { HourlyBalance } from "../../engine/v2OpsPanel";
import { airportVerdict, dayWait, flightGapIn, flightGapShort, hourAdvice, unseenDepartures, type RecordStatus } from "../../engine/nowReadout";
import { toServiceFrame } from "../../engine/liveService";
import { PUBLISHED_DEPARTURES } from "@shared/serviceRecord";
import { usePhuketWeather } from "../../engine/weatherFeed";
import { recordNotice, useRecordHealth } from "../../engine/collectorHealthFeed";
import { bangkokServiceDate } from "../../engine/time";
import { floodReading } from "../../../shared/weather";
import { appPath } from "../../lib/paths";
import { ROUTE_SHORT, seen } from "./LiveFleetPanel";
import { MainNav, systemName } from "./MainNav";
import { isDrawn, NowDrawing, roadLayout, type DrawnBus } from "./NowDrawing";
import { BusMark, LONG_WAIT, markSize, WaitsDrawing, type EndDay } from "./WaitsDrawing";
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
type LiveNow = NowLive & { minute: number };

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
  /** The simulated day's departures from each end; null on the real day, which reads the record. */
  replayLeft: { airport: number[]; rawai: number[] } | null;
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

function LiveEnd({ live, side }: { live: LiveNow; side: "southbound" | "northbound" }) {
  const from = side === "southbound" ? "from the airport" : "from Rawai";
  const verdict = airportVerdict(live.service, live.record);
  const rhythm = verdict.rhythms.find((r) => r.key === side);
  if (!rhythm || !live.service) {
    return (
      <>
        <strong className="nb-figure is-word is-unknown">Unknown</strong>
        <div><p>when a bus last left <b>{from}</b></p></div>
      </>
    );
  }
  const dir = live.service[side];
  const last = dir.departed.at(-1);
  const due = dueFrom(side, live.minute).length;
  const unseen = unseenDepartures(live.service, live.record).rows.find((r) => r.side === side);
  const missing = unseen ? unseen.times.length + unseen.more : 0;
  return (
    <>
      {rhythm.figure === "Done"
        ? <strong className="nb-figure is-word">Finished</strong>
        : <strong className={`nb-figure ${/^\d+$/.test(rhythm.figure) ? "" : "is-word"} ${rhythm.long ? "is-long" : ""}`}>{rhythm.figure}</strong>}
      <div>
        {rhythm.figure === "Done"
          ? <p>{last === undefined ? "no bus seen leaving " : `the last bus left at ${clockOf(last)} `}<b>{from}</b></p>
          : <p>{rhythm.detail} <b>{from}</b></p>}
        {rhythm.usual && <p className={rhythm.long ? "nb-warn" : "nb-quiet"}>{rhythm.usual}</p>}
        <p className="nb-quiet">{dir.departed.length} left today{due > 0 && `, ${due} still due`}</p>
        {missing > 0 && <p className="nb-quiet"><a href="#airport-record">{missing} not seen leaving</a></p>}
      </div>
    </>
  );
}

/** Timetable departures from this end that are still ahead. Runs that start at Kata Palm are not buses from Rawai. */
const dueFrom = (side: "southbound" | "northbound", minute: number) =>
  PUBLISHED_DEPARTURES[side === "southbound" ? "fwd" : "rev"].map(toServiceFrame).filter((m) => m > minute);

/** The day at one end of the road, as the record holds it. */
function liveEnd(live: NowLive, side: "southbound" | "northbound", minute: number): EndDay {
  const dir = live.service![side];
  return { departed: dir.departed, unseen: dir.unrecordedMin ?? [], due: dueFrom(side, minute), waiting: dir.gapNow !== null };
}

/** The day's worst wait at either end, in one sentence. */
function waitHeadline(live: NowLive): string {
  const [a, b] = (["southbound", "northbound"] as const).map((side) => ({ side, wait: dayWait(live.service![side]) }));
  const worst = !b!.wait || (a!.wait && a!.wait.min >= b!.wait.min) ? a! : b!;
  if (!worst.wait) return "How long between two buses today";
  const { min, fromMin, toMin, running } = worst.wait;
  const at = worst.side === "southbound" ? "the airport" : "Rawai";
  return running
    ? `No bus has left ${at} for ${min} minutes, the longest wait today`
    : `The longest wait today was ${min} minutes at ${at}, ${clockOf(fromMin)} to ${clockOf(toMin)}`;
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
          {tracked ? `${summary.busesReporting} of ${summary.rows.length} buses sending` : feed === "connecting" ? "Connecting to the trackers" : "Bus trackers are not answering"}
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
      <div>
        <p>in fares missed so far, <b><a href="#seats-by-hour">by estimate</a></b></p>
        <p className="nb-quiet"><a href="#seats-by-hour">{flightGapShort()}</a></p>
      </div>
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
      <div>
      <p>
        {noEstimate
          ? `no flight data for ${gap} this hour, `
          : n > 0 ? `${n === 1 ? "trip" : "trips"} short this hour, ` : "seats this hour, "}
        <b>{noEstimate ? "no estimate" : "by estimate"}</b>
      </p>
      <p className="nb-working"><a href="#seats-by-hour">{people(hour.busEligiblePax + hour.outEligiblePax)} riders for {people(hour.busSeats + hour.outSeats)} seats</a></p>
      </div>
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
/** The sentence over the waits and how to read them. */
const HEAD = 76;
const serviceMinuteOf = (iso: string) => { const t = new Date(Date.parse(iso) + 7 * 3_600_000); return toServiceFrame(t.getUTCHours() * 60 + t.getUTCMinutes()); };
/** The replayed day up to its own clock. */
const replayEnd = (left: readonly number[], minute: number): EndDay => {
  const departed = left.filter((m) => m <= minute);
  return { departed, unseen: [], due: left.filter((m) => m > minute), waiting: departed.length > 0 && departed.length < left.length };
};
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
 * NOW: the airport road on the island with the buses on it, and under it the
 * day at each end of that road: a mark for each bus that left and a block for
 * each wait. The evidence sits below the first screen.
 */
export function NowScreen({ width, height, dateLabel, clock, minute: clockMinute, replayLeft, buses, focusedId, onBus, onBackground, busCard, streetMap, hour, live, replay, replayControls, children }: Props) {
  // The real clock runs in whole minutes, so the block still growing and the figure beside it agree.
  const minute = live ? Math.floor(clockMinute) : clockMinute;
  const wide = width >= 960 && width / height >= 1.15 && height >= (live ? 650 : 680);
  const phone = width < 720;
  const [street, setStreet] = useState(false);
  const edge = phone ? 16 : wide ? 28 : 20;
  const foot = replay ? 112 : 40;
  const wordsWidth = wide ? (width < 1200 ? 268 : 320) : 0;
  const rowHeight = wide ? Math.round(Math.max(height < 700 ? 136 : 150, Math.min(260, (height - MAST - foot) * 0.25 - 22))) : phone ? 150 : 190;
  const drawingHeight = wide ? height - foot - HEAD - rowHeight * 2 : Math.round(Math.max(140, Math.min(width * 0.2 + 82, height * 0.36)));
  const layout = useMemo(() => roadLayout(width, wide ? MAST : 0, drawingHeight, wide ? (width < 1200 ? 206 : 238) : phone ? 22 : 44), [wide, phone, width, drawingHeight]);
  const place = live ? "now" : "replay";
  const verdict = live ? airportVerdict(live.service, live.record) : null;
  const shown = buses.filter((b) => isDrawn(layout, b));
  const beyond = buses.length - shown.length;
  // With no bus heard, how many move or stand is unknown, not zero.
  const key = (!live || live.summary.busesReporting > 0) && <MarkerKey buses={shown} beyond={beyond} />;
  const streetLink = (
    <button type="button" className="nb-link" onClick={() => setStreet(true)}>Street map</button>
  );

  const drawing = (
    <NowDrawing
      width={width} height={drawingHeight} layout={layout} buses={buses} nameSize={phone ? 14 : wide ? 18 : 16}
      focusedId={focusedId} onBus={onBus}
      label={live ? "The airport road on the island with the buses heard now" : "The airport road on the island with the replayed buses"}
    />
  );
  // Placed where the bus was when it was picked, so the card does not run away from the hand.
  const cardAt = useMemo(() => {
    const bus = buses.find((b) => b.id === focusedId);
    if (!bus || !isDrawn(layout, bus)) return null;
    const p = toPage(layout.view, toKm(bus.lat, bus.lng));
    return { x: Math.max(12, Math.min(p.x - 150, width - 332)), y: p.y + 20 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId, layout, width]);
  const card = busCard && cardAt && !street && <BusCard key={focusedId} at={cardAt}>{busCard}</BusCard>;

  // The day at each end. A record of another day is not today's, so nothing is drawn from it.
  const today = live?.service && live.service.date === bangkokServiceDate(Date.now()) ? live : null;
  const ends: [EndDay, EndDay] | null = live
    ? today && [liveEnd(today, "southbound", minute), liveEnd(today, "northbound", minute)]
    : [replayEnd(replayLeft!.airport, minute), replayEnd(replayLeft!.rawai, minute)];
  const upTo = today && live!.record !== "live" ? serviceMinuteOf(today.service!.computedAt) : null;
  const all = ends?.flatMap((e) => [...e.departed, ...e.unseen, ...e.due]) ?? [];
  const from = Math.floor(Math.min(360, minute - 60, ...all) / 60) * 60;
  const to = Math.ceil(Math.max(1440, minute, ...all) / 60) * 60;
  const chartWidth = width - edge * 2 - wordsWidth;
  const scale = Math.max(90, ...(ends ?? []).flatMap((e) => {
    const waits = e.departed.slice(1).map((m, i) => m - e.departed[i]!);
    return e.waiting && e.departed.length > 0 ? [...waits, minute - e.departed.at(-1)!] : waits;
  }));
  const nobody = ends !== null && ends.every((e) => e.departed.length === 0);
  const headline = !ends ? verdict!.headline : upTo !== null
    ? `The record is read up to ${clockOf(upTo)}. What left since then is not known.`
    : nobody ? "No airport bus has left yet today"
      : live ? waitHeadline(live) : "The wait between two buses, through the simulated day";
  const mark = markSize(chartWidth, from, to);
  const sign = (hollow: boolean, way: string) => <svg className={`wd is-${way}`} width="16" height="18" aria-hidden="true"><BusMark x={8} size={mark} hollow={hollow} /></svg>;
  const saving = recordNotice(useRecordHealth());
  const how = (
    <div className="nb-how">
      <h2 className={live && upTo !== null ? "nb-warn" : undefined} role="status">{headline}</h2>
      {ends ? (
        <p>
          <span>Each block is the wait between two buses: bigger is longer.</span>
          <span><i className="nb-swatch" />over {LONG_WAIT} min</span>
          <span>{sign(false, "fwd")}{sign(false, "rev")}bus left</span>
          {live && <span>{sign(true, "rev")}timetabled, not seen or still due</span>}
        </p>
      ) : verdict!.note && <p>{verdict!.note}</p>}
    </div>
  );
  const row = (i: 0 | 1, words: ReactNode) => (
    // Distinct keys: the replay cells are written per frame, so React must never reuse those nodes for the live words.
    <section key={live ? `live-${i}` : `sim-${i}`} className={`nb-row ${i === 0 ? "is-airport" : "is-rawai"}`}>
      <div className="nb-end">{words}</div>
      {ends && <WaitsDrawing title={i === 0 ? "From the airport" : "From Rawai"} way={i === 0 ? "fwd" : "rev"} day={ends[i]} width={chartWidth} height={rowHeight - (wide ? 12 : 0)} from={from} to={to} now={minute} scale={scale} upTo={upTo} />}
    </section>
  );
  const liveNow = live && { ...live, minute };
  const rows = (
    <div className="nb-rows" style={wide ? { height: HEAD + rowHeight * 2 } : undefined}>
      {how}
      {row(0, liveNow ? <LiveEnd live={liveNow} side="southbound" /> : <ReplayMissed replay={replay!} />)}
      {row(1, liveNow ? <LiveEnd live={liveNow} side="northbound" /> : <ReplayHour hour={hour} />)}
    </div>
  );
  const facts = live ? <LiveFacts live={live} /> : <><p className="nb-day">{dateLabel}</p><p><a href="#every-bus">{replay!.busesOut} buses out</a></p></>;
  const missed = live?.missed && <MissedToday missed={live.missed} />;
  const under = (
    <>
      {live && saving && <p className="nb-warn">{saving}</p>}
      {live && <p className="nb-hour"><a href={appPath("/research/day")}>Every trip, place by place</a></p>}
      {live && <HourLine hour={hour} />}
      {replay && <div className="nb-done"><ReplayRiders replay={replay} /></div>}
      {replay && <div className="nb-done"><ReplayDone replay={replay} /></div>}
    </>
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
          <div className="nb-drawing" style={{ height: drawingHeight }}>
            {drawing}
            <div className="nb-corner is-left">{key}{streetLink}</div>
            <div className="nb-corner is-right">{missed}{facts}</div>
            {card}
          </div>
          {rows}
          <div className="nb-foot">{under}</div>
          {replayControls && <div className="nb-controls">{replayControls}</div>}
        </main>
      ) : (
        <main className="nb-first" onClick={onBackground}>
          {missed}
          {replayControls && <div className="nb-controls">{replayControls}</div>}
          <div className="nb-drawing" style={{ height: drawingHeight }}>{drawing}{card}</div>
          {rows}
          <div className="nb-under">
            {under}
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
    ["Kilometres", live.km?.toLocaleString() ?? "—", live.kmBasis],
    ["Riders", riders > 0 ? riders.toLocaleString() : "—", riders > 0 ? "counted" : "no counter"],
    ["Fares", riders > 0 ? `฿${(riders * FARE_THB).toLocaleString()}` : "—", riders > 0 ? "counted riders × ฿100" : "unknown while riders are"],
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
export function AlsoHere() {
  return (
    <nav className="now-also" aria-label="More screens">
      <a className="now-button" href={appPath("/research")}>What the record shows</a>
      <a className="now-button" href={appPath("/toolkit")}>The research site</a>
      <a className="now-button" href={`${appPath("/fleet/raw")}?view=table`}>All that the trackers send</a>
    </nav>
  );
}
