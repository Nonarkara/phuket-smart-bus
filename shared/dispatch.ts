/**
 * Dispatch on the airport line: which bus leaves next from each end, and when.
 * Pure, in minutes of the service day. The live page (/ops/dispatch) and the
 * test on recorded days (scripts/build-dispatch.mts) call the same rule, so the
 * result the page quotes belongs to the advice the page gives.
 *
 * THE RULE
 *   Look at every bus that is at this end or on its way here, in the order each
 *   is ready to leave. Give the next bus the smallest gap that the later ones can
 *   also keep. If a bus is late, the ones before it are held a little, so one
 *   long wait becomes several ordinary ones. The bus standing longest goes first.
 *   A bus never leaves before a printed time, and at most HOLD_MIN after one.
 *
 * WHAT IT CANNOT KNOW
 *   Whether a standing bus is charging or its driver is resting, and which bus
 *   has finished for the day. The rest is the reader's to set, and a bus can be
 *   taken out.
 */
import { PUBLISHED_DEPARTURES } from "./serviceRecord.js";

/** The airport end, or Rawai's. */
export type End = "A" | "R";
export const OTHER: Record<End, End> = { A: "R", R: "A" };
export const WAY: Record<End, "fwd" | "rev"> = { A: "fwd", R: "rev" };
export const PRINTED: Record<End, number[]> = { A: PUBLISHED_DEPARTURES.fwd, R: PUBLISHED_DEPARTURES.rev };

/** No two buses closer than this from one end: the usual printed gap. */
export const MIN_GAP = 30;
/** A bus may leave this long after a printed time, and never before one. */
export const HOLD_MIN = 15;
/** This close to the last printed departure, the buses left are spread to reach it. */
const EVENING_MIN = 180;
export const REST_CHOICES = [30, 45, 60] as const;

/** Minutes on the road for a bus leaving an end at a minute of the day. */
export type Road = (from: End, minute: number) => number;

/** The gap to give the next bus, from when each bus here or on its way is ready (in order). */
export function nextGap(last: number, all: readonly number[], end: End): number {
  let gap = MIN_GAP;
  const close = PRINTED[end].at(-1)!;
  // A bus that will be ready only after the last printed departure is no help to anybody waiting before it.
  const ready = all.filter((r) => r <= close + HOLD_MIN);
  ready.forEach((r, i) => { gap = Math.max(gap, (r - last) / (i + 1)); });
  if (ready.length && close > last && close - last < EVENING_MIN) gap = Math.max(gap, (close - last) / ready.length);
  return gap;
}

/** The first minute from `t` on at which a bus may leave: inside the hold after a printed time. Null after the last one. */
export function allowedFrom(end: End, t: number): number | null {
  for (const p of PRINTED[end]) if (t <= p + HOLD_MIN) return Math.max(t, p);
  return null;
}

// ── a bus's day, from its recorded positions ────────────────────────────────
/** Within this of an end of the line, in km, a bus is at that end (END_ZONE_M in research.ts). */
const ZONE_KM = 1;
/** A bus that went farther than this from an end was on a run, not at its waiting place. */
const RUN_KM = 15;
export type Visit = { end: End; from: number; to: number };
export type Leg = { at: number; end: End };
type Points = readonly (readonly [number, number])[];

/** When a bus stood at each end. Driving to a waiting place near the end and back is one stay. */
export function visitsOf(points: Points, km: number): { visits: Visit[]; tailKm: number } {
  const visits: Visit[] = [];
  let far = 0;
  for (const [m, k] of points) {
    const end: End | null = k <= ZONE_KM ? "A" : k >= km - ZONE_KM ? "R" : null;
    const here = visits.at(-1);
    if (end) {
      if (here?.end === end && far < RUN_KM) here.to = m;
      else visits.push({ end, from: m, to: m });
      far = 0;
    } else if (here) far = Math.max(far, here.end === "A" ? k : km - k);
  }
  return { visits, tailKm: far };
}

/** Every departure of a bus: the recorded ones, and the ones the tracker missed but whose run was seen. */
export function departuresOf(points: Points, km: number, recorded: readonly Leg[]): Leg[] {
  const { visits, tailKm } = visitsOf(points, km);
  const out = visits.filter((_, i) => i < visits.length - 1 || tailKm >= RUN_KM).map((v) => ({ at: v.to, end: v.end }));
  for (const r of recorded) if (!out.some((o) => o.end === r.end && Math.abs(o.at - r.at) < 25)) out.push(r);
  return out.sort((a, b) => a.at - b.at);
}

// ── now ─────────────────────────────────────────────────────────────────────
/** A tracker silent this long on the road is not counted on. At an end, engines and trackers sleep. */
const SILENT_MIN = 20;
/** A parked bus not heard from for this long may have gone home. */
const ASLEEP_MIN = 240;
/** Farther than this from the end it stood at, a bus has left. */
const LEFT_KM = 5;

export type BusNow =
  | { plate: string; state: "here"; end: End; since: number; seen: number }
  | { plate: string; state: "coming"; end: End; arrives: number; kmLeft: number; seen: number }
  | { plate: string; state: "silent"; seen: number; km: number };

export function busNow(plate: string, points: Points, km: number, now: number, road: Road): BusNow | null {
  const last = points.at(-1);
  if (!last) return null;
  const [seen, k] = last;
  const { visits, tailKm } = visitsOf(points, km);
  const stay = visits.at(-1);
  // At an end, or at a waiting place close to it. A bus pulling away after a real stay is on the road.
  const pulling = stay && tailKm > ZONE_KM && stay.to - stay.from >= 12 && now - stay.to < 12;
  if (stay && tailKm < LEFT_KM && !pulling && now - seen < ASLEEP_MIN) return { plate, state: "here", end: stay.end, since: stay.from, seen };
  if (now - seen > SILENT_MIN) return { plate, state: "silent", seen, km: k };
  // Which way: the way the last few kilometres went, else away from the end it was last at.
  const back = [...points].reverse().find(([, q]) => Math.abs(q - k) >= 1);
  const south = stay && !back ? stay.end === "A" : back ? k > back[1] : null;
  if (south === null) return null;
  const end: End = south ? "R" : "A";
  const kmLeft = south ? km - k : k;
  return { plate, state: "coming", end, arrives: seen + (kmLeft / km) * road(OTHER[end], seen), kmLeft, seen };
}

export type Send = {
  plate: string;
  end: End;
  /** When it should leave, and the printed time it leaves for. */
  at: number;
  printed: number;
  /** When it is at the end, and when it has rested. */
  here: number;
  ready: number;
  /** Minutes since the bus before it from this end; null for the first of the day. */
  gap: number | null;
  /** Not on the way here yet: it still has to leave the other end first. */
  later: boolean;
};

/**
 * The next departures from both ends, `ahead` minutes on. A bus sent from one
 * end is counted again at the other when it can be there and rested.
 */
export function planAhead({ now, buses, last, rest, road, ahead = 240 }: {
  now: number; buses: readonly BusNow[]; last: Record<End, number | null>; rest: number; road: Road; ahead?: number;
}): Send[] {
  type Waiting = { plate: string; here: number; ready: number; later: boolean };
  const queue: Record<End, Waiting[]> = { A: [], R: [] };
  for (const b of buses) {
    if (b.state === "silent") continue;
    const here = b.state === "here" ? b.since : b.arrives;
    queue[b.end].push({ plate: b.plate, here, ready: here + rest, later: false });
  }
  const before = { ...last };
  const out: Send[] = [];
  const next = (end: End) => {
    const q = queue[end].sort((a, b) => a.ready - b.ready);
    if (!q.length) return null;
    const due = before[end] === null ? now : before[end]! + nextGap(before[end]!, q.map((b) => Math.max(now, b.ready)), end);
    const at = allowedFrom(end, Math.ceil(Math.max(now, q[0]!.ready, due)));
    return at === null || at > now + ahead ? null : { end, at, bus: q[0]! };
  };
  for (let i = 0; i < 80; i++) {
    const [a, r] = [next("A"), next("R")];
    const go = a && (!r || a.at <= r.at) ? a : r;
    if (!go) break;
    const { end, at, bus } = go;
    queue[end].shift();
    out.push({ plate: bus.plate, end, at, printed: PRINTED[end].filter((p) => p <= at).at(-1)!, here: bus.here, ready: bus.ready, gap: before[end] === null ? null : at - before[end]!, later: bus.later });
    before[end] = at;
    const there = at + road(end, at);
    queue[OTHER[end]].push({ plate: bus.plate, here: there, ready: there + rest, later: true });
  }
  return out;
}

/** Printed times ahead that no planned bus leaves for. */
export function uncovered(end: End, sends: readonly Send[], now: number, until: number): number[] {
  const taken = new Set(sends.filter((s) => s.end === end).map((s) => s.printed));
  return PRINTED[end].filter((p) => p > now && p <= until && !taken.has(p));
}
