/**
 * The words the monitor uses for what the record says about service.
 *
 * One place, so the wall, the fleet screen and the phone briefing cannot
 * phrase the same fact three ways. Rules, from the plan:
 *   - an absence in the record is "no departure recorded", never "did not run":
 *     a tracker that goes quiet looks the same as a bus that never left;
 *   - riders are "no counter", never zero.
 */
import type { AirportService, DirectionService } from "./liveService";

export function hhmm(min: number): string {
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
}

/** "52 min since last · usual 45". Null when no gap is open. */
export function gapText(dir: DirectionService): string | null {
  const g = dir.gapNow;
  if (!g) return null;
  const usual = g.usualMin === null ? "" : `, usually ${Math.round(g.usualMin)}`;
  return `${g.sinceMin} min since the last bus${usual}${g.long ? ": long" : ""}`;
}

/** "9 so far, usual 11". Null without a baseline of three days. Days behind it are in `title`. */
export function vsUsualText(dir: DirectionService): string | null {
  const v = dir.vsUsual;
  if (!v) return null;
  return `usually ${Math.round(v.usual)} by now`;
}

/** "2 published departures have no departure recorded: 09:00, 10:30". Null when none, or when the record cannot say. */
export function unrecordedText(dir: DirectionService, limit = 4): string | null {
  const u = dir.unrecordedMin;
  if (!u || u.length === 0) return null;
  const shown = u.slice(0, limit).map(hhmm).join(", ");
  const more = u.length > limit ? ` and ${u.length - limit} more` : "";
  return `${u.length} printed ${u.length === 1 ? "departure was" : "departures were"} not seen: ${shown}${more}`;
}

/** One line for the wall: how many published departures have no departure recorded, and how many short runs. Null when there is nothing to say. */
export function absenceSummary(service: AirportService): string | null {
  const n = (service.southbound.unrecordedMin?.length ?? 0) + (service.northbound.unrecordedMin?.length ?? 0);
  const parts: string[] = [];
  if (n > 0) parts.push(`${n} printed ${n === 1 ? "departure" : "departures"} not seen`);
  const s = service.shortRuns.length;
  if (s > 0) parts.push(`${s} ${s === 1 ? "run" : "runs"} stopped short of Rawai`);
  return parts.length ? parts.join(", ") : null;
}

/** What is known about passenger counters today. Riders stay unknown until one has counted. */
export function counterText(c: AirportService["counters"]): string {
  if (c === null) return "Passenger counters: no day ledger to read, so riders stay unknown.";
  if (c.reporting === 0) return "Passenger counters: none has read above zero today. No counter, so riders stay unknown.";
  return `Passenger counters: ${c.reporting}${c.tracked ? ` of ${c.tracked}` : ""} buses have read above zero today.`;
}
