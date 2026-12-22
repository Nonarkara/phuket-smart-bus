import { useMemo, useState, type RefObject } from "react";
import type { LiveFeedStatus } from "../../engine/liveOps";
import type { HourlyBalance } from "../../engine/v2OpsPanel";
import { scrubToHour } from "./DemandPanel";
import { directionLabel } from "./DemandSupplyGapRail";
import { V2LiveMap, type V2MapHandle } from "./V2LiveMap";
import { PhuketConditionsStrip } from "./PhuketConditionsStrip";
import type { AirportService } from "../../engine/liveService";
import { gapText } from "../../engine/serviceReadout";

interface OpsBriefingProps {
  mapRef: RefObject<V2MapHandle | null>;
  waiting: number;
  movingBuses: number;
  boarded: number;
  abandoned: number;
  earnedThb: number;
  lostThb: number;
  currentDemandPax: number;
  currentBusDemand: number;
  currentSupplySeats: number;
  /** This hour's balance, both directions: the same row the wall's equation reads. */
  hourNow?: HourlyBalance;
  nextDeparture: number | null;
  hourlyBalance: HourlyBalance[];
  /** The recorded service (LIVE only) and whether it is current. */
  service?: AirportService | null;
  serviceStatus?: "idle" | "live" | "offline";
  live?: {
    gps: "current" | "last-seen" | "unavailable";
    feedStatus: LiveFeedStatus;
    busesMoving: number;
    trips: number | null;
    tripBasis: string;
    km: number | null;
    kmBasis: string;
    supplyBasis?: string;
    riders: number;
    ridersCounted: number;
    fareThb: number;
  } | null;
}

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/**
 * Phone and small-laptop operations view.
 *
 * The wall console answers many questions at once. A handheld should answer
 * only three: what needs action, where the buses are, and why the system made
 * that recommendation. All values remain direct outputs of the same engine.
 */
export function OpsBriefing({
  mapRef,
  waiting,
  movingBuses,
  boarded,
  abandoned,
  earnedThb,
  lostThb,
  currentDemandPax,
  currentBusDemand,
  currentSupplySeats,
  hourNow,
  nextDeparture,
  hourlyBalance,
  service = null,
  serviceStatus = "idle",
  live = null,
}: OpsBriefingProps) {
  const [controlsDock, setControlsDock] = useState<HTMLElement | null>(null);
  const priorityHours = useMemo(
    () => [...hourlyBalance]
      .sort((left, right) => right.missedThb - left.missedThb || right.busesToAdd - left.busesToAdd)
      .slice(0, 3),
    [hourlyBalance]
  );

  const hasQueue = waiting > 25;
  const add = hourNow?.busesToAdd ?? 0;
  // The headline is the wall's own gap, so the two screens can never disagree.
  // The kerb queue is a different count and goes in the sentence under it.
  const headline = add > 0
    ? `Add ${add} ${add === 1 ? "bus" : "buses"}: ${directionLabel(hourNow!)}`
    : "No seat shortfall this hour";
  const mapStatus = !live ? `${movingBuses} moving`
    : live.feedStatus === "offline" ? "Tracker unreachable"
    : live.feedStatus === "connecting" ? "Connecting to tracker"
    : live.gps === "current" ? `${live.busesMoving} moving`
    : "No current count";

  return (
    <main className="v2-brief" aria-label="Mobile operations briefing">
      <section className="v2-brief__map" aria-labelledby="brief-map-title">
        <div className="v2-brief__map-frame">
          <V2LiveMap ref={mapRef} controlsDock={controlsDock} live={live !== null} />
        </div>
        <header className="v2-brief__map-key">
          <h2 id="brief-map-title">{!live ? "Fleet map · simulation" : live.gps === "current" ? "Fleet map · live GPS" : live.gps === "last-seen" ? "Fleet map · last GPS fixes" : "Fleet map · GPS unavailable"}</h2>
          <strong className={live?.feedStatus === "offline" ? "is-offline" : undefined}>{mapStatus}</strong>
        </header>
      </section>

      <section className={`v2-brief__decision ${hasQueue || add > 0 ? "is-warning" : "is-stable"}`}>
        <span className="v2-brief__eyebrow">Modelled dispatch</span>
        <h2>{headline}</h2>
        <p>
          {`This hour, modelled riders against ${live ? "seats on today's service" : "scheduled seats"}: ${currentBusDemand.toLocaleString()} for ${currentSupplySeats.toLocaleString()} leaving the airport, ${(hourNow?.outEligiblePax ?? 0).toLocaleString()} for ${(hourNow?.outSeats ?? 0).toLocaleString()} going back.`}
          {hasQueue && ` ${waiting.toLocaleString()} modelled riders are waiting at the airport now. Check actual boardings before dispatch.`}
        </p>
        {nextDeparture !== null && (
          <span className="v2-brief__next">
            Next departure in the service plan: {nextDeparture} min
          </span>
        )}
      </section>

      <section className="v2-map__tools-dock" aria-label="Map controls and key" ref={setControlsDock} />

      {live && service && serviceStatus === "live" && (
        <section className="v2-brief__gap" aria-label="Gap now, from the tracker record">
          {([["Airport → Rawai", service.southbound], ["Rawai → Airport", service.northbound]] as const).map(([label, dir]) => {
            const text = gapText(dir);
            return text ? <p key={label} className={dir.gapNow?.long ? "is-long" : undefined}><strong>{label}</strong> {text}</p> : null;
          })}
        </section>
      )}

      <section className="v2-brief__evidence" aria-labelledby="brief-evidence-title">
        <header className="v2-brief__section-head">
          <div>
            <span className="v2-brief__eyebrow">Trace the chain</span>
            <h2 id="brief-evidence-title">How demand becomes a decision</h2>
          </div>
        </header>
        <ol className="v2-brief__chain">
          <li><span>Modelled flight arrivals this hour</span><strong>{currentDemandPax.toLocaleString()}</strong></li>
          <li><span>Likely riders from the airport</span><strong>{currentBusDemand.toLocaleString()}</strong></li>
          <li><span>Seats leaving the airport this hour{live?.supplyBasis ? ` · ${live.supplyBasis}` : ""}</span><strong>{currentSupplySeats.toLocaleString()}</strong></li>
          <li><span>Modelled queue now</span><strong>{waiting.toLocaleString()}</strong></li>
        </ol>
      </section>

      {live ? (
        <section className="v2-brief__totals" aria-label="Today's live totals">
          <div><span>Trips · {live.tripBasis}</span><strong>{live.trips?.toLocaleString() ?? "—"}</strong></div>
          <div><span>Km · {live.kmBasis}</span><strong>{live.km?.toLocaleString() ?? "—"}</strong></div>
          <div><span>{live.riders === 0 ? "Riders · not measured" : live.riders === live.ridersCounted ? "Riders · counted" : "Riders · partly modelled"}</span><strong>{live.riders > 0 ? live.riders.toLocaleString() : "—"}</strong></div>
          <div><span>Fares · derived</span><strong>{live.riders > 0 ? `฿${live.fareThb.toLocaleString()}` : "—"}</strong></div>
        </section>
      ) : (
        <section className="v2-brief__totals" aria-label="Today's operating totals">
          <div><span>Boarded</span><strong>{boarded.toLocaleString()}</strong></div>
          <div><span>Walked away</span><strong>{abandoned.toLocaleString()}</strong></div>
          <div><span>Revenue</span><strong>฿{earnedThb.toLocaleString()}</strong></div>
          <div><span>Missed</span><strong>฿{lostThb.toLocaleString()}</strong></div>
        </section>
      )}

      <section className="v2-brief__priority" aria-labelledby="brief-priority-title">
        <header className="v2-brief__section-head">
          <div>
            <span className="v2-brief__eyebrow">Plan the day</span>
            <h2 id="brief-priority-title">Three hours to fix first</h2>
          </div>
        </header>
        <div className="v2-brief__hours">
          {priorityHours.map((row) => (
            <button key={row.hour} type="button" onClick={() => scrubToHour(row.hour)}>
              <span>{hourLabel(row.hour)}</span>
              <span>{(Math.max(0, row.inGapPax) + Math.max(0, row.outGapPax)).toLocaleString()} seats short</span>
              <strong>฿{row.missedThb.toLocaleString()} missed</strong>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </section>

      <PhuketConditionsStrip />
      <p className="v2-brief__note">
        {live
          ? "Positions are GPS fixes from the PKSB tracker. Trips and distance are observed; the queue and dispatch estimate are modelled. Fares are derived from riders, not observed payments."
          : "Replay positions follow the recorded service or published timetable along road geometry. Demand, boardings, and fares are modelled."}
      </p>
    </main>
  );
}
