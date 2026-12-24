/**
 * One bus, one service day (03:00 to 03:00 Bangkok), from the positions it sent.
 * A line is only drawn between positions that belong together: a silent tracker
 * or an impossible jump leaves a hole.
 */
export type FixRow = {
  plate: string; fix_ms: number; lat: number; lng: number;
  speed_kph: number | null; heading: number | null; odometer_m: number | null; online: number | null;
  route_id: string | null; destination: string | null;
  pax_on_board: number | null; pax_up: number | null; pax_down: number | null;
  feed: string; received_ms: number | null;
};

/** The trackers send about one position a minute. */
export const SILENT_MIN = 4;
const JUMP_KPH = 120;
const JITTER_KM = 0.015;

function stepKm(a: FixRow, b: FixRow): number {
  const kx = 111.32 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((b.lng - a.lng) * kx, (b.lat - a.lat) * 110.54);
}
const minutes = (a: FixRow, b: FixRow) => (b.fix_ms - a.fix_ms) / 60_000;
/** Is it certain the bus drove straight from one to the next? */
const joined = (a: FixRow, b: FixRow) => minutes(a, b) <= SILENT_MIN && stepKm(a, b) <= Math.max(JITTER_KM * 4, (JUMP_KPH / 60) * minutes(a, b));

export type BusDay = {
  fixes: FixRow[];
  /** Stretches of positions with no hole in them. */
  parts: FixRow[][];
  /** Distance over the unbroken stretches. */
  km: number;
  /** Longest silence between two positions, in minutes. */
  longestSilence: { from: number; to: number } | null;
};

export function busDay(rows: readonly FixRow[]): BusDay {
  const fixes = rows
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && Math.abs(r.lat) > 0.1)
    .sort((a, b) => a.fix_ms - b.fix_ms);
  const parts: FixRow[][] = [];
  let km = 0;
  let longestSilence: BusDay["longestSilence"] = null;
  fixes.forEach((fix, i) => {
    const before = fixes[i - 1];
    if (!before || !joined(before, fix)) parts.push([fix]);
    else {
      parts[parts.length - 1]!.push(fix);
      const d = stepKm(before, fix);
      if (d >= JITTER_KM) km += d;
    }
    if (before && minutes(before, fix) > SILENT_MIN && (!longestSilence || fix.fix_ms - before.fix_ms > longestSilence.to - longestSilence.from)) {
      longestSilence = { from: before.fix_ms, to: fix.fix_ms };
    }
  });
  return { fixes, parts, km, longestSilence };
}

/** A counter that never read above zero is no counter. */
export function ridersText(rows: readonly FixRow[]): string {
  const last = rows.at(-1);
  if (!last || !rows.some((r) => (r.pax_on_board ?? 0) > 0 || (r.pax_up ?? 0) > 0 || (r.pax_down ?? 0) > 0)) return "no counter";
  return last.pax_on_board === null ? "not sent" : `${last.pax_on_board} on board`;
}

/** The service day a moment belongs to. */
export const serviceDate = (ms: number) => new Date(ms + 4 * 3_600_000).toISOString().slice(0, 10);
