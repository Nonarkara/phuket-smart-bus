/**
 * A recorded day driven again with the dispatch rule (shared/dispatch.ts).
 *
 * Every bus makes exactly the runs it made that day, in the same order, on the
 * same road (that day's own running times), and its last run leaves no later
 * than it did. Only the minute each run leaves is chosen again. The rule sees
 * what a dispatcher would see at that minute: who is here, who is coming, and
 * how long the road usually takes at that hour in the four weeks before.
 */
import { allowedFrom, departuresOf, HOLD_MIN, nextGap, PRINTED, visitsOf, WAY, type End, type Leg, type Road } from "@shared/dispatch";
import { median, quantile } from "@shared/serviceQuality";

export type BusDay = { plate: string; legs: Leg[]; /** At its first end from. */ from: number; /** It drove there first, so it rests before leaving. */ came: boolean };
export type Run = { from: End; at: number; minutes: number };
export type RecordedDay = { date: string; buses: BusDay[]; runs: Run[] };

type SourceBus = { plate: string; points: [number, number][] };
export function recordedDay(date: string, km: number, buses: SourceBus[], recorded: (Leg & { plate: string })[]): RecordedDay {
  const out: RecordedDay = { date, buses: [], runs: [] };
  for (const { plate, points } of buses) {
    const legs = departuresOf(points, km, recorded.filter((r) => r.plate === plate));
    const { visits } = visitsOf(points, km);
    visits.forEach((v, i) => {
      const n = visits[i + 1];
      if (n && n.end !== v.end && n.from - v.to > 80 && n.from - v.to < 260) out.runs.push({ from: v.end, at: v.to, minutes: n.from - v.to });
    });
    const first = legs[0];
    if (!first) continue;
    const stay = visits.filter((v) => v.end === first.end && v.from <= first.at + 1).at(-1);
    const came = !!stay && stay.from > points[0]![0] + 20;
    out.buses.push({ plate, legs, from: came ? stay.from : first.at, came });
  }
  out.runs.sort((a, b) => a.at - b.at);
  return out;
}

/** The usual road time by the hour, from the days before. */
export function usualRoad(days: readonly RecordedDay[]): Road {
  const by = new Map<string, number[]>();
  for (const d of days) for (const r of d.runs) for (const k of [r.from, `${r.from}${Math.floor(r.at / 60)}`]) by.set(k, [...(by.get(k) ?? []), r.minutes]);
  const mid = new Map([...by].filter(([k, v]) => k.length === 1 || v.length >= 3).map(([k, v]) => [k, median(v)!]));
  return (from, minute) => mid.get(`${from}${Math.floor(minute / 60)}`) ?? mid.get(from) ?? 150;
}

/** That day's own road: between the runs that left before and after. */
export function roadThatDay(day: RecordedDay): Road {
  const of = { A: day.runs.filter((r) => r.from === "A"), R: day.runs.filter((r) => r.from === "R") };
  return (from, minute) => {
    const after = of[from].find((r) => r.at >= minute), before = of[from].filter((r) => r.at < minute).at(-1);
    if (!after || !before) return (after ?? before)?.minutes ?? 150;
    return before.minutes + ((after.minutes - before.minutes) * (minute - before.at)) / (after.at - before.at);
  };
}

export type Left = Record<End, number[]>;
export const asDriven = (day: RecordedDay): Left => {
  const all = day.buses.flatMap((b) => b.legs);
  const of = (end: End) => all.filter((l) => l.end === end).map((l) => l.at).sort((a, b) => a - b);
  return { A: of("A"), R: of("R") };
};

/** The day again, minute by minute, with the rule choosing. */
export function replay(day: RecordedDay, usual: Road, rest: number): Left {
  const real = roadThatDay(day);
  const left: Left = { A: [], R: [] };
  const buses = day.buses.map((b) => {
    // What each run takes until the bus can leave again: never longer than it really took.
    const turn = (i: number, road: Road, at: number) => {
      const [leg, next] = [b.legs[i]!, b.legs[i + 1]!];
      const took = next.at - leg.at;
      return next.end === leg.end ? took : Math.min(took, road(leg.end, at) + rest);
    };
    // The latest each run may leave so that the last one is not later than it was.
    const latest = b.legs.map((l) => l.at);
    for (let i = b.legs.length - 2; i >= 0; i--) latest[i] = latest[i + 1]! - turn(i, usual, b.legs[i]!.at);
    const ready = b.came ? Math.min(b.legs[0]!.at, b.from + rest) : b.legs[0]!.at;
    return { legs: b.legs, latest, turn, i: 0, /** seen coming from this minute */ known: b.came ? b.from - 90 : 0, ready, guess: ready };
  });
  type Bus = (typeof buses)[number];
  const go = (b: Bus, end: End, t: number) => {
    left[end].push(t);
    if (b.i < b.legs.length - 1) {
      b.guess = t + b.turn(b.i, usual, t);
      b.ready = t + b.turn(b.i, real, t);
      b.known = t;
    }
    b.i++;
  };
  for (let t = 300; t < 1600; t++) {
    for (const end of ["A", "R"] as const) {
      const here = buses.filter((b) => b.legs[b.i]?.end === end && b.known <= t);
      const must = here.filter((b) => b.ready <= t && b.latest[b.i]! <= t && t >= PRINTED[end][0]!);
      if (must.length) { must.forEach((b) => go(b, end, t)); continue; }
      const queue = here.map((b) => ({ b, at: b.ready <= t ? b.ready : Math.max(t + 1, b.guess) })).sort((a, b) => a.at - b.at);
      const first = queue[0];
      if (!first || first.at > t || allowedFrom(end, t) !== t) continue;
      const last = left[end].at(-1);
      if (last === undefined || t >= last + nextGap(last, queue.map((q) => q.at), end) - 0.5) go(first.b, end, t);
    }
  }
  return left;
}

export const LONG = 60;
/** The waits of one end between the first and the last bus as driven, so both versions answer for the same hours. */
export function waitsOf(times: readonly number[], first: number, last: number): number[] {
  const t = [first, ...times.filter((m) => m > first && m < last), last];
  return t.slice(1).map((m, i) => m - t[i]!);
}
export const long = (waits: readonly number[]) => waits.filter((w) => w > LONG).length;
/** What somebody who turns up at any minute waits, on average. */
export const turnUp = (waits: readonly number[]) => waits.reduce((a, w) => a + w * w, 0) / waits.reduce((a, w) => a + w, 0) / 2;
export { HOLD_MIN, quantile, WAY };
