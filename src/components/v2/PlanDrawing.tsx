/**
 * The planner's drawing. The airport road lies across the island, and under it
 * the day runs down the page, a row an hour. Inside, a bus for each departure
 * stands at the end it leaves from; outside, the riders nobody carried hang
 * outward from the same end. The figure at each end is the largest thing on the
 * page.
 *
 * Wide, north is on the left (as on Now and on the rider's page). On a phone the
 * island is a band on top and the hours are a butterfly down the middle.
 *
 * Every rider figure is modelled: the passenger counters read zero.
 */
import { useMemo } from "react";
import type { PlanSummary } from "../../engine/planBasis";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { LAND, SOUTH_KM, WEST_KM } from "./NowDrawing";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { ems, toKm, toPage, type View } from "../passenger/view";

const hh = (h: number) => String(h).padStart(2, "0");
const clock = (m: number) => `${hh(Math.floor(m / 60) % 24)}:${hh(Math.round(m % 60))}`;
const n0 = (n: number) => Math.round(n).toLocaleString("en-GB");

/** A modelled figure is never shown to the unit: nearest 100 from 500 up, nearest 10 below. */
export const about = (n: number) => (n >= 500 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10);

/** Names the road keeps, in the order they keep them when room is short. */
const PLACES: [stop: string, name: string][] = [
  ["Phuket Airport", "Airport"], ["Rawai Beach", "Rawai"], ["Patong PEA", "Patong"], ["Big C Kamala", "Kamala"], ["Karon Circle", "Karon"], ["Surin Beach", "Surin"], ["Kata Palm", "Kata"],
];

/** The hours a rider would have to set off before the first bus can reach the airport in time for them. */
export function earlyHours(firstArrivalMin: number): number {
  return Math.max(0, Math.ceil((firstArrivalMin - 60) / 60));
}

// ── shared ────────────────────────────────────────────────────────────────

function useIsland(width: number, side: number, pad: number) {
  return useMemo(() => {
    const k = (width - side * 2) / SOUTH_KM;
    const view: View = { turned: true, k, ox: side, oy: pad - k * WEST_KM[0] };
    const stop = (name: string) => AIRPORT_LINE.stops.find((q) => q.name.trim() === name);
    const at = (name: string) => {
      const s = stop(name);
      return s ? toPage(view, toKm(s.lat, s.lng)) : null;
    };
    const air = at("Phuket Airport");
    const raw = at("Rawai Beach");
    const height = k * (WEST_KM[1] - WEST_KM[0]) + pad * 2;
    return { view, air: air!, raw: raw!, height, at };
  }, [width, side, pad]);
}

/** The island. With `clipLeft` it is a band; without, it runs off the page on every side and the whole coast shows. */
function Island({ view, width, height, clipLeft }: { view: View; width: number; height: number; clipLeft?: number }) {
  const matrix = `matrix(${view.k / 100} 0 0 ${view.k / 100} ${view.ox} ${view.oy})`;
  return (
    <>
      {clipLeft !== undefined && <defs><clipPath id="pd-land"><rect x={clipLeft} y="0" width={width - clipLeft} height={height} /></clipPath></defs>}
      <g clipPath={clipLeft !== undefined ? "url(#pd-land)" : undefined}>
        <Terrain matrix={matrix} land={LAND} />
        <g transform={matrix}>
          {[...ROADS].filter(([id]) => id !== AIRPORT_LINE.routeId).map(([id, p]) => <path key={id} d={p} className="pd-road is-other" />)}
          <path d={ROADS.get(AIRPORT_LINE.routeId)} className="pd-road is-casing" />
          <path d={ROADS.get(AIRPORT_LINE.routeId)} className="pd-road" />
        </g>
      </g>
    </>
  );
}

/** Words broken into lines no wider than `px` at `size`. */
function wrap(text: string, px: number, size: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ems(next) * size > px) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** What the early-morning riders are, from the typical day. */
export function earlyMorning(d: PlanSummary) {
  const cut = earlyHours(d.firstAirportArrivalMin);
  const hours = d.hours.filter((h) => h.hour < cut);
  const missed = hours.reduce((a, h) => a + h.end.out.missed.central, 0);
  const left = hours.reduce((a, h) => a + h.end.out.residual.central, 0);
  const from = hours.find((h) => h.end.out.missed.central >= 1)?.hour ?? 0;
  return { cut, from, missed, carried: Math.max(0, missed - left), arrival: clock(d.firstAirportArrivalMin) };
}

type Leaving = { hour: number; today: number; added: number };

/** Buses leaving one end in each clock hour: those that run today, and those the plan adds. */
export function leavingByHour(all: number[], today: number[]): Leaving[] {
  const had = new Set(today);
  return Array.from({ length: 24 }, (_, hour) => {
    const here = all.filter((m) => Math.floor(m / 60) % 24 === hour);
    const kept = here.filter((m) => had.has(m)).length;
    return { hour, today: kept, added: here.length - kept };
  });
}

/** One bus for each departure, in its hour's row, standing at the end it leaves from. */
function Buses({ rows, x0, dir, y, rh, step }: { rows: Leaving[]; x0: number; dir: -1 | 1; y: (m: number) => number; rh: number; step: number }) {
  const w = step - 6, h = Math.max(8, rh - 8);
  return (
    <>
      {rows.flatMap((r) => Array.from({ length: r.today + r.added }, (_, i) => {
        const left = dir > 0 ? x0 + i * step : x0 - i * step - w;
        const top = y(r.hour * 60) + (rh - h) / 2;
        return (
          <g key={`${r.hour}-${i}`} className={i < r.today ? "pd-bus" : "pd-bus is-added"}>
            <rect x={left} y={top} width={w} height={h} />
            <path d={`M${dir > 0 ? left + w - 5 : left + 5} ${top + 2}v${h - 4}`} />
          </g>
        );
      }))}
    </>
  );
}

/** Nearest 100, with a half-to-double range under it. One line each so the figure can sit in a side margin. */
function Figure({ x, y, anchor, n, band, caption, tone, big, tall }: {
  x: number; y: number; anchor: "start" | "end"; n: number; band: { low: number; high: number }; caption: string; tone: "yellow" | "paper"; big: number; tall?: boolean;
}) {
  const base = y + 18 + big * 0.86;
  const lines = tall ? [caption.replace("|", " ")] : caption.split("|");
  return (
    <g className={`pd-figure is-${tone}`} textAnchor={anchor} style={{ "--t-display": `${big}px` } as React.CSSProperties}>
      <text className="pd-small" x={x} y={y + 12}>about</text>
      <text className="pd-big" x={x} y={base}>{n0(about(n))}</text>
      {lines.map((l, i) => <text key={l} className="pd-cap" x={x} y={base + 28 + i * 22}>{l}</text>)}
      <text className="pd-small is-dim" x={x} y={base + 28 + (lines.length - 1) * 22 + 24}>{`by estimate, ${n0(about(band.low))} to ${n0(about(band.high))}`}</text>
          </g>
  );
}

const figureHeight = (big: number, lines = 2) => 18 + big * 0.86 + 28 + (lines - 1) * 22 + 24 + 6;

const barLen = (n: number, scale: number) => Math.max(n > 0 ? 1.5 : 0, n * scale);

function Bars({ d, y, rh, x0, dir, end, scale }: { d: PlanSummary; y: (m: number) => number; rh: number; x0: number; dir: -1 | 1; end: "in" | "out"; scale: number }) {
  const thick = Math.max(6, rh - 5);
  return (
    <>
      {d.hours.map((h) => {
        const e = h.end[end];
        const carried = Math.max(0, e.missed.central - e.residual.central);
        const inner = barLen(carried, scale);
        const outer = barLen(e.residual.central, scale);
        const cy = y(h.hour * 60) + rh / 2;
        const at = (from: number, len: number) => (dir < 0 ? from - len : from);
        return (
          <g key={h.hour}>
            {inner > 0 && <rect className="pd-carried" x={at(x0, inner)} y={cy - thick / 2} width={inner} height={thick} />}
            {outer > 0 && <rect className="pd-left" x={at(x0 + dir * inner, outer)} y={cy - thick / 2} width={outer} height={thick} />}
            <title>{`${hh(h.hour)}:00, ${end === "in" ? "airport" : "Rawai"}: ${n0(e.missed.central)} riders missed (${n0(e.missed.low)}–${n0(e.missed.high)}), ${n0(e.residual.central)} still missed after the added buses. Modelled.`}</title>
          </g>
        );
      })}
    </>
  );
}

// ── wide: the wall (the whole story on one screen) and the narrower laptop ─

export function PlanWide({ d, width, height, mode, label }: { d: PlanSummary; width: number; height: number; mode: "wall" | "mid"; label: string }) {
  const wall = mode === "wall";
  const side = wall ? Math.round(width * 0.2375) : width < 1200 ? 196 : 244;
  const big = wall ? (width >= 1500 ? 88 : 72) : 56;
  const pad = wall ? 10 : 14;
  const { view, air, raw, height: islandH, at } = useIsland(width, side, pad);
  const figTop = wall ? 102 : 26;
  const figBottom = figTop + figureHeight(big);
  const bandH = wall ? Math.max(islandH + 40, figBottom + 10) : Math.max(islandH, figBottom);
  const namesY = bandH + 28;
  const top = bandH + (wall ? 34 : 52);
  // On the wall the day takes what the screen has left under the island and above the three answers.
  const rh = wall ? Math.max(14, Math.min(26, (height - top - 215) / 24)) : width < 1200 ? 18 : 21;
  const bottom = top + rh * 24;
  const y = (m: number) => top + (m / 60) * rh;

  const places = useMemo(() => {
    const taken: [number, number][] = [];
    return PLACES.flatMap(([stop, name]) => {
      const p = at(stop);
      if (!p) return [];
      const half = (ems(name) * 17) / 2 + 8;
      if (!taken.every(([a, b]) => p.x + half < a || p.x - half > b)) return [];
      taken.push([p.x - half, p.x + half]);
      return [{ name, x: p.x, y: p.y }];
    });
  }, [at]);

  const [south, north] = useMemo(() => {
    const { start, recommended: r } = d.example;
    return [leavingByHour(r.southbound, start.southbound), leavingByHour(r.northbound.map((t) => t.originDepMin), start.northbound.map((t) => t.originDepMin))];
  }, [d]);

  const peak = Math.max(1, ...d.hours.flatMap((h) => [h.end.in.missed.central, h.end.out.missed.central]));
  const room = side - (wall ? 110 : 80);
  const scale = room / peak;
  const early = earlyMorning(d);
  const chartW = raw.x - air.x;
  const most = Math.max(1, ...[...south, ...north].map((r) => r.today + r.added));
  const step = Math.min(72, (chartW / 2 - 40) / most);
  const noteW = Math.min(chartW - 40 - step * 2, 700);
  const note = early.missed < 25 ? null : {
    first: `${hh(early.from)}:00 to ${hh(early.cut)}:00: about ${n0(about(early.missed))} riders need an early flight, and no bus reaches the airport in time.`,
    second: `The first bus reaches the airport at about ${early.arrival}. ${![...south, ...north].some((r) => r.added > 0) ? "" : early.carried < 10 ? "The added buses carry none of them." : `The added buses carry about ${n0(about(early.carried))} of them.`}`,
  };

  return (
    <svg className="pd" width={width} height={bottom + 14} role="img" aria-label={label} style={{ overflow: wall ? "hidden" : "visible" }}>
      <Island view={view} width={width} height={bandH} clipLeft={wall ? undefined : air.x - 18} />

      <Figure x={wall ? 44 : 20} y={figTop} anchor="start" n={d.endTotals.in.missed.central} band={d.endTotals.in.missed} caption="riders missed|leaving the airport" tone="yellow" big={big} />
      <Figure x={width - (wall ? 44 : 20)} y={figTop} anchor="end" n={d.endTotals.out.missed.central} band={d.endTotals.out.missed} caption="riders missed|going to the airport" tone="paper" big={big} />

      {places.map((p) => (
        <g key={p.name}>
          <path className="pd-lead" d={`M${p.x} ${p.y}V${namesY - 22}`} />
          <circle className="pd-stop" cx={p.x} cy={p.y} r="4.5" />
          <text className="pd-place" x={p.x} y={namesY} textAnchor="middle">{p.name}</text>
        </g>
      ))}

      {Array.from({ length: 25 }, (_, h) => <path key={h} className={h % 3 === 0 ? "pd-grid is-hour" : "pd-grid"} d={`M${air.x} ${y(h * 60)}H${raw.x}`} />)}

      <Buses rows={south} x0={air.x + 8} dir={1} y={y} rh={rh} step={step} />
      <Buses rows={north} x0={raw.x - 8} dir={-1} y={y} rh={rh} step={step} />

      <Bars d={d} y={y} rh={rh} x0={air.x - 5} dir={-1} end="in" scale={scale} />
      <Bars d={d} y={y} rh={rh} x0={raw.x + 5} dir={1} end="out" scale={scale} />

      {note && (
        <g className="pd-note" transform={`translate(${air.x + 28} ${y(1.2 * 60)})`}>
          <text className="pd-lead-note">{wrap(note.first, noteW, 17).map((l, i) => <tspan key={l} x="0" dy={i ? 21 : 0}>{`${l} `}</tspan>)}</text>
          <text className="pd-body" y={wrap(note.first, noteW, 17).length * 21 + 2}>{wrap(note.second, noteW, 17).map((l, i) => <tspan key={l} x="0" dy={i ? 21 : 0}>{`${l} `}</tspan>)}</text>
        </g>
      )}

      {/* Hour names last and in the margin, so no line or bar runs over them. */}
      {Array.from({ length: 9 }, (_, i) => i * 3).map((h) => (
        <text key={h} className="pd-hour" x={wall ? 44 : 16} y={y(h * 60) + 5}>{hh(h)}</text>
      ))}
      <text className="pd-hour" x={wall ? 44 : 16} y={bottom + 3}>24</text>
    </svg>
  );
}

// ── tall: the island on top, the hours as a butterfly ─────────────────────

/** The island as a band across the top of a phone. The masthead sits over its sea. */
export function TallIsland({ width, label }: { width: number; label: string }) {
  const { view, air, raw } = useIsland(width, 20, 0);
  const oy = 92 - view.k * WEST_KM[0];
  const v: View = { ...view, oy };
  const band = 92 + view.k * (WEST_KM[1] - WEST_KM[0]) + 46;
  return (
    <svg className="pd" width={width} height={band} role="img" aria-label={label} style={{ overflow: "hidden" }}>
      <Island view={v} width={width} height={band} />
      <text className="pd-place" x={20} y={band - 14} textAnchor="start">Airport</text>
      <text className="pd-place" x={width - 20} y={band - 14} textAnchor="end">Rawai</text>
      <circle className="pd-stop" cx={air.x} cy={toPage(v, toKm(...stopLL("Phuket Airport"))).y} r="4.5" />
      <circle className="pd-stop" cx={raw.x} cy={toPage(v, toKm(...stopLL("Rawai Beach"))).y} r="4.5" />
    </svg>
  );
}

const stopLL = (name: string): [number, number] => {
  const s = AIRPORT_LINE.stops.find((q) => q.name.trim() === name)!;
  return [s.lat, s.lng];
};

export function TallChart({ d, width, label }: { d: PlanSummary; width: number; label: string }) {
  const big = 64;
  const figH = figureHeight(big, 1);
  const headY = 2 * figH + 44;
  const top = headY + 52;
  const rh = 19;
  const cx = width / 2;
  const bottom = top + rh * 24;
  const peak = Math.max(1, ...d.hours.flatMap((h) => [h.end.in.missed.central, h.end.out.missed.central]));
  const room = cx - 28 - 10;
  const scale = room / peak;
  const y = (m: number) => top + (m / 60) * rh;
  return (
    <svg className="pd" width={width} height={bottom + 8} role="img" aria-label={label}>
      <Figure x={0} y={8} anchor="start" n={d.endTotals.in.missed.central} band={d.endTotals.in.missed} caption="riders missed leaving the airport" tone="yellow" big={big} tall />
      <Figure x={0} y={8 + figH + 14} anchor="start" n={d.endTotals.out.missed.central} band={d.endTotals.out.missed} caption="riders missed going to the airport" tone="paper" big={big} tall />
      <text className="pd-place" x={0} y={headY + 8}>Hour by hour</text>
      <text className="pd-small is-dim" x={cx - 24} y={top - 8} textAnchor="end">airport</text>
      <text className="pd-small is-dim" x={cx + 24} y={top - 8} textAnchor="start">Rawai</text>
      {Array.from({ length: 25 }, (_, h) => <path key={h} className={h % 3 === 0 ? "pd-grid is-hour" : "pd-grid"} d={`M0 ${y(h * 60)}H${width}`} />)}
      <Bars d={d} y={y} rh={rh} x0={cx - 22} dir={-1} end="in" scale={scale} />
      <Bars d={d} y={y} rh={rh} x0={cx + 22} dir={1} end="out" scale={scale} />
      {d.hours.map((h) => <text key={h.hour} className="pd-hour" x={cx} y={y(h.hour * 60) + rh / 2 + 4.5} textAnchor="middle">{hh(h.hour)}</text>)}
    </svg>
  );
}
