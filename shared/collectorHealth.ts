/**
 * The collector's heartbeat: did the record last save, and if not, why.
 *
 * Until now a stopped collector looked exactly like a quiet day. The cron
 * swallowed every failure, the tick returned its reason only to a caller that
 * threw it away, and the only sign was a coverage column a person had to read.
 * The tick now writes this record on EVERY attempt, success or not, and
 * `/api/collect/health` judges it against the clock.
 *
 * One KV key, one writer (the tick). Reads are public and carry no secrets.
 */
import type { FleetKv } from "./recordFleet.js";

export const HEALTH_KEY = "health:collector";

/** The cron pokes twice a minute; a record older than this has missed several. */
export const LAGGING_AFTER_MS = 3 * 60_000;
/** Silent for this long and today's counts are missing a real stretch. */
export const SILENT_AFTER_MS = 10 * 60_000;

export type TickOutcome =
  | "recorded" // sample accepted and written
  | "recent" // a second poke inside the gap; nothing to write, nothing wrong
  | "no-vehicles" // trackers answered with no buses on the island
  | "tracker-down" // neither tracker answered
  | "no-kv"; // the ledger binding is missing

export type CollectorHealth = {
  /** Last time a tick reached the route at all. */
  lastAttemptMs: number | null;
  /** Last time the ledger accepted a sample. */
  lastRecordedMs: number | null;
  /** Last time a tracker answered with buses, recorded or not. */
  lastTrackerOkMs: number | null;
  lastOutcome: TickOutcome | null;
  /** Ticks in a row that did not record, excluding `recent` (a double poke is not a failure). */
  consecutiveMisses: number;
  /** Research-archive (D1) writes that failed since the record began. */
  archiveFailures: number;
  lastArchiveError: string | null;
  lastArchiveErrorMs: number | null;
};

export const emptyHealth = (): CollectorHealth => ({
  lastAttemptMs: null,
  lastRecordedMs: null,
  lastTrackerOkMs: null,
  lastOutcome: null,
  consecutiveMisses: 0,
  archiveFailures: 0,
  lastArchiveError: null,
  lastArchiveErrorMs: null,
});

export type TickReport = {
  outcome: TickOutcome;
  trackerAnswered: boolean;
  /** Set when the D1 write threw; absent when it succeeded or was not attempted. */
  archiveError?: string;
};

/** Pure: the next health from the last one and what this tick did. */
export function applyTick(prev: CollectorHealth | null, report: TickReport, nowMs: number): CollectorHealth {
  const h = { ...emptyHealth(), ...(prev ?? {}) };
  h.lastAttemptMs = nowMs;
  h.lastOutcome = report.outcome;
  if (report.trackerAnswered) h.lastTrackerOkMs = nowMs;
  if (report.outcome === "recorded") {
    h.lastRecordedMs = nowMs;
    h.consecutiveMisses = 0;
  } else if (report.outcome !== "recent") {
    h.consecutiveMisses += 1;
  }
  if (report.archiveError) {
    h.archiveFailures += 1;
    h.lastArchiveError = report.archiveError.slice(0, 200);
    h.lastArchiveErrorMs = nowMs;
  }
  return h;
}

/** Best effort: a failed heartbeat must never fail the sample it describes. */
export async function recordHeartbeat(kv: FleetKv, report: TickReport, nowMs: number): Promise<CollectorHealth | null> {
  try {
    const prev = (await kv.get(HEALTH_KEY, "json")) as CollectorHealth | null;
    const next = applyTick(prev && typeof prev === "object" ? prev : null, report, nowMs);
    await kv.put(HEALTH_KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

export type HealthState = "ok" | "lagging" | "silent" | "unknown";

export type HealthVerdict = {
  state: HealthState;
  /** Whole minutes since the record last saved; null when it never has. */
  minutesSinceSave: number | null;
  /** Why it is not saving, in the words a person reads; null when ok. */
  because: "trackers-not-answering" | "no-buses-on-island" | "ledger-missing" | "collector-not-calling" | null;
  archiveFailures: number;
  health: CollectorHealth | null;
};

/**
 * Judge the heartbeat against the clock. The record's age decides the state;
 * the last outcome only explains it. "Collector not calling" is the one the
 * cron used to hide: no attempt at all, so there is no outcome to blame.
 */
export function judgeHealth(h: CollectorHealth | null, nowMs: number): HealthVerdict {
  if (!h || h.lastAttemptMs === null) {
    return { state: "unknown", minutesSinceSave: null, because: null, archiveFailures: 0, health: h };
  }
  const saveAge = h.lastRecordedMs === null ? Infinity : nowMs - h.lastRecordedMs;
  const attemptAge = nowMs - h.lastAttemptMs;
  const state: HealthState = saveAge >= SILENT_AFTER_MS ? "silent" : saveAge >= LAGGING_AFTER_MS ? "lagging" : "ok";
  let because: HealthVerdict["because"] = null;
  if (state !== "ok") {
    if (attemptAge >= LAGGING_AFTER_MS) because = "collector-not-calling";
    else if (h.lastOutcome === "tracker-down") because = "trackers-not-answering";
    else if (h.lastOutcome === "no-vehicles") because = "no-buses-on-island";
    else if (h.lastOutcome === "no-kv") because = "ledger-missing";
  }
  return {
    state,
    minutesSinceSave: Number.isFinite(saveAge) ? Math.floor(saveAge / 60_000) : null,
    because,
    archiveFailures: h.archiveFailures,
    health: h,
  };
}
