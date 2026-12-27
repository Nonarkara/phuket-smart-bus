import { appPath } from "../../lib/paths";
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

const buses = (n: number) => `${n} ${n === 1 ? "bus" : "buses"}`;

/** One record per real bus that is sending: its line, where it's heading, its speed,
 *  and its trips and km — all from the trackers. No ฿ per plate: fares on a real bus
 *  would be modelled, and real-fleet screens never put a modelled figure on a real
 *  plate (CLAUDE.md hard rule, 2026-10-05). A silent bus has one fact, when it was
 *  last heard, so it gets one line and not an empty record. */
export function LiveFleetPanel({ summary, status, detail }: { summary: LiveOpsSummary; status: LiveFeedStatus; detail: string | null }) {
  const heard = summary.rows.filter((r) => r.reporting);
  const silent = summary.rows.filter((r) => !r.reporting).sort((a, b) => a.lastSeenSec - b.lastSeenSec);
  const groups = [
    { name: "Last heard within a day", rows: silent.filter((r) => r.lastSeenSec < 86_400) },
    { name: "Silent for a day or more", rows: silent.filter((r) => r.lastSeenSec >= 86_400) },
  ].filter((g) => g.rows.length > 0);
  // The passenger column stands only where a counter reports: no counter is not an empty bus.
  const counted = heard.some((r) => r.paxOnBoard !== null);
  return (
    <div className="lf">
      <p className="lf-sum"><b>{status === "live" || status === "quiet"
        ? `${buses(summary.busesReporting)} heard, ${summary.busesOnLine} on a line, ${summary.busesMoving} moving`
        : emptyMessage(status, detail)}</b></p>
      {heard.length > 0 && (
        <div className="lf-scroll" tabIndex={0} role="region" aria-label="Buses heard now">
          <table>
            <thead><tr><th scope="col">Bus</th><th scope="col">Line</th><th scope="col">Going to</th><th scope="col" className="is-num">Speed</th>{counted && <th scope="col" className="is-num">On board</th>}<th scope="col" className="is-num">Heard</th><th scope="col" className="is-num">Trips</th><th scope="col" className="is-num">Kilometres</th></tr></thead>
            <tbody>
              {heard.map((r) => (
                <tr key={r.plate}>
                  <th scope="row"><a href={`${appPath("/fleet/raw")}?bus=${encodeURIComponent(r.plate)}`}>{r.plate}</a></th>
                  <td>{r.routeId ? ROUTE_SHORT[r.routeId] : "Not known yet"}</td>
                  <td>{r.destination && r.destination !== "-" ? r.destination : "Unknown"}</td>
                  <td className="is-num">{r.speedKph} km/h</td>
                  {counted && <td className="is-num">{r.paxOnBoard ?? "no counter"}</td>}
                  <td className="is-num">{seen(r.lastSeenSec)} ago</td>
                  <td className="is-num">{r.trips}</td>
                  <td className="is-num">{r.km.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {heard.length > 0 && <p className="nb-quiet">Trips and kilometres count from when this screen opened.</p>}
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name}>
          <h3>{g.name}: {buses(g.rows.length)}</h3>
          <ul>{g.rows.map((r) => <li key={r.plate}><a href={`${appPath("/fleet/raw")}?bus=${encodeURIComponent(r.plate)}`}>{r.plate}</a> <span className="nb-quiet">{seen(r.lastSeenSec)}</span></li>)}</ul>
        </section>
      ))}
    </div>
  );
}
