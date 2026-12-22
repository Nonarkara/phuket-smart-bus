import type { AirportService } from "../../engine/liveService";
import { absenceSummary, counterText, gapText, hhmm, unrecordedText, vsUsualText } from "../../engine/serviceReadout";

type Props = {
  service: AirportService | null;
  status: "idle" | "live" | "offline";
  error: string | null;
};

/**
 * WHAT THE SERVICE DID — the plan against the record, for the corridor the
 * product is about.
 *
 * This is the answer the wall could not give before. The tracker says where
 * the buses are; the record says which trips they actually ran and how long
 * those trips took; the published timetable says what they were told to do.
 * The three are different facts, and this block puts them side by side
 * without adding them up: the count of recorded departures is a COUNT OF
 * WHAT THE RECORD HOLDS, not a verdict on what ran, and the footnote says so
 * in the same breath.
 */
export function LiveServiceBlock({ service, status, error }: Props) {
  if (!service) {
    return (
      <section className="v2-service v2-service--empty" aria-label="Service today">
        <header className="v2-service__head">
          <span>Service today · airport line</span>
        </header>
        <p className="v2-service__empty">
          {status === "offline"
            ? `The day's record did not answer${error ? ` — ${error}` : ""}.`
            : status === "idle"
              ? "Reading the day's record…"
              : "No record yet."}
        </p>
      </section>
    );
  }

  const heading = status === "offline" ? "Last tracker record · airport line" : "Service today · airport line";
  const rows = [
    { label: "Airport → Rawai", dir: service.southbound },
    { label: "Rawai → Airport", dir: service.northbound },
  ];
  const departed = service.southbound.departed.length + service.northbound.departed.length;
  const arrived = service.southbound.arrived.length + service.northbound.arrived.length;
  const stillDue = service.southbound.stillDue + service.northbound.stillDue;
  const planned = service.southbound.published.length + service.northbound.published.length;

  return (
    <section className="v2-service" aria-label={heading}>
      <header className="v2-service__head">
        <span>{heading}</span>
        <span className="v2-service__head-meta">
          {status === "offline" && `${service.date} · `}
          {departed} departed · {arrived} arrived · {status === "live" && `${stillDue} still due · `}plan {planned} a day
        </span>
      </header>

      <div className="v2-service__rows" role="list">
        {rows.map((row) => (
          <div className="v2-service__row" role="listitem" key={row.label}>
            <span className="v2-service__dir">{row.label}</span>
            <span className="v2-service__ran">
              <b>{row.dir.departed.length}</b> departed
            </span>
            <span className="v2-service__trip">
              {row.dir.recordedTripMin === null ? "—" : `${Math.round(row.dir.recordedTripMin)} min`}
              {row.dir.publishedTripMin !== null && <em> plan {Math.round(row.dir.publishedTripMin)}</em>}
            </span>
            {status === "live" && (() => {
              const gap = gapText(row.dir);
              const usual = vsUsualText(row.dir);
              if (!gap && !usual) return null;
              return (
                <span className="v2-service__gap">
                  <span className={row.dir.gapNow?.long ? "is-long" : undefined}>{gap}</span>
                  {usual && <span title={`Departures recorded so far today against the usual ${row.dir.vsUsual?.days}-day count for the hours already over`}>{usual}</span>}
                </span>
              );
            })()}
          </div>
        ))}
      </div>

      {status === "live" && absenceSummary(service) && <p className="v2-service__unrecorded">{absenceSummary(service)}</p>}
      {/* The full list, in the open: the Now screen's check tile links here. */}
      {status === "live" && rows.map((row) => {
        const text = unrecordedText(row.dir, Infinity);
        return text ? <p className="v2-service__foot" key={row.label}>{row.label}: {text}. A tracker that went quiet looks the same.</p> : null;
      })}
      {status === "live" && service.shortRuns.map((run) => (
        <p className="v2-service__foot" key={`${run.plate}-${run.departMin}`}>
          {run.plate} left the airport at {hhmm(run.departMin)} and was last recorded {Math.round(run.maxKm)} km along the line, short of Rawai.
        </p>
      ))}

      <details className="v2-service__note">
        <summary>Record note: departed vs arrived</summary>
        <p className="v2-service__foot">{counterText(service.counters)}</p>
        <p className="v2-service__foot">
          A count of what the record holds, not a verdict on what ran. A departure is recorded as the bus
          leaves the terminal and a trip only when it arrives, so the two differ all day. A bus whose
          tracker goes quiet leaves no record at all, so both undercount the service.
        </p>
      </details>
    </section>
  );
}
