/**
 * Riders and seats, hour by hour: the working behind every "riders missed" on
 * Now and Run a day. The hours run along the middle. Riders leaving the airport
 * stand on one side, riders going to it on the other: the carried part first,
 * the missed part on its end. A line across a column is the seats that left in
 * that hour, so an empty stretch under the line is an empty bus.
 *
 * Every column is `HourlyBalance`, so the missed parts add up to the figure
 * above them. Nothing here is a second model.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { HourlyBalance } from "../../engine/v2OpsPanel";
import { flightDataGapHours } from "../../engine/opsFlightSchedule";
import { missedToday, twoFigures } from "../../engine/missedToday";
import { hourAdvice } from "../../engine/nowReadout";
import { hoursText, sidesOf, worstHour } from "../../engine/hoursRead";
import "./hours.css";

const hh = (h: number) => String(h).padStart(2, "0");

type Props = {
  rows: HourlyBalance[];
  simMinutes: number;
  /** The real day counts what is missed so far, since 03:00; a simulated day is counted whole. */
  live: boolean;
  /** Which departures the seats are. */
  against: string;
  /** Given on the simulator, where an hour can be replayed. */
  onHour?: (hour: number) => void;
  /** What the figures rest on, and where to go next. */
  children: ReactNode;
};

export function HoursDrawing({ rows, simMinutes, live, against, onHour, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    setWidth(el.clientWidth);
    return () => seen.disconnect();
  }, []);
  const hour = Math.floor(simMinutes / 60) % 24;
  const now = rows.find((r) => r.hour === hour);
  const total = live ? missedToday(simMinutes).total : rows.reduce((sum, r) => sum + r.abandonedPax + r.outLostPax, 0);
  const worst = worstHour(rows, live ? hour : 24);
  return (
    <div className="hd-all">
      <div className="hd-say">
        {total > 0 ? (
          <>
            <strong className="hd-figure">{twoFigures(total).toLocaleString("en-GB")}</strong>
            <p><b>riders missed {live ? "so far today" : "in this day"}, by estimate</b><br />against {against}</p>
          </>
        ) : <p><b>{live && simMinutes < 180 ? "The count for the new day starts at 03:00." : "No rider missed, by estimate"}</b><br />against {against}</p>}
        {worst && <p><b>{hh(worst.hour)}:00 {live ? "is the worst hour so far" : "is the worst hour"}</b><br />{hoursText(worst)}</p>}
        {now && <p><b>{hourAdvice(now.busesToAdd, now.hour)}</b><br />{(now.busEligiblePax + now.outEligiblePax).toLocaleString("en-GB")} riders for {(now.busSeats + now.outSeats).toLocaleString("en-GB")} seats</p>}
      </div>
      <div ref={box} className="hd-box">
        {width > 0 && <Columns rows={rows} width={width} minute={simMinutes % 1440} live={live} onHour={onHour} />}
      </div>
      <p className="hd-key">
        <span><i className="is-fwd" /> carried from the airport</span>
        <span><i className="is-rev" /> carried to the airport</span>
        <span><i className="is-short" /> missed</span>
        <span><i className="is-seats" /> seats that hour</span>
      </p>
      {live && <p className="hd-hint">Paler hours are still to come.</p>}
      {onHour && <p className="hd-hint">Press an hour to go to it.</p>}
      <div className="hd-foot">
      <details className="hd-more">
        <summary>The hours as a table</summary>
        <div className="hd-scroll" tabIndex={0} role="region" aria-label="Riders and seats by hour">
          <table>
            <thead>
              <tr><td /><th scope="colgroup" colSpan={3}>From the airport</th><th scope="colgroup" colSpan={3}>To the airport</th></tr>
              <tr><th scope="col">Hour</th>{[0, 1].flatMap((k) => ["Riders", "Seats", "Missed"].map((x) => <th key={x + k} scope="col">{x}</th>))}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.hour}><th scope="row">{hh(r.hour)}:00</th>{sidesOf(r).flatMap((s) => [s.wanted, s.seats, s.missed].map((n, i) => <td key={s.way + i}>{n.toLocaleString("en-GB")}</td>))}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>A rider at the airport is counted as missed when they give up, up to an hour after they wanted a bus. A bus whose tracker was silent counts as a bus that did not run.</p>
      </details>
        <div>{children}</div>
      </div>
    </div>
  );
}

const GAPS = (() => { const g = flightDataGapHours(); return { fwd: new Set(g.arr), rev: new Set(g.dep) }; })();

function Columns({ rows, width, minute, live, onHour }: { rows: HourlyBalance[]; width: number; minute: number; live: boolean; onHour?: (hour: number) => void }) {
  const tall = width < 720;
  // Tall, the hours run down the page and each way hangs to its own side.
  const names = tall ? 26 : 0;
  const mid = tall ? 44 : 30;
  const step = tall ? 25 : width / 24;
  const reach = tall ? (width - mid) / 2 - 34 : 168;
  const most = Math.max(25, ...rows.flatMap((r) => sidesOf(r).flatMap((s) => [s.carried + s.missed, s.seats])));
  const k = reach / most;
  const thick = tall ? 15 : Math.min(40, step - 12);
  const centre = tall ? width / 2 : 24 + reach + mid / 2;
  const w = width;
  const h = tall ? names + step * 24 : centre + mid / 2 + reach + 26;
  /** A bar on one side of the hours, `from` riders out from them to `to`. */
  const bar = (i: number, side: 1 | -1, from: number, to: number) => {
    const a = centre + side * (mid / 2 + from * k);
    const b = centre + side * (mid / 2 + to * k);
    const along = names + (i + 0.5) * step - thick / 2;
    return tall ? { x: Math.min(a, b), width: Math.abs(b - a), y: along, height: thick } : { y: Math.min(a, b), height: Math.abs(b - a), x: along, width: thick };
  };
  const nowAt = names + (minute / 60) * step;
  return (
    <svg className="hd" width={w} height={h} role="group" aria-label="Riders carried and missed in each hour, against the seats that left. The same figures are in the table below.">
      {tall
        ? <><text className="hd-side" x={centre - mid / 2} y="14" textAnchor="end">From the airport</text><text className="hd-side" x={centre + mid / 2} y="14">To the airport</text></>
        : <><text className="hd-side" x="0" y="14">From the airport</text><text className="hd-side" x="0" y={h - 4}>To the airport</text></>}
      {rows.map((r, i) => {
        const later = live && r.hour > Math.floor(minute / 60);
        const at = names + (i + 0.5) * step;
        return (
          <g key={r.hour} className={later ? "is-later" : ""}>
            {sidesOf(r).map((s) => {
              // The airport stands above the hours, or left of them, as it does on the drawing above.
              const side = s.way === "fwd" ? -1 : 1;
              const end = mid / 2 + (s.carried + s.missed) * k;
              const none = GAPS[s.way].has(r.hour) && s.carried + s.missed === 0;
              const seats = bar(i, side, s.seats, s.seats);
              return (
                <g key={s.way}>
                  {s.carried > 0 && <rect className={`is-${s.way}`} {...bar(i, side, 0, s.carried)} />}
                  {s.missed > 0 && <rect className="is-short" {...bar(i, side, s.carried, s.carried + s.missed)} />}
                  {s.seats > 0 && <path className="hd-seats" d={tall ? `M${seats.x} ${seats.y - 3}v${thick + 6}` : `M${seats.x - 4} ${seats.y}h${thick + 8}`} />}
                  {s.missed > 0 && (tall
                    ? <text className="hd-n" x={centre + side * (end + 5)} y={at + 5} textAnchor={side < 0 ? "end" : "start"}>{s.missed}</text>
                    : <text className="hd-n" x={at} y={centre + side * (end + 5) + (side > 0 ? 11 : 0)} textAnchor="middle">{s.missed}</text>)}
                  {none && (tall
                    ? <path className="hd-none" d={`M${centre + side * (mid / 2 + 4)} ${at}h${side * 26}`} />
                    : <path className="hd-none" d={`M${at} ${centre + side * (mid / 2 + 4)}v${side * 26}`} />)}
                </g>
              );
            })}
            <text className={`hd-hour ${Math.floor(minute / 60) === r.hour ? "is-now" : ""}`} x={tall ? centre : at} y={tall ? at + 5 : centre + 5} textAnchor="middle">{hh(r.hour)}</text>
            {onHour && (
              <rect className="hd-hit" role="button" tabIndex={0} aria-label={`Go to ${hh(r.hour)}:00`} x={tall ? 0 : at - step / 2} width={tall ? w : step} y={tall ? at - step / 2 : 0} height={tall ? step : h}
                onClick={() => onHour(r.hour)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onHour(r.hour); } }} />
            )}
          </g>
        );
      })}
      <path className="hd-now" d={tall ? `M${centre - mid / 2} ${nowAt}h${mid}` : `M${nowAt} ${centre - mid / 2}v${mid}`} />
    </svg>
  );
}
