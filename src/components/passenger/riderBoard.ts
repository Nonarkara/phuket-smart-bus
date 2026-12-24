/**
 * What the rider's screen knows: the stop, the way they are going, the real
 * buses heading there and what the timetable says. Everything live comes from
 * the PKSB trackers and the trips the research record has measured. No
 * simulated bus appears.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { LiveBus } from "@shared/pksbFeed";
import type { OperationalRouteId } from "@shared/types";
import type { SlimDay } from "@shared/insights";
import { paceFromJson } from "@shared/pace";
import { getNextPublishedArrival } from "../../engine/riderDeparture";
import { getLiveBusesRaw, getLiveFeedState, getLiveLedgerSnapshot, startLiveFeed, subscribeLiveFeed } from "../../engine/liveOps";
import { researchPath } from "../../lib/paths";
import { LINES, isOut, readRow } from "../v2/fleetRows";
import { arrivalsAt, boardingDirections, buildPace, placeBuses, type Arrival, type Dir, type Pace, type Stop, type StopRef } from "./arrivals";
import { publishedName } from "./places";

const STOP_KEY = "pksb-rider-stop";
const DEFAULT_STOP: StopRef = { routeId: "rawai-airport", index: 0 };

/** The stop is saved by name: its place in the list moves when a line's drawing is repaired. */
function readStop(): StopRef {
  try {
    const s = JSON.parse(localStorage.getItem(STOP_KEY) ?? "null") as (StopRef & { name?: string }) | null;
    const stops = LINES.find((l) => l.routeId === s?.routeId)?.stops;
    const index = !s || !stops ? -1
      : s.name !== undefined ? stops.findIndex((stop) => stop.name === s.name)
      // Saved before 24 December 2026, without a name. Only the Patong line's list has moved since.
      : s.routeId !== "patong-old-bus-station" && stops[s.index] ? s.index : -1;
    if (s && index >= 0) return { routeId: s.routeId, index };
  } catch { /* private mode */ }
  return DEFAULT_STOP;
}
function saveStop(s: StopRef) {
  const name = LINES.find((l) => l.routeId === s.routeId)?.stops[s.index]?.name;
  try { localStorage.setItem(STOP_KEY, JSON.stringify({ ...s, name })); } catch { /* private mode */ }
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

type PaceRecord = { pace: Pace; trips: number; since: string | null };

/**
 * The pace, not the days. The board needs about forty medians; the days they
 * come from are 210 kB and up to fifteen seconds on a cold cache. If the pace
 * endpoint does not answer, the days still do: slower and heavier, and the
 * rider keeps their minutes.
 */
async function loadPace(): Promise<PaceRecord | null> {
  const json = async (path: string) => {
    try { const r = await fetch(researchPath(path)); return r.ok ? await r.json() : null; } catch { return null; }
  };
  const d = await json("/api/research/pace") as { pace?: Record<string, number>; trips?: number; from?: string } | null;
  if (d?.pace && Object.keys(d.pace).length > 0) return { pace: paceFromJson(d.pace), trips: d.trips ?? 0, since: d.from ?? null };
  const p = await json("/api/research/period") as { days?: SlimDay[]; firstDay?: string } | null;
  if (!p?.days) return null;
  return {
    pace: buildPace(p.days),
    trips: p.days.reduce((n, day) => n + day.lines.reduce((m, l) => m + l.trips.length, 0), 0),
    since: p.firstDay ?? null,
  };
}

function usePace(): PaceRecord {
  const [state, setState] = useState<PaceRecord>({ pace: new Map(), trips: 0, since: null });
  useEffect(() => {
    let live = true;
    void loadPace().then((next) => { if (live && next) setState(next); });
    return () => { live = false; };
  }, []);
  return state;
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/** Minutes since midnight in Bangkok. A rider's times run on real time, never the replay clock. */
export function bangkokMinute(ms: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(ms));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (part("hour") % 24) * 60 + part("minute");
}

export type Published = { arrivalMin: number; waitMin: number };
/** One way out of the rider's stop: the buses coming, the timetable, and the next bus of the two. */
export type Way = {
  dir: Dir; rows: Arrival[]; timetable: Published[]; next: NextBus;
  /** The timetable names about half the stops. For the others its times are for this stop, the last one it names before them. */
  from: Stop | null;
};

/** The next bus, from the best source there is. */
export type NextBus =
  | { kind: "live"; min: number; plate: string }
  /** A moving bus with no recorded pace to turn its distance into minutes. */
  | { kind: "distance"; awayM: number; plate: string }
  | { kind: "timetable"; min: number; atMin: number }
  | { kind: "none" };

/**
 * Which time the pass may state. `rows` arrive nearest first.
 *
 * 1. The nearest bus is moving with a fresh signal: its minutes, even if the
 *    timetable says sooner. That is what a late bus looks like.
 * 2. The nearest bus is standing or its signal is late, so nobody can say when
 *    it comes: the sooner of the timetable and the first bus that can be timed.
 * 3. No recorded pace: the distance of a moving bus, unless the published time
 *    is sooner than that bus could cover the road at 60 km/h.
 * 4. The timetable, or nothing.
 */
export function pickNext(rows: Arrival[], published: Published | null): NextBus {
  const fresh = (a: Arrival) => a.state !== "late";
  const timed = rows.find((a) => fresh(a) && a.etaMin !== null);
  if (timed && (timed === rows[0] || !published || timed.etaMin! <= published.waitMin)) return { kind: "live", min: timed.etaMin!, plate: timed.plate };
  const moving = rows.find((a) => a.state === "driving" && a.etaMin === null);
  if (moving && (!published || moving.awayM / 1000 <= published.waitMin)) return { kind: "distance", awayM: moving.awayM, plate: moving.plate };
  return published ? { kind: "timetable", min: published.waitMin, atMin: published.arrivalMin } : { kind: "none" };
}

export function useRiderBoard() {
  const { buses, feed } = useLiveBuses();
  const { pace, trips, since } = usePace();
  const now = useNow(5_000);
  const nowMin = bangkokMinute(now);
  const [ref, setRef] = useState<StopRef>(readStop);
  const [chosen, setChosen] = useState<Dir | null>(null);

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

  const dirs = useMemo(() => boardingDirections(line, ref.index), [line, ref.index]);
  const dir = dirs.length === 1 ? dirs[0]! : chosen;
  const board = useMemo(() => arrivalsAt(placed, ref, pace, now), [placed, ref, pace, now]);
  // Both ways are read, so a rider at a two-way stop sees each time beside where it goes.
  const ways = useMemo(() => dirs.map((d): Way => {
    const times = (at: Stop) => {
      const out: Published[] = [];
      let from = nowMin;
      while (out.length < 3) {
        const next = getNextPublishedArrival(ref.routeId as OperationalRouteId, publishedName(at, d), d, from);
        if (!next) break;
        from += next.waitMin;
        out.push({ arrivalMin: from, waitMin: from - nowMin });
      }
      return out;
    };
    let timetable = times(stop);
    let from: Stop | null = null;
    const back = d === "fwd" ? -1 : 1;
    for (let i = ref.index + back; !line.loop && timetable.length === 0 && line.stops[i]; i += back) {
      from = line.stops[i]!;
      timetable = times(from);
    }
    return { dir: d, rows: board[d], timetable, next: pickNext(board[d], timetable[0] ?? null), from: timetable.length > 0 ? from : null };
  }), [dirs, board, ref.routeId, ref.index, line, stop, nowMin]);
  const way = ways.find((w) => w.dir === dir) ?? null;

  // The age of the DATA, not of the relay. The relay can answer in a second
  // while every bus on it has been silent for an hour.
  const newestFixMs = useMemo(() => {
    let newest = 0;
    for (const b of buses) {
      const t = Date.parse(b.updatedAt);
      if (Number.isFinite(t) && t > newest) newest = t;
    }
    return newest || null;
  }, [buses]);
  const onLine = useMemo(() => new Set(placed.filter((p) => p.line.routeId === ref.routeId).map((p) => p.bus.plate)), [placed, ref.routeId]);

  function choose(nextRef: StopRef) { setRef(nextRef); setChosen(null); saveStop(nextRef); }

  return {
    buses, onLine, now, nowMin, line, stop, stopRef: ref, dirs, dir, ways, way, trips, since, newestFixMs,
    reporting: buses.filter((b) => isOut(readRow(b, now))).length,
    feed: feed.status === "live" || feed.status === "quiet" ? "live" as const : feed.status === "connecting" ? "connecting" as const : "down" as const,
    // The line buses come from one of the operator's two trackers. When that
    // one does not answer, "no bus is on its way" is a claim we cannot make.
    lineFeedDown: feed.sources?.token === false,
    choose, setDir: setChosen,
  };
}
export type RiderBoard = ReturnType<typeof useRiderBoard>;
