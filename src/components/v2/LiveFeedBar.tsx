import type { LiveFeedStatus } from "../../engine/liveOps";

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
}

type Props = {
  status: LiveFeedStatus;
  detail: string | null;
  feedAgeSec: number | null;
  busesReporting: number;
  observedSinceMin: number | null;
  countersOnline: boolean;
  serviceBasis: string;
  onOpenDevices: () => void;
};

/** Replaces the replay timebar in LIVE: no scrubber, no speeds — the clock is
 *  the real one. Says plainly where the numbers come from and how fresh they are. */
export function LiveFeedBar({ status, detail, feedAgeSec, busesReporting, observedSinceMin, countersOnline, serviceBasis, onOpenDevices }: Props) {
  const headline =
    status === "live" ? `${busesReporting} bus${busesReporting === 1 ? "" : "es"} reporting`
      : status === "quiet" ? "Tracker connected · no bus reporting now"
        : status === "connecting" ? "Connecting to the Phuket Smart Bus tracker…"
          : "Tracker unreachable";

  return (
    <div className={`v2-timebar v2-livebar v2-livebar--${status}`} role="status">
      <span className="v2-livebar__dot" aria-hidden="true" />
      <strong className="v2-livebar__headline">{headline}</strong>
      {feedAgeSec !== null && <span className="v2-livebar__meta">feed {feedAgeSec}s old</span>}
      {observedSinceMin !== null && <span className="v2-livebar__meta">observed since {hhmm(observedSinceMin)}</span>}
      {status === "offline" && detail && <span className="v2-livebar__meta v2-livebar__meta--warn">{detail}</span>}
      {/* The basis and the action that belongs with it are ONE thing. As two
          loose children of the strip they were placed independently: the
          basis took a whole line by itself — 624px of prose in a 342px
          strip on a phone — and the DEVICES action was pushed onto a line
          of its own below it. Grouped, they wrap as one unit and the
          basis gives way instead of the line. */}
      <span className="v2-livebar__foot">
        <span className="v2-livebar__basis">
          Fleet &amp; positions: GPS · Service: {serviceBasis} · Demand, queues &amp; dispatch: model · Riders:{" "}
          {countersOnline ? "counted where available, else modelled" : "modelled — no counter reports"}
        </span>
        <button type="button" className="v2-timebar__speed" onClick={onOpenDevices} title="Direct GPS device ingest console">
          DEVICES
        </button>
      </span>
    </div>
  );
}
