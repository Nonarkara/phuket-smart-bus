/**
 * One recorded trip, made continuous. The tracker sent a position about once a
 * minute; between two of them the bus is drawn on a smooth curve that passes
 * through both, never runs backwards and never leaves the recorded positions.
 */
import type { TripFix } from "./world";

export class Trip {
  readonly seconds: number;
  /** Metres per second at each position, held low enough that the curve cannot turn back. */
  private slope: number[];
  constructor(readonly fixes: readonly TripFix[]) {
    const run = fixes.slice(1).map((b, i) => (b[1] - fixes[i]![1]) / (b[0] - fixes[i]![0]));
    this.slope = fixes.map(([, , kph], i) => Math.min(kph / 3.6, 3 * Math.min(run[i - 1] ?? Infinity, run[i] ?? Infinity)));
    this.seconds = fixes.at(-1)![0];
  }
  private piece(sec: number) {
    let lo = 0, hi = this.fixes.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (this.fixes[mid]![0] <= sec) lo = mid; else hi = mid; }
    return lo;
  }
  at(sec: number): { m: number; kph: number } {
    const t = Math.min(this.seconds, Math.max(0, sec)), i = this.piece(t);
    const [t0, m0] = this.fixes[i]!, [t1, m1] = this.fixes[i + 1]!;
    const h = t1 - t0, u = (t - t0) / h, a = this.slope[i]! * h, b = this.slope[i + 1]! * h, d = m1 - m0;
    const c = 3 * d - 2 * a - b, e = a + b - 2 * d;
    return { m: m0 + u * (a + u * (c + u * e)), kph: Math.max(0, ((a + u * (2 * c + 3 * u * e)) / h) * 3.6) };
  }
  /** The second at which the bus first stood at this place on the road. */
  when(m: number): number {
    let lo = 0, hi = this.seconds;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (this.at(mid).m < m) lo = mid; else hi = mid; }
    return hi;
  }
}
