/** What /ops/dispatch says, worked out from today's record. The rule is shared/dispatch.ts. */
import { busNow, departuresOf, planAhead, uncovered, type BusNow, type End, type Leg, type Road, type Send } from "@shared/dispatch";
import { minPerKm, type Pace } from "@shared/pace";
import { serviceDayWindow, serviceMinute, type ResearchDay } from "@shared/research";
import { hhmm } from "@shared/insights";

export const ENDS = ["A", "R"] as const;
export const END_NAME: Record<End, string> = { A: "Airport", R: "Rawai" };
/** How far ahead the page looks. */
export const AHEAD_MIN = 240;
/** The record is about a minute behind the road. Older than this, the page gives no advice. */
export const STALE_MIN = 12;
const ROUTE = "rawai-airport";

/** The road time the record usually shows at that hour; the line's own middle when an hour is thin. */
export const roadFrom = (pace: Pace, km: number): Road => (from, minute) =>
  (minPerKm(pace, ROUTE, from === "A" ? "fwd" : "rev", Math.floor(minute / 60) % 24) ?? 2.6) * km;

export type Desk = {
  now: number;
  /** Minutes since any bus of the line was heard; null when none was today. */
  behind: number | null;
  buses: BusNow[];
  /** Each bus's last position along the line, km from the airport. */
  at: Map<string, number>;
  last: Record<End, number | null>;
  sends: Send[];
  open: Record<End, number[]>;
};

export function desk(day: ResearchDay, pace: Pace, nowMs: number, rest: number, out: ReadonlySet<string>): Desk | null {
  const line = day.lines.find((l) => l.routeId === ROUTE);
  const window = serviceDayWindow(day.date);
  if (!line || !window) return null;
  const now = serviceMinute(nowMs, window[0]);
  const km = line.lengthM / 1000;
  const road = roadFrom(pace, km);
  const legs: Leg[] = [];
  const buses: BusNow[] = [];
  const at = new Map<string, number>();
  let heard = -Infinity;
  for (const b of line.buses) {
    const recorded = line.departures.filter((d) => d.plate === b.plate).map((d) => ({ end: (d.dir === "fwd" ? "A" : "R") as End, at: serviceMinute(d.departMs, window[0]) }));
    const state = busNow(b.plate, b.points, km, now, road);
    if (state) buses.push(state);
    // A bus that only drove to its waiting place has not left.
    legs.push(...departuresOf(b.points, km, recorded).filter((l) => !(state?.state === "here" && l.end === state.end && l.at >= state.since)));
    const p = b.points.at(-1);
    if (p) { at.set(b.plate, p[1]); heard = Math.max(heard, p[0]); }
  }
  const last = Object.fromEntries(ENDS.map((e) => [e, legs.filter((l) => l.end === e).reduce<number | null>((m, l) => Math.max(m ?? 0, l.at), null)])) as Desk["last"];
  const sends = planAhead({ now, buses: buses.filter((b) => !out.has(b.plate)), last, rest, road, ahead: AHEAD_MIN });
  return {
    now, behind: Number.isFinite(heard) ? Math.max(0, now - heard) : null, buses, at, last, sends,
    open: { A: uncovered("A", sends, now, now + AHEAD_MIN), R: uncovered("R", sends, now, now + AHEAD_MIN) },
  };
}

/** Is this bus ready, resting, or still on the road? */
export function stateText(s: Send, now: number): string {
  if (s.later) return `back ${hhmm(s.here)}`;
  if (s.here > now) return `due ${hhmm(s.here)}`;
  const min = Math.round(now - s.here);
  return `here ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`}`;
}

/** The list a dispatcher sends to the drivers. Thai first, because the drivers read Thai. */
export function message(d: Desk): string {
  const block = (end: End, title: string) => {
    const rows = d.sends.filter((s) => s.end === end && !s.later);
    return rows.length ? [title, ...rows.map((s) => `${hhmm(s.at)}  ${s.plate}`)].join("\n") : null;
  };
  return [`ปล่อยรถ / Buses to send, ${hhmm(d.now)}`, block("A", "สนามบิน → ราไวย์ / Airport → Rawai"), block("R", "ราไวย์ → สนามบิน / Rawai → Airport")].filter(Boolean).join("\n\n");
}
