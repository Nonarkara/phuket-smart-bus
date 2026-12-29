/**
 * One end of the airport road through one day: a mark for each bus that left,
 * and a block for the wait between two of them. A block is as wide and as tall
 * as the wait is long, so a long wait is the big thing on the page. Time reads
 * from left to right.
 */
import type { ReactNode } from "react";
import { ems } from "../passenger/view";
import "./waits.css";

export type EndDay = {
  /** Minutes of the service day, in order. */
  departed: readonly number[];
  /** The timetable had a bus here and the record holds none. */
  unseen: readonly number[];
  /** Still to come by the timetable. */
  due: readonly number[];
  /** Is a wait running now, after the last bus and before the next one due? */
  waiting: boolean;
};

/** A wait of an hour is long on this line: longGapThreshold in shared/insights.ts. */
export const LONG_WAIT = 60;
const TITLE = 24;
const LABEL = 22;
const AXIS = 40;

/** The bus from the front. Too small to draw, it is a post. */
export function BusMark({ size, hollow, x = 0 }: { size: number; hollow?: boolean; x?: number }) {
  if (size < 9) return <path className={`wd-post${hollow ? " is-hollow" : ""}`} d={`M${x} ${hollow ? 4 : 1}v${hollow ? 5 : 11}`} />;
  const w = size - 2;
  return (
    <g className={`wd-mark${hollow ? " is-hollow" : ""}`} transform={`translate(${(x - w / 2).toFixed(1)} 3)`}>
      <rect width={w} height={size} />
      {!hollow && <path d={`M2 ${size * 0.36}h${w - 4}`} />}
    </g>
  );
}

export const markSize = (width: number, from: number, to: number) => Math.min(14, (width / (to - from)) * 24);

export function WaitsDrawing({ title, way, day, width, height, from, to, now, scale, upTo, note }: {
  title: string;
  /** Yellow drives to Rawai, white to the airport. */
  way: "fwd" | "rev";
  day: EndDay;
  width: number;
  height: number;
  /** The hours drawn, in minutes of the service day; the same for both ends. */
  from: number;
  to: number;
  /** The minute it is now; null for a day that is over. */
  now: number | null;
  /** The wait that fills the height; the same for both ends. */
  scale: number;
  /** The record is known up to this minute; null = up to now. */
  upTo: number | null;
  /** Said in place of the drawing when there is nothing to draw. */
  note?: ReactNode;
}) {
  const base = height - AXIS;
  const full = base - TITLE - LABEL;
  const pace = width / (to - from);
  const x = (m: number) => (m - from) * pace;
  const known = upTo ?? now ?? Infinity;
  const left = day.departed.filter((m) => m <= known);
  const last = left.at(-1);
  const waits = left.slice(1).map((m, i) => ({ from: left[i]!, to: m, running: false }));
  if (day.waiting && upTo === null && now !== null && last !== undefined && now - last >= 1) waits.push({ from: last, to: now, running: true });
  const longest = Math.max(0, ...waits.map((g) => g.to - g.from));
  const size = markSize(width, from, to);
  // Ordinary waits are about half an hour. Where that is too narrow for its figure, only the long waits carry one.
  const figures = pace * 28 >= 19;
  const every = pace * 60 >= 30 ? 1 : pace * 60 >= 15 ? 2 : 3;
  const hours: number[] = [];
  for (let m = Math.ceil(from / 60) * 60; m <= to; m += 60) if ((m / 60) % every === 0) hours.push(m);
  const nowX = now === null ? null : x(Math.min(now, to));
  const label = note ? `${title}: no waits to show` : `${title}: ${left.length} buses left${longest ? `, longest wait ${Math.round(longest)} minutes` : ""}`;

  return (
    <svg className={`wd is-${way}`} width={width} height={height} role="img" aria-label={label}>
      <text className="wd-title" x="0" y="17">{title}</text>
      {hours.map((m) => (
        <g key={m}>
          <path className="wd-grid" d={`M${x(m)} ${TITLE + 6}V${base}`} />
          {(nowX === null || Math.abs(x(m) - nowX) > 34) && (
            <text className="wd-hour" x={x(m)} y={height - 6} textAnchor={x(m) < 10 ? "start" : x(m) > width - 10 ? "end" : "middle"}>{String((m / 60) % 24).padStart(2, "0")}</text>
          )}
        </g>
      ))}
      {!note && (
        <>
          {waits.map((g) => {
            const min = Math.round(g.to - g.from);
            const wide = Math.max(1, (g.to - g.from) * pace - 2);
            const tall = Math.max(2, ((g.to - g.from) / scale) * full);
            const top = g.to - g.from === longest && min > LONG_WAIT;
            const long = min > LONG_WAIT;
            const text = top ? `${min} min` : String(min);
            const half = (ems(text) * (top ? 18 : 14)) / 2;
            const mid = x((g.from + g.to) / 2);
            return (
              <g key={g.from} className={`wd-wait${long ? " is-long" : ""}${g.running ? " is-running" : ""}`}>
                <title>{`${min} min without a bus`}</title>
                <rect x={x(g.from) + 1} y={base - tall} width={wide} height={tall} />
                {(long || (figures && wide >= half * 2 + 1)) && (
                  <text className={top ? "is-top" : undefined} x={Math.max(half, Math.min(width - half, mid))} y={base - tall - 5} textAnchor="middle">{text}</text>
                )}
              </g>
            );
          })}
          <g transform={`translate(0 ${base})`}>
            {day.unseen.map((m) => <BusMark key={`u${m}`} x={x(m)} size={size} hollow />)}
            {upTo === null && day.due.map((m) => <BusMark key={`d${m}`} x={x(m)} size={size} hollow />)}
            {left.map((m, i) => <BusMark key={`${m} ${i}`} x={x(m)} size={size} />)}
          </g>
          {upTo !== null && nowX !== null && <rect className="wd-unread" x={x(upTo)} y={TITLE + 6} width={Math.max(0, nowX - x(upTo))} height={base - TITLE - 6} />}
        </>
      )}
      <path className="wd-base" d={`M0 ${base}H${width}`} />
      {nowX !== null && <path className="wd-now" d={`M${nowX} ${TITLE + 6}V${base + 18}`} />}
      {nowX !== null && <text className="wd-hour is-now" x={Math.max(14, Math.min(width - 14, nowX))} y={height - 6} textAnchor="middle">now</text>}
      {note && <foreignObject x="0" y={TITLE + 14} width={width} height={Math.max(0, base - TITLE - 14)}>{note}</foreignObject>}
    </svg>
  );
}
