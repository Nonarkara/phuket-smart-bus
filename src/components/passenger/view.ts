/**
 * Where things go on the drawn island: the projection, and how the next bus,
 * its stop and the places down the road share one line of the page.
 *
 * The drawing's units are kilometres: x runs SOUTH from the airport's latitude
 * and y runs WEST from 98.28 E. scripts/build-island.py draws in the same frame.
 */
import type { Dir } from "./arrivals";
import type { Line } from "../v2/fleetRows";

const KM_LAT = 110.57;
const KM_LNG = 110.25;
const LAT0 = 8.108;
const LNG0 = 98.28;

export type Point = { x: number; y: number };
export const toKm = (lat: number, lng: number): Point => ({ x: (LAT0 - lat) * KM_LAT, y: (LNG0 - lng) * KM_LNG });

/** `turned`: north is on the left, so the airport road reads like a line of text. */
export type View = { turned: boolean; k: number; ox: number; oy: number };

export const toPage = (v: View, p: Point): Point =>
  v.turned ? { x: v.ox + p.x * v.k, y: v.oy + p.y * v.k } : { x: v.ox - p.y * v.k, y: v.oy + p.x * v.k };

/** The drawing's paths are in hundredths of a kilometre. */
export function matrixOf(v: View): string {
  const s = v.k / 100;
  return v.turned ? `matrix(${s} 0 0 ${s} ${v.ox} ${v.oy})` : `matrix(0 ${s} ${-s} 0 ${v.ox} ${v.oy})`;
}

/** Degrees to turn a bus drawn nose-right so that it points along its heading. */
export const noseTurn = (v: View, heading: number) => (v.turned ? heading - 180 : heading - 90);

/** Does this way along the line read left to right on the page? */
export function readsRight(line: Pick<Line, "routeId">, turned: boolean, dir: Dir): boolean {
  if (line.routeId === "rawai-airport" && turned) return dir === "fwd";
  return line.routeId === "patong-old-bus-station" ? dir === "rev" : dir === "fwd";
}

/** Fit the line's own extent into a box on the page, north up. */
export function fitLine(line: Pick<Line, "poly">, box: { left: number; right: number; top: number; bottom: number }): View {
  const pts = line.poly.map((p) => toKm(p[0]!, p[1]!));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => -p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((box.right - box.left) / (y1 - y0), (box.bottom - box.top) / (x1 - x0));
  return { turned: false, k, ox: (box.left + box.right) / 2 - ((y0 + y1) / 2) * k, oy: (box.top + box.bottom) / 2 - ((x0 + x1) / 2) * k };
}

/** Text width in ems, as Kanit sets it, so words can be kept apart before they are drawn. */
export function ems(text: string): number {
  let n = 0;
  for (const c of text) {
    if (/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/.test(c)) continue; // Thai marks sit above or below a letter
    n += /[:.,'’ ]/.test(c) ? 0.21 : /[il]/.test(c) ? 0.3 : c === "1" ? 0.34 : /[0-9]/.test(c) ? 0.66 : /[\u3000-\u9FFF\uFF00-\uFFEF]/.test(c) ? 1 : /[mwMW]/.test(c) ? 0.82 : /[A-Z]/.test(c) ? 0.67 : 0.57;
  }
  return n;
}
/** The next bus is set tight, with its unit at a third of its size. */
export const figureEms = (figure: string, unit = "") => ems(figure) - 0.03 * figure.length + (unit ? 0.12 + ems(unit) * 0.36 : 0);

export type Column = { x: number; half: number };
export type Placed<T> = { left: number; size: number; lo: number; hi: number; kept: T[] };

/**
 * One line of the page holds the next bus at the rider's stop and the times
 * down the road, each under its own place. The next bus is as large as the
 * space allows. The side the bus came from is free, so it may spread there. If
 * it would still be smaller than `min`, the nearest place gives way.
 */
export function placeNext<T extends Column>(o: {
  width: number; margin: number; gap: number; stopX: number; right: boolean; columns: T[]; units: number; max: number; min: number;
}): Placed<T> {
  const kept = o.columns.filter((c) => (o.right ? c.x > o.stopX : c.x < o.stopX)).sort((a, b) => (o.right ? a.x - b.x : b.x - a.x));
  for (;;) {
    const next = kept[0];
    const lo = o.right || !next ? o.margin : next.x + next.half + o.gap;
    const hi = !o.right || !next ? o.width - o.margin : next.x - next.half - o.gap;
    const size = Math.min(o.max, (hi - lo) / o.units);
    if (next && size < o.min) { kept.shift(); continue; }
    const wide = size * o.units;
    return { left: Math.max(lo, Math.min(o.stopX - wide / 2, hi - wide)), size, lo, hi, kept };
  }
}
