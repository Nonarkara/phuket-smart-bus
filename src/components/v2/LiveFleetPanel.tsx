import type { LiveFeedStatus, LiveOpsSummary } from "../../engine/liveOps";

export const ROUTE_SHORT: Record<string, string> = {
  "rawai-airport": "Airport line",
  "patong-old-bus-station": "Patong line",
  "dragon-line": "Dragon line",
};

export function seen(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 172800) return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)} days`;
}

function emptyMessage(status: LiveFeedStatus, detail: string | null): string {
  switch (status) {
    case "connecting": return "Connecting to the Phuket Smart Bus tracker…";
    case "quiet": return "Tracker connected — no bus has reported a fix in the last 3 minutes.";
    case "offline": return `Tracker unreachable${detail ? ` — ${detail}` : ""}.`;
    default: return "No buses reporting.";
  }
}

/** One record per real bus: its line, where it's heading, who's on board, and its
 *  trips and km today — all from the trackers. No ฿ per plate: fares on a real
 *  bus would be modelled, and real-fleet screens never put a modelled figure on
 *  a real plate (CLAUDE.md hard rule, 2026-10-05). */
export function LiveFleetPanel({ summary, status, detail }: { summary: LiveOpsSummary; status: LiveFeedStatus; detail: string | null }) {
  const { rows } = summary;
  return (
    <div className="v2-fleet v2-fleet--live">
      <header className="v2-fleet__head">
        <div>
          <span className="v2-fleet__eyebrow">Fleet · live GPS</span>
          <strong className="v2-fleet__title">
            {status === "live" || status === "quiet"
              ? `${summary.busesReporting} reporting · ${summary.busesOnLine} on a line · ${summary.busesMoving} moving`
              : emptyMessage(status, null)}
          </strong>
          <span className="v2-fleet__sub">
            Trips and km count from when this screen opened. On bus: passenger counter only.
          </span>
        </div>
      </header>

      <div className="v2-fleet__list" role="list" aria-label="Live bus readings" tabIndex={0}>
        {rows.map((row) => (
          <div role="listitem" key={row.plate} className={`v2-fleet__live-record ${row.reporting ? "" : "is-silent"}`}>
            <div className="v2-fleet__live-identity">
              <strong className="v2-fleet__plate-live">{row.plate}</strong>
              <span className="v2-fleet__live-route">
                <span className="v2-fleet__route-tag">{row.routeId ? ROUTE_SHORT[row.routeId] : row.reporting ? "Line not known yet" : "No signal"}</span>
                <span className="v2-fleet__route-dir">
                  {!row.reporting ? (row.routeId ? "no signal" : "") : row.destination && row.destination !== "-" ? `→ ${row.destination}` : row.routeId ? "" : row.speedKph > 4 ? "on shared road" : "parked"}
                </span>
              </span>
            </div>
            <dl className="v2-fleet__live-readings">
              <div><dt>Speed</dt><dd>{row.reporting ? `${row.speedKph} km/h` : "—"}</dd></div>
              <div>
                <dt>On bus</dt>
                <dd title={row.paxOnBoard === null ? "Riders not measured" : "Passenger counter"}>
                  {row.paxOnBoard === null ? "—" : row.paxOnBoard}
                </dd>
              </div>
              <div><dt>Seen</dt><dd title={row.reporting ? "Last fix" : "Not reporting — last fix"}>{seen(row.lastSeenSec)}</dd></div>
              <div><dt>Trips</dt><dd>{row.reporting || row.trips > 0 ? row.trips : "—"}</dd></div>
              <div><dt>Km</dt><dd>{row.reporting || row.km > 0 ? row.km.toFixed(1) : "—"}</dd></div>
            </dl>
          </div>
        ))}
        {rows.length === 0 && status !== "connecting" && status !== "offline" && <div className="v2-fleet__empty">{emptyMessage(status, detail)}</div>}
      </div>
    </div>
  );
}
