/**
 * DemandSupplyBalanceChart — the day's balance sheet in one glance.
 *
 * Twenty-four columns, one per hour, each split by direction (IN = airport →
 * island, OUT = island → airport). Bars rise ABOVE the axis when riders
 * outnumber seats (over-demand / under-supply) and fall BELOW it
 * when seats outnumber riders (over-supply / under-demand).
 * The verdict row under the axis counts the hour in whole 25-seat trips.
 *
 * Every bar is `HourlyBalance.inGapPax` / `outGapPax` — the engine's
 * per-direction demand − seats. Nothing here is a second model.
 */

import { useMemo, type CSSProperties } from "react";
import type { HourlyBalance } from "../../engine/v2OpsPanel";
import { BUS_CAPACITY } from "../../engine/demandSupplyEngine";

interface Props {
  rows: HourlyBalance[];
  simMinutes: number;
  /** Compact variant for the operations rail (fewer labels, shorter bars). */
  variant?: "rail" | "full";
  /** Given on the simulator, where an hour can be replayed. Without it the hours are not buttons. */
  onHour?: (hour: number) => void;
}

function fmtThb(n: number): string {
  return `฿${n.toLocaleString()}`;
}

export function DemandSupplyBalanceChart({ rows, simMinutes, variant = "rail", onHour }: Props) {
  const currentHour = Math.floor(simMinutes / 60) % 24;
  const Hour = onHour ? "button" : "div";
  const minuteFrac = (simMinutes % 1440) / 1440;

  const view = useMemo(() => {
    let up = BUS_CAPACITY, down = BUS_CAPACITY; // the longest bar each way, at least one bus
    let shortHours = 0, lightHours = 0, busesToAdd = 0, busesToPull = 0, missed = 0, emptySeats = 0;
    for (const r of rows) {
      up = Math.max(up, r.inGapPax, r.outGapPax);
      down = Math.max(down, -r.inGapPax, -r.outGapPax);
      if (r.busesToAdd > 0) { shortHours += 1; busesToAdd += r.busesToAdd; }
      const pull = Math.floor(Math.max(0, -r.inGapPax) / BUS_CAPACITY) + Math.floor(Math.max(0, -r.outGapPax) / BUS_CAPACITY);
      if (pull > 0) { lightHours += 1; busesToPull += pull; }
      missed += r.missedThb;
      emptySeats += r.emptySeatsPax;
    }
    return { up, down, shortHours, lightHours, busesToAdd, busesToPull, missed, emptySeats };
  }, [rows]);

  // Each side gets the share of the height its longest bar needs, so a rider is
  // the same number of pixels up or down and neither side is drawn empty.
  const pct = (n: number, longest: number) => `${(n / longest) * 100}%`;
  const side = (longest: number) => {
    const share = longest / (view.up + view.down);
    return { "--share": share, height: `calc(2 * var(--half) * ${share})` } as CSSProperties;
  };

  return (
    <section className={`v2-balance v2-balance--${variant}`} aria-label="Hour-by-hour demand versus supply, both directions">
      <header className="v2-balance__head">
        <div>
          <span className="v2-balance__eyebrow">Demand vs supply · hour by hour</span>
          <h3 className="v2-balance__title">Where riders outnumber seats, and where seats ride empty</h3>
        </div>
        <div className="v2-balance__legend" aria-hidden="true">
          <span><i className="is-in" /> IN airport→island</span>
          <span><i className="is-out" /> OUT island→airport</span>
          <span className="v2-balance__legend-axis is-short">▲ riders without a seat</span>
          <span className="v2-balance__legend-axis is-light">▼ empty seats</span>
        </div>
      </header>

      <div className="v2-balance__plot">
        <span className="v2-balance__axis v2-balance__axis--up">▲ riders without a seat</span>
        <div className="v2-balance__cols" role="list">
          {rows.map((r) => {
            const upIn = Math.max(0, r.inGapPax);
            const upOut = Math.max(0, r.outGapPax);
            const downIn = Math.max(0, -r.inGapPax);
            const downOut = Math.max(0, -r.outGapPax);
            const pull = Math.floor(downIn / BUS_CAPACITY) + Math.floor(downOut / BUS_CAPACITY);
            const isNow = r.hour === currentHour;
            const verdict = r.busesToAdd > 0 ? `${r.busesToAdd}` : pull > 0 ? `−${pull}` : "·";
            const tone = r.busesToAdd > 0 ? "is-short" : pull > 0 ? "is-light" : "is-even";
            const title = [
              `${String(r.hour).padStart(2, "0")}:00`,
              `IN ${r.busEligiblePax} riders vs ${r.busSeats} seats (${r.inGapPax > 0 ? `${r.inGapPax} short` : `${-r.inGapPax} spare`})`,
              `OUT ${r.outEligiblePax} riders vs ${r.outSeats} seats (${r.outGapPax > 0 ? `${r.outGapPax} short` : `${-r.outGapPax} spare`})`,
              r.busesToAdd > 0 ? `${r.busesToAdd} trip${r.busesToAdd === 1 ? "" : "s"} short · ${fmtThb(r.missedThb)} missed` : pull > 0 ? `${pull} trip${pull === 1 ? "" : "s"} ran empty` : "Balanced",
              ...(onHour ? ["Click to replay this hour"] : [])
            ].join("\n");
            return (
              <Hour
                key={r.hour}
                {...(onHour ? { type: "button" as const, onClick: () => onHour(r.hour) } : {})}
                role="listitem"
                className={`v2-balance__col ${tone} ${isNow ? "is-now" : ""}`}
                title={title}
              >
                <span className="v2-balance__up" style={side(view.up)}>
                  <i className="is-in" style={{ height: pct(upIn, view.up) }} />
                  <i className="is-out" style={{ height: pct(upOut, view.up) }} />
                </span>
                <span className="v2-balance__down" style={side(view.down)}>
                  <i className="is-in" style={{ height: pct(downIn, view.down) }} />
                  <i className="is-out" style={{ height: pct(downOut, view.down) }} />
                </span>
                <span className="v2-balance__hour">{String(r.hour).padStart(2, "0")}</span>
                <b className="v2-balance__verdict">{verdict}</b>
              </Hour>
            );
          })}
          <span className="v2-balance__now" style={{ left: `${minuteFrac * 100}%` }} aria-hidden="true" />
        </div>
        <span className="v2-balance__axis v2-balance__axis--down">▼ seats without a rider</span>
      </div>

      <footer className="v2-balance__foot">
        <span className="is-short"><strong>{view.shortHours}</strong> hrs short · <strong>{view.busesToAdd}</strong> trips · <strong>{fmtThb(view.missed)}</strong> missed</span>
        <span className="is-light"><strong>{view.lightHours}</strong> hrs light · <strong>{view.busesToPull}</strong> empty trips · <strong>{view.emptySeats.toLocaleString()}</strong> seats empty</span>
      </footer>
    </section>
  );
}

export default DemandSupplyBalanceChart;
