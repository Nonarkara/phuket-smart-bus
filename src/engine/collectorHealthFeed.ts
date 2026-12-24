import { useEffect, useState } from "react";

/**
 * Is the archive saving? One shared poll of /api/collect/health, ref-counted
 * like the weather feed: it runs only while a screen that reads it is mounted.
 * A failed read is "could not check" (null), never "ok" and never "silent":
 * the check failing says nothing about the record.
 */
export type RecordHealth = {
  state: "ok" | "lagging" | "silent" | "unknown";
  because: "trackers-not-answering" | "no-buses-on-island" | "ledger-missing" | "collector-not-calling" | null;
  lastRecordedAt: string | null;
  minutesSinceSave: number | null;
  archiveFailures: number;
};

const POLL_MS = 60_000;
/** A reading older than this is not shown as current. */
const KEEP_MS = 3 * 60_000;

type State = { data: RecordHealth | null; at: number };
let state: State = { data: null, at: 0 };
let timer: ReturnType<typeof setInterval> | null = null;
let users = 0;
const listeners = new Set<(s: State) => void>();

async function poll() {
  try {
    const res = await fetch("/api/collect/health", { cache: "no-store" });
    // 503 still carries a verdict (ledger missing); anything unreadable is "could not check".
    const body = (await res.json()) as Partial<RecordHealth> & { state?: string };
    if (body && typeof body.state === "string") {
      state = { data: body as RecordHealth, at: Date.now() };
    } else if (Date.now() - state.at > KEEP_MS) state = { data: null, at: state.at };
  } catch {
    if (Date.now() - state.at > KEEP_MS) state = { data: null, at: state.at };
  }
  listeners.forEach((l) => l(state));
}

export function useRecordHealth(): RecordHealth | null {
  const [s, setS] = useState<State>(state);
  useEffect(() => {
    listeners.add(setS);
    if (users++ === 0) {
      void poll();
      timer = setInterval(poll, POLL_MS);
    } else setS(state);
    return () => {
      listeners.delete(setS);
      if (--users === 0 && timer) { clearInterval(timer); timer = null; }
    };
  }, []);
  return s.data && Date.now() - s.at <= KEEP_MS ? s.data : null;
}

const REASON: Record<NonNullable<RecordHealth["because"]>, string> = {
  "trackers-not-answering": "the trackers are not answering",
  "no-buses-on-island": "no bus reported on the island",
  "ledger-missing": "the archive cannot be reached",
  "collector-not-calling": "the collector has not called",
};

/** Bangkok wall clock of an ISO instant, "HH:MM". */
function bangkokClock(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * The one sentence the wall may say about the record, or null when there is
 * nothing to say. Unknown and could-not-check say nothing: silence about the
 * check is not a finding about the record.
 */
export function recordNotice(h: RecordHealth | null): string | null {
  if (!h || h.state === "ok" || h.state === "unknown") return null;
  const when = h.lastRecordedAt ? bangkokClock(h.lastRecordedAt) : null;
  const why = h.because ? ` (${REASON[h.because]})` : "";
  if (h.state === "lagging") return when ? `The record is running behind: last saved ${when}${why}.` : `The record is running behind${why}.`;
  return when
    ? `The record stopped saving at ${when}${why}. Runs and counts for that stretch are missing, not zero.`
    : `The record has not saved yet today${why}. Runs and counts are missing, not zero.`;
}
