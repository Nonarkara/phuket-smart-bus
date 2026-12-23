import type { ReactNode, RefObject } from "react";
import type { LiveFeedStatus, LiveOpsSummary, LiveVehicleRow } from "../../engine/liveOps";
import type { AirportService } from "../../engine/liveService";
import { FARE_THB } from "../../engine/demandSupplyEngine";
import type { HourlyBalance } from "../../engine/v2OpsPanel";
import { airportVerdict, hourAdvice, unseenDepartures, type RecordStatus } from "../../engine/nowReadout";
import { usePhuketWeather } from "../../engine/weatherFeed";
import { appPath } from "../../lib/paths";
import { directionLabel } from "./DemandSupplyGapRail";
import { ROUTE_SHORT, seen } from "./LiveFleetPanel";
import { MainNav } from "./MainNav";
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
};

/** The replay's opening values. The heartbeat writes the refs every frame after that. */
export type NowReplay = {
  opening: { missed: string; wanted: string; boarded: string; notServed: string; waiting: string; delivered: string; fares: string; trips: string; km: string; co2: string };
  refs: Record<"missed" | "wanted" | "boarded" | "notServed" | "waiting", RefObject<HTMLElement | null>> &
    Record<"delivered" | "fares" | "trips" | "km" | "co2", RefObject<HTMLSpanElement | null>>;
  busesOut: number;
  busesMoving: number;
  loadPct: number;
};

type Props = {
  stacked: boolean;
  dateLabel: ReactNode;
  clock: ReactNode;
  onSource: (next: "live" | "sim") => void;
  map: ReactNode;
  hour: HourlyBalance | undefined;
  nextDepartureMin: number | null;
  live: NowLive | null;
  replay: NowReplay | null;
  replayControls: ReactNode;
  /** The evidence under the first screen. */
  children: ReactNode;
};

function Tile({ figure, label, href, action, unknown }: { figure: ReactNode; label: ReactNode; href?: string; action?: string; unknown?: boolean }) {
  const body = (
    <>
      <strong className={`now-tile__figure ${unknown ? "is-unknown" : ""}`}>{figure}</strong>
      <span className="now-tile__label">{label}{action && <> <u>{action}</u></>}</span>
    </>
  );
  return href ? <a className="now-tile now-tile--small" href={href}>{body}</a> : <section className="now-tile now-tile--small">{body}</section>;
}

/** The modelled hour: riders against seats, and the buses that would close the gap. */
function HourTile({ hour, nextDepartureMin }: { hour: HourlyBalance | undefined; nextDepartureMin: number | null }) {
  if (!hour) return null;
  const riders = hour.busEligiblePax + hour.outEligiblePax;
  const seats = hour.busSeats + hour.outSeats;
  return (
    <a className="now-tile now-tile--hour is-modelled" href="#seats-by-hour">
      <h2>{hourAdvice(hour.busesToAdd)}</h2>
      <p>
        About {riders.toLocaleString()} riders for {seats.toLocaleString()} seats
        {hour.busesToAdd > 0 ? `, short ${directionLabel(hour)}` : ""}.
        {nextDepartureMin !== null && ` Next bus from the airport in ${nextDepartureMin} min, by the timetable.`} <u>See seats by hour</u>
      </p>
      <span className="now-tile__basis">Striped tiles are modelled.</span>
    </a>
  );
}

function LiveTiles({ live }: { live: NowLive }) {
  const { service, record, summary, feed } = live;
  const verdict = airportVerdict(service, record);
  const unseen = unseenDepartures(service, record);
  const flood = usePhuketWeather()?.flood ?? null;
  const current = record === "live" ? service : null;
  const departed = current ? current.southbound.departed.length + current.northbound.departed.length : null;
  const due = current ? current.southbound.stillDue + current.northbound.stillDue : 0;
  const known = summary.rows.length;
  const silent = known - summary.busesReporting;
  const tracked = feed === "live" || feed === "quiet";
  // Counted riders only. The ledger also carries modelled ones, and a modelled
  // rider never sits on a plain tile.
  const riders = summary.ridersCounted;

  return (
    <>
      <section className="now-tile now-tile--answer" aria-label="Airport line now">
        <h1>{verdict.headline}</h1>
        {verdict.note && <p>{verdict.note}</p>}
        {verdict.rhythms.map((r) => (
          <div className={`now-rhythm ${r.long ? "is-long" : ""}`} key={r.key}>
            <span className={`now-rhythm__figure ${/^\d+$/.test(r.figure) ? "" : "is-word"}`}>{r.figure}</span>
            <div>
              <strong>{r.label}</strong>
              <span>{r.detail}</span>
              {r.share !== null && <i aria-hidden="true"><b style={{ width: `${r.share}%` }} /></i>}
            </div>
          </div>
        ))}
      </section>

      <section className={`now-tile now-tile--check ${unseen.total ? "is-open" : ""}`} aria-label="Departures to check">
        <h2>
          {unseen.total === null ? "No departure check right now"
            : unseen.total === 0 ? "We saw every departure so far"
              : `Check ${unseen.total} ${unseen.total === 1 ? "departure" : "departures"} we did not see`}
        </h2>
        <p>
          {unseen.total === null ? "It needs today’s record from the trackers."
            : unseen.total === 0 ? "Each airport bus due by now left a record."
              : `The bus may have run with a silent tracker.${unseen.shortRuns > 0 ? ` ${unseen.shortRuns} ${unseen.shortRuns === 1 ? "run" : "runs"} stopped short of Rawai.` : ""}`}
        </p>
        {unseen.rows.length > 0 && (
          <dl>
            {unseen.rows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.times.map((t) => <span key={t}>{t}</span>)}{row.more > 0 && <span>and {row.more} more</span>}</dd>
              </div>
            ))}
          </dl>
        )}
        {(unseen.total ?? 0) + unseen.shortRuns > 0 && <a className="now-button" href="#airport-record">See the full list</a>}
      </section>

      <Tile
        figure={departed === null ? "Departed: unknown" : `${departed} departed`}
        unknown={departed === null}
        label={departed === null ? "No record for today on the airport line" : `today on the airport line, ${due} still due`}
      />
      <Tile
        figure={tracked ? `${summary.busesReporting} reporting` : feed === "connecting" ? "Connecting" : "No signal"}
        unknown={!tracked}
        label={tracked ? `of ${known} buses. ${silent} have no signal.` : feed === "connecting" ? "to the bus trackers" : "The bus trackers are not answering."}
        href="#every-bus"
        action="See every bus"
      />
      <Tile
        figure={flood ? `Flood: ${(flood.headEn || flood.band).toLowerCase()}` : "Flood: unknown"}
        unknown={!flood}
        label={flood ? `${flood.rain24hMm === null || flood.rain24hMm === undefined ? "" : `${flood.rain24hMm} mm rain in 24 h, `}FloodDash` : "FloodDash is not answering"}
        href="#conditions"
        action="See conditions"
      />
      <Tile
        figure={riders > 0 ? `${riders.toLocaleString()} riders` : "Riders: unknown"}
        unknown={riders === 0}
        label={riders > 0 ? "counted by the buses that have a working counter"
          : tracked ? "No onboard counter has counted anyone yet"
            : feed === "connecting" ? "Waiting for the bus trackers" : "The bus trackers are not answering."}
      />
    </>
  );
}

function ReplayTiles({ replay }: { replay: NowReplay }) {
  const { opening: o, refs: r } = replay;
  return (
    <>
      <section className="now-tile now-tile--answer is-modelled" aria-label="Fares missed in the model">
        <h1>Fares missed so far, by estimate</h1>
        <strong className="now-tile__hero" ref={r.missed}>{o.missed}</strong>
        <p className="now-sum">
          <span><b ref={r.wanted}>{o.wanted}</b> wanted a bus</span>
          <span><b ref={r.boarded}>{o.boarded}</b> boarded</span>
          <span><b ref={r.notServed}>{o.notServed}</b> not served</span>
          <span><b ref={r.waiting}>{o.waiting}</b> waiting now</span>
        </p>
      </section>
      <Tile figure={<><span ref={r.delivered}>{o.delivered}</span> delivered</>} label={<>riders so far, <span ref={r.fares}>{o.fares}</span> in fares</>} />
      <Tile figure={`${replay.busesOut} buses out`} label={`${replay.busesMoving} moving, ${replay.loadPct}% full on the airport line.`} href="#every-bus" action="See every bus" />
      <Tile figure={<><span ref={r.trips}>{o.trips}</span> trips</>} label={<><span ref={r.km}>{o.km}</span> km on the airport line</>} />
      <Tile figure={<><span ref={r.co2}>{o.co2}</span> kg CO₂</>} label="less than if every rider had taken a taxi" />
    </>
  );
}

/**
 * NOW: the operations screen as one bento tray.
 *
 * The map has the largest tile. One light tile carries the answer, and
 * everything else recedes. A striped tile is modelled and a plain one is
 * measured, so the difference is visible before a word is read. The evidence
 * behind each tile sits below the first screen, and the tile links to it.
 */
export function NowScreen({ stacked, dateLabel, clock, onSource, map, hour, nextDepartureMin, live, replay, replayControls, children }: Props) {
  return (
    <div className={`now-tray ${stacked ? "now-tray--stacked" : ""} ${live ? "is-live" : "is-replay"}`}>
      <div className="now-first">
        <header className="now-head">
          <strong className="now-head__name">Phuket Smart Bus</strong>
          <MainNav current="now" className="now-nav--head" />
          <span className="now-head__clock">{dateLabel} <strong>{clock}</strong></span>
          <div className="now-seg" role="group" aria-label="Data source">
            <button type="button" aria-pressed={live !== null} onClick={() => onSource("live")}>Live</button>
            <button type="button" aria-pressed={live === null} onClick={() => onSource("sim")}>Replay a day</button>
          </div>
        </header>
        <main className="now-grid">
          <section className="now-map" aria-label="Fleet map">{map}</section>
          <div className="now-tiles">
            {/* Distinct keys: the replay cells are written per frame, so React
                must never reuse those nodes for the live tiles. */}
            {replayControls && <div className="now-tile now-tile--replay" key="controls">{replayControls}</div>}
            {live && <LiveTiles key="live" live={live} />}
            {replay && <ReplayTiles key="replay" replay={replay} />}
            <HourTile hour={hour} nextDepartureMin={nextDepartureMin} />
          </div>
        </main>
      </div>
      <div className="now-evidence">{children}</div>
      <MainNav current="now" className="now-nav--foot" />
    </div>
  );
}

/** One evidence tile under the first screen. */
export function Evidence({ id, title, size = "half", modelled, children }: { id: string; title: string; size?: "half" | "tall" | "wide"; modelled?: boolean; children: ReactNode }) {
  return (
    <section id={id} className={`now-tile now-evidence__tile is-${size} ${modelled ? "is-modelled" : ""}`} aria-labelledby={`${id}-title`}>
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
      {pinned && <a className="now-button" href={`${appPath("/fleet")}?bus=${encodeURIComponent(row.plate)}`}>See it on Buses</a>}
    </aside>
  );
}

/** The screens that are not one of the four places. */
export function AlsoHere({ onView, onDevices }: { onView: (view: "insights" | "toolkit") => void; onDevices?: () => void }) {
  return (
    <nav className="now-also" aria-label="More screens">
      <a className="now-button" href={appPath("/study")}>Weekly archive</a>
      <button type="button" className="now-button" onClick={() => onView("insights")}>Demand insights</button>
      <button type="button" className="now-button" onClick={() => onView("toolkit")}>Research toolkit</button>
      {onDevices && <button type="button" className="now-button" onClick={onDevices}>Tracker devices</button>}
    </nav>
  );
}
