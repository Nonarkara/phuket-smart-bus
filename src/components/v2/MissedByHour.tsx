import { flightDataGapHours } from "../../engine/opsFlightSchedule";
import { missedToday, twoFigures } from "../../engine/missedToday";

const GAPS = (() => { const g = flightDataGapHours(); return new Set([...g.arr, ...g.dep]); })();

/** The working behind "riders missed so far today": every hour since 03:00, and their sum. */
export function MissedByHour({ simMinutes, against }: { simMinutes: number; against: string }) {
  const { total, hours } = missedToday(simMinutes);
  if (hours.length === 0) return <p>The count for the new day starts at 03:00.</p>;
  const most = Math.max(1, ...hours.map((h) => h.riders));
  return (
    <figure className="now-missed">
      <figcaption>
        About <b>{twoFigures(total).toLocaleString()}</b> riders since 03:00 found no seat, or no bus in time, against {against}. The hours add up to {total.toLocaleString()}. A bus whose tracker was silent counts here as a bus that did not run.
      </figcaption>
      <ol>
        {hours.map((h) => (
          <li key={h.hour}>
            <span>{String(h.hour).padStart(2, "0")}:00</span>
            {h.riders === 0 && GAPS.has(h.hour)
              ? <em>No flight data</em>
              : <><i style={{ width: `${(h.riders / most) * 100}%` }} aria-hidden="true" /><b>{h.riders}</b></>}
          </li>
        ))}
      </ol>
    </figure>
  );
}
