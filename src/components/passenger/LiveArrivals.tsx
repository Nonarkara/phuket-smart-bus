/**
 * The rider's live board: pick a stop (or use your location), see the real
 * buses heading there and how many minutes away they are, and where every
 * bus is on the map. Everything here comes from the PKSB trackers and the
 * trips the research record has measured — no simulated bus appears.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LiveBus } from "@shared/pksbFeed";
import type { OperationalRouteId } from "@shared/types";
import { paceFromJson } from "@shared/pace";
import { getNextPublishedArrival } from "../../engine/riderDeparture";
import type { SlimDay } from "@shared/insights";
import { getLiveBusesRaw, getLiveFeedState, getLiveLedgerSnapshot, startLiveFeed, subscribeLiveFeed } from "../../engine/liveOps";
import { appPath, researchPath } from "../../lib/paths";
import { LINES, ago, bkkClock, isOut, readRow } from "../v2/fleetRows";
import { arrivalsAt, boardingDirections, buildPace, feedFreshness, nearestStop, placeBuses, towardLabel, type Arrival, type Dir, type Pace, type StopRef } from "./arrivals";
import { DrNonPose } from "../DrNonPose";
import { RiderDecisionCard } from "./RiderDecisionCard";

const RiderMap = lazy(() => import("./RiderMap").then((m) => ({ default: m.RiderMap })));

const STOP_KEY = "pksb-rider-stop";
const DEFAULT_STOP: StopRef = { routeId: "rawai-airport", index: 0 };

function readStop(): StopRef {
  try {
    const s = JSON.parse(localStorage.getItem(STOP_KEY) ?? "null") as StopRef | null;
    if (s && LINES.some((l) => l.routeId === s.routeId && l.stops[s.index])) return s;
  } catch { /* private mode */ }
  return DEFAULT_STOP;
}
function saveStop(s: StopRef) {
  try { localStorage.setItem(STOP_KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

function useLiveBuses() {
  const [buses, setBuses] = useState<readonly LiveBus[]>(() => getLiveBusesRaw());
  const [feed, setFeed] = useState(() => getLiveFeedState());
  useEffect(() => {
    const stop = startLiveFeed();
    const unsub = subscribeLiveFeed(() => { setBuses(getLiveBusesRaw()); setFeed(getLiveFeedState()); });
    return () => { unsub(); stop(); };
  }, []);
  return { buses, feed };
}

function usePace(): { pace: Pace; trips: number; since: string | null } {
  const [state, setState] = useState<{ pace: Pace; trips: number; since: string | null }>({ pace: new Map(), trips: 0, since: null });
  useEffect(() => {
    let live = true;
    // The PACE, not the days. The board needs about forty medians; the days
    // they come from are 210 kB and up to fifteen seconds on a cold cache, and
    // a rider's ETA waited for all of it. The endpoint computes the medians
    // where the record is, with the same shared/pace.ts the browser would
    // have used.
    //
    // If it does not answer, the old road is still there: the days, and the
    // medians computed from them in the browser. Slower and heavier, and the
    // rider keeps their ETA.
    fetch(researchPath("/api/research/pace"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { pace?: Record<string, number>; trips?: number; from?: string } | null) => {
        if (!live) return;
        if (d && d.pace && Object.keys(d.pace).length > 0) {
          setState({ pace: paceFromJson(d.pace), trips: d.trips ?? 0, since: d.from ?? null });
          return;
        }
        fetch(researchPath("/api/research/period"))
          .then((r) => (r.ok ? r.json() : null))
          .then((p: { days?: SlimDay[]; firstDay?: string } | null) => {
            if (!live || !p?.days) return;
            const days = p.days;
            setState({
              pace: buildPace(days),
              trips: days.reduce((n, day) => n + day.lines.reduce((m, l) => m + l.trips.length, 0), 0),
              since: p.firstDay ?? null,
            });
          })
          .catch(() => {});
      })
      .catch(() => {
        // The pace endpoint itself failed; try the days directly.
        if (!live) return;
        fetch(researchPath("/api/research/period"))
          .then((r) => (r.ok ? r.json() : null))
          .then((p: { days?: SlimDay[]; firstDay?: string } | null) => {
            if (!live || !p?.days) return;
            const days = p.days;
            setState({
              pace: buildPace(days),
              trips: days.reduce((n, day) => n + day.lines.reduce((m, l) => m + l.trips.length, 0), 0),
              since: p.firstDay ?? null,
            });
          })
          .catch(() => {});
      });
    return () => { live = false; };
  }, []);
  return state;
}

/** A published minute, on the wall clock — and "tomorrow" when it wraps past midnight. */
function clockLabel(minute: number): string {
  const h = String(Math.floor(minute / 60) % 24).padStart(2, "0");
  const m = String(Math.floor(minute % 60)).padStart(2, "0");
  return minute >= 1440 ? `tomorrow ${h}:${m}` : `${h}:${m}`;
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

const minutes = (a: Arrival) =>
  a.etaMin === 0 ? "At stop"
  // A null ETA on a stopped bus is not "unknown" in the vague sense — we know
  // exactly why: it is not moving, so no pace can be applied to it.
  : a.etaMin === null ? (a.terminal ? "Waiting" : a.state === "standing" ? "Standing" : "—")
  : a.etaMin < 1 ? "<1 min" : `${Math.round(a.etaMin)} min`;
const kmText = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export function LiveArrivals({
  children,
  compareOpen = false,
  mapSlot
}: {
  children?: React.ReactNode;
  /** The desktop page's map column. Left out, the map stays in the reading order (phone). */
  mapSlot?: HTMLElement | null;
  /** Arriving by the old /compare link opens the bus-and-Grab comparison. */
  compareOpen?: boolean;
}) {
  const { buses, feed } = useLiveBuses();
  const { pace, trips, since } = usePace();
  const now = useNow(5_000);
  const nowMinutes = useMemo(
    () => {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(now));
      const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
      const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
      return hour * 60 + minute;
    },
    [now]
  );
  const [ref, setRef] = useState<StopRef>(readStop);
  const [direction, setDirection] = useState<Dir | null>(null);
  const [locating, setLocating] = useState<string | null>(null);

  const line = LINES.find((l) => l.routeId === ref.routeId)!;
  const stop = line.stops[ref.index]!;

  // Direction from movement needs the bus's place on the line one poll ago.
  const prevAlong = useRef(new Map<string, number>());
  const lastBuses = useRef<readonly LiveBus[] | null>(null);
  const placed = useMemo(() => {
    const ledger = getLiveLedgerSnapshot();
    const out = placeBuses(buses, Date.now(), (b) => b.routeId ?? ledger.vehicles[b.plate]?.routeId ?? null, prevAlong.current, (p) => ledger.vehicles[p]?.lastTerminal);
    if (lastBuses.current !== buses) {
      lastBuses.current = buses;
      prevAlong.current = new Map(out.map((p) => [p.bus.plate, p.alongM]));
    }
    return out;
  }, [buses]);

  const board = useMemo(() => arrivalsAt(placed, ref, pace, now), [placed, ref, pace, now]);
  const dirs = boardingDirections(line, ref.index);
  const selected = dirs.length === 1 ? dirs[0]! : direction;
  const publishedAt = (d: Dir) => getNextPublishedArrival(ref.routeId as OperationalRouteId, stop.name, d, nowMinutes);
  // The published airport corridor has separate timetables for the two
  // directions. Other stop schedules do not always identify a direction.
  const scheduled = selected && ref.routeId === "rawai-airport" ? publishedAt(selected) : null;
  const estimates = selected
    ? board[selected].flatMap((bus) => bus.etaMin === null || bus.state === "late" ? [] : [bus.etaMin])
    : [];
  const bestEtaMin = estimates.length ? Math.min(...estimates) : null;
  // The age of the freshest fix we hold — the age of the DATA.
  //
  // The relay can answer perfectly while every bus on it has gone quiet: at
  // 03:00 the feed was fetched in a second and the freshest fix it carried
  // was an hour old. "updated just now" is then a claim about the relay, and
  // a rider reads it as a claim about the buses. The number of buses
  // reporting is already the honest one (a bus that has gone quiet is not
  // counted); this is the other half of the same sentence.
  const newestFixMs = useMemo(() => {
    let newest = 0;
    for (const b of buses) {
      const t = Date.parse(b.updatedAt);
      if (Number.isFinite(t) && t > newest) newest = t;
    }
    return newest || null;
  }, [buses]);
  const onLine = useMemo(() => new Set(placed.filter((p) => p.line.routeId === ref.routeId).map((p) => p.bus.plate)), [placed, ref.routeId]);
  const reporting = buses.filter((b) => isOut(readRow(b, now))).length;
  const live = feed.status === "live" || feed.status === "quiet";
  // The line buses come from one of the operator's two trackers. When that one
  // does not answer, "no live bus on the way" would be a claim we cannot make.
  const lineFeedDown = feed.sources?.token === false;
  const riderMap = (
    <div id="rider-map" className="pa-live__map" tabIndex={-1}>
      <Suspense fallback={<div className="pa-map pa-map--loading">Loading the map…</div>}>
        <RiderMap buses={buses} onLine={onLine} line={line} stop={stop} now={now} />
      </Suspense>
    </div>
  );

  function choose(next: StopRef) { setRef(next); setDirection(null); saveStop(next); }
  function locate() {
    if (!navigator.geolocation) { setLocating("This phone did not share a location."); return; }
    setLocating("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const n = nearestStop(pos.coords.latitude, pos.coords.longitude);
        choose({ routeId: n.routeId, index: n.index });
        setLocating(`Nearest stop, ${n.km < 1 ? `${Math.round(n.km * 1000)} m` : `${n.km.toFixed(1)} km`} from you.`);
      },
      () => setLocating("Location not shared. Pick your stop from the list."),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  return (
    <section className="pa-live" aria-labelledby="pa-live-title">
      <header className="pa-live__head">
        <h2 id="pa-live-title">Next buses</h2>
        <a className="pa-live__map-link" href="#rider-map">View map ↓</a>
        <span className={`pa-live__feed${live ? " is-live" : ""}`} role="status">
          {live
            ? feedFreshness(reporting, newestFixMs, now)
            : feed.status === "connecting" ? "Connecting to live trackers…" : "Live trackers unavailable · timetable shown"}
        </span>
      </header>

      <div className="pa-live__pick">
        <label className="pa-live__select">
          <span>Your stop</span>
          <select
            value={`${ref.routeId}:${ref.index}`}
            onChange={(e) => { const [r, i] = e.target.value.split(":"); choose({ routeId: r!, index: Number(i) }); setLocating(null); }}
          >
            {LINES.map((l) => (
              <optgroup key={l.routeId} label={l.name}>
                {l.stops.map((s, i) => <option key={i} value={`${l.routeId}:${i}`}>{s.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <button type="button" className="pa-live__locate" onClick={locate}>Use my location</button>
      </div>
      {locating && <p className="pa-live__note">{locating}</p>}

      {dirs.length > 1 && (
        <label className="pa-live__select">
          <span>Which way are you going?</span>
          <select value={direction ?? ""} onChange={(e) => setDirection(e.target.value === "fwd" || e.target.value === "rev" ? e.target.value : null)}>
            <option value="">Choose a direction</option>
            {dirs.map((d) => <option key={d} value={d}>{towardLabel(line, d)}</option>)}
          </select>
        </label>
      )}

      <div className="pa-live__board">
        {dirs.map((d) => {
          const rows = board[d].slice(0, 3);
          // What the timetable says about THIS stop, in THIS direction. It is
          // the fallback for a rider with no bus on the way — and the arrival
          // at their stop, not the departure from the other end of the line.
          const published = publishedAt(d);
          return (
            <div className="pa-live__dir" key={d}>
              <h3>{towardLabel(line, d)}</h3>
              {rows.length === 0 ? (
                // The timetable time is the answer when no bus is on the way,
                // so it is the figure; "no live bus" is the qualifier beside it.
                <p className="pa-live__none">
                  {published && <strong className="pa-live__eta">{clockLabel(published.arrivalMin)}</strong>}
                  <span>{published ? `Timetable at this stop · ${lineFeedDown ? "the line buses’ tracker is not answering" : "no live bus on the way"}` : lineFeedDown ? "The line buses’ tracker is not answering, and there is no published time for this stop." : "No live bus on the way, and no published time for this stop."}</span>
                </p>
              ) : (
                <ol>
                  {rows.map((a) => (
                    <li key={a.plate} className="pa-live__row">
                      <strong className={`pa-live__eta${a.etaMin === null ? " is-none" : ""}`}>{minutes(a)}</strong>
                      <span className="pa-live__bus">
                        Bus {a.plate}
                        <small>{a.terminal ? `At ${a.terminal} · ` : ""}{kmText(a.awayM)} away · {a.state === "late" ? `late signal, last seen ${bkkClock(a.fixMs)}` : `seen ${ago(a.fixMs, now)}`}</small>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {/* A bus is there but nobody can say when it moves: give the timetable too. */}
              {rows.length > 0 && published && rows.every((a) => a.etaMin === null) && (
                <p className="pa-live__none"><span>Timetable at this stop: {clockLabel(published.arrivalMin)}</span></p>
              )}
            </div>
          );
        })}
      </div>

      {/* The recommendation and ticket choice are the rider's next action. The
          map remains live evidence, but no longer separates the arrival board
          from the decision that board exists to support. */}
      <RiderDecisionCard
        stopName={stop.name}
        directionLabel={selected ? towardLabel(line, selected) : null}
        liveEtaMin={bestEtaMin}
        scheduled={scheduled && { min: scheduled.waitMin, time: clockLabel(scheduled.arrivalMin) }}
        compareOpen={compareOpen}
      >
        {children}
      </RiderDecisionCard>

      <details className="pa-fold pa-live__guide">
        <summary>
          <DrNonPose pose="open-hand" />
          <span>Where these minutes come from</span>
        </summary>
        <p className="pa-live__truth">
          Positions come from the buses' own GPS trackers. Minutes use the distance along the road and the median pace of
          {trips > 0 ? ` ${trips.toLocaleString("en-US")} trips recorded${since ? ` since ${since}` : ""}` : " recorded trips"}. Traffic can change them.
          Town buses without a line report appear on the map.
        </p>
        <a className="pa-live__record-link" href={appPath("/research")}>See how the buses ran</a>
      </details>

      {mapSlot === undefined ? riderMap : mapSlot && createPortal(riderMap, mapSlot)}

    </section>
  );
}
