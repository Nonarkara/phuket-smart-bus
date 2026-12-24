/**
 * The planner's drawing. The airport road lies across the island, and under it
 * the day runs down the page: the buses as lines between the two ends, and at
 * each end the riders nobody carried, hour by hour, hanging outward from the
 * road they are waiting at. The figure at each end is the largest thing on the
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
  ["Phuket Airport", "Airport"], ["Rawai Beach", "Rawai"], ["Patong PEA", "Patong"], ["Karon Circle", "Karon"], ["Kata Palm", "Kata"], ["Surin Beach", "Surin"],
];

/** The hours a rider would have to set off before the first bus can reach the airport in time for them. */
export function earlyHours(firstArrivalMin: number): number {
  return Math.max(0, Math.ceil((firstArrivalMin - 60) / 60));
}

type Line = { x1: number; y1: number; x2: number; y2: number; dir: "fwd" | "rev"; added: boolean };

export function PlanDrawing({ d, width, label }: { d: PlanSummary; width: number; label: string }) {
  const wide = width >= 900;
  return wide ? <Wide d={d} width={width} label={label} /> : <Tall d={d} width={width} label={label} />;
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
    return { k, view, air: air!, raw: raw!, height, at };
  }, [width, side, pad]);
}

function Island({ view, width, height, clipLeft }: { view: View; width: number; height: number; clipLeft: number }) {
  const matrix = `matrix(${view.k / 100} 0 0 ${view.k / 100} ${view.ox} ${view.oy})`;
  return (
    <>
      <defs><clipPath id="pd-land"><rect x={clipLeft} y="0" width={width - clipLeft} height={height} /></clipPath></defs>
      <g clipPath="url(#pd-land)">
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
  return { cut, missed, carried: Math.max(0, missed - left), arrival: clock(d.firstAirportArrivalMin) };
}

/** How tall a figure stands: "about", the number, two caption lines and the range. */
const figureHeight = (size: "display" | "hero") => (size === "display" ? 56 : 40) * 0.98 + 24 + 4 * 20 + 10;

function Figure({ x, y, anchor, n, band, label, tone, size }: { x: number; y: number; anchor: "start" | "end"; n: number; band: { low: number; high: number }; label: string; tone: "yellow" | "paper"; size: "display" | "hero"; }) {
  const big = size === "display" ? 56 : 40;
  const base = y + big * 0.98;
  return (
    <g className={`pd-figure is-${tone} is-${size}`} textAnchor={anchor}>
      <text className="pd-small" x={x} y={y}>about</text>
      <text className="pd-big" x={x} y={base}>{n0(about(n))}</text>
      {label.split("|").map((line, i) => <text key={line} className="pd-cap" x={x} y={base + 24 + i * 20}>{line}</text>)}
      <text className="pd-small is-dim" x={x} y={base + 24 + 2 * 20 + 4}>{`${n0(about(band.low))}–${n0(about(band.high))}`}</text>
      <text className="pd-small is-dim" x={x} y={base + 24 + 3 * 20 + 4}>half to double</text>
    </g>
  );
}

const barLen = (n: number, scale: number) => Math.max(n > 0 ? 1.5 : 0, n * scale);

// ── wide ──────────────────────────────────────────────────────────────────

function Wide({ d, width, label }: { d: PlanSummary; width: number; label: string }) {
  const side = width < 1200 ? 196 : 244;
  const pad = 14;
  const { k, view, air, raw, height: islandH, at } = useIsland(width, side, pad);
  const rh = width < 1200 ? 18 : 21;
  // The band is as tall as the island or the figures at its ends, whichever is taller.
  const bandH = Math.max(islandH, 26 + figureHeight("display"));
  const namesY = bandH + 28;
  const top = bandH + 52;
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

  const lines = useMemo<Line[]>(() => {
    const ex = d.example;
    const had = new Set(ex.start.southbound);
    const hadNorth = new Set(ex.start.northbound.map((t) => t.originDepMin));
    const out: Line[] = [];
    for (const m of ex.recommended.southbound) out.push({ x1: air.x, y1: y(m), x2: raw.x, y2: y(m + ex.recommended.runMin.fwd), dir: "fwd", added: !had.has(m) });
    for (const t of ex.recommended.northbound) out.push({ x1: raw.x, y1: y(t.originDepMin), x2: air.x, y2: y(t.airportArriveMin), dir: "rev", added: !hadNorth.has(t.originDepMin) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, air.x, raw.x, top, rh]);

  const peak = Math.max(1, ...d.hours.flatMap((h) => [h.end.in.missed.central, h.end.out.missed.central]));
  const room = side - 72;
  const scale = room / peak;
  const early = earlyMorning(d);

  const note = (() => {
    if (early.missed < 25) return null;
    const first = `About ${n0(about(early.missed))} riders with early flights cannot get to the airport by bus.`;
    const second = `The first bus reaches the airport at about ${early.arrival}, so no bus makes a flight before ${clock(d.firstAirportArrivalMin + 60)}. ${early.carried < 10 ? "The added buses carry none of them." : `The added buses carry about ${n0(about(early.carried))} of them.`}`;
    return { first, rest: [second] };
  })();
  const chartW = raw.x - air.x;
  const noteW = Math.min(chartW - 56, 640);

  return (
    <svg className="pd" width={width} height={bottom + 12} role="img" aria-label={label}>
      <Island view={view} width={width} height={bandH} clipLeft={air.x - 18} />

      <Figure x={20} y={26} anchor="start" n={d.endTotals.in.missed.central} band={d.endTotals.in.missed} label="riders missed|at the airport" tone="yellow" size="display" />
      <Figure x={width - 20} y={26} anchor="end" n={d.endTotals.out.missed.central} band={d.endTotals.out.missed} label="riders who cannot|reach the airport" tone="paper" size="display" />

      {places.map((p) => (
        <g key={p.name}>
          <path className="pd-grid" d={`M${p.x} ${p.y}V${bottom}`} />
          <circle className="pd-stop" cx={p.x} cy={p.y} r="4.5" />
          <text className="pd-place" x={p.x} y={namesY} textAnchor="middle">{p.name}</text>
        </g>
      ))}

      {Array.from({ length: 25 }, (_, h) => <path key={h} className={h % 3 === 0 ? "pd-grid is-hour" : "pd-grid"} d={`M${air.x} ${y(h * 60)}H${raw.x}`} />)}

      <clipPath id="pd-chart"><rect x={air.x - 2} y={top} width={chartW + 4} height={bottom - top} /></clipPath>
      <g clipPath="url(#pd-chart)">
        {lines.filter((l) => !l.added).map((l, i) => <path key={`o${i}`} className={`pd-run is-${l.dir}`} d={`M${l.x1} ${l.y1}L${l.x2} ${l.y2}`} />)}
        {lines.filter((l) => l.added).map((l, i) => <path key={`a${i}`} className={`pd-run is-${l.dir} is-added`} d={`M${l.x1} ${l.y1}L${l.x2} ${l.y2}`} />)}
      </g>

      {d.hours.map((h) => {
        const cy = y(h.hour * 60) + rh / 2;
        const thick = rh - 7;
        const row = (end: "in" | "out") => {
          const e = h.end[end];
          const carried = Math.max(0, e.missed.central - e.residual.central);
          const dir = end === "in" ? -1 : 1;
          const x0 = (end === "in" ? air.x : raw.x) + dir * 5;
          const inner = barLen(carried, scale);
          const outer = barLen(e.residual.central, scale);
          const bar = (from: number, len: number) => (dir < 0 ? from - len : from);
          const reach = Math.min(room, barLen(e.missed.high, scale));
          return (
            <g key={end}>
              {inner > 0 && <rect className="pd-carried" x={bar(x0, inner)} y={cy - thick / 2} width={inner} height={thick} />}
              {outer > 0 && <rect className="pd-left" x={bar(x0 + dir * inner, outer)} y={cy - thick / 2} width={outer} height={thick} />}
              {e.missed.high > e.missed.low && e.missed.central > 0 && (
                <path className="pd-range" d={`M${x0 + dir * barLen(e.missed.low, scale)} ${cy}H${x0 + dir * reach}`} />
              )}
              <title>{`${hh(h.hour)}:00, ${end === "in" ? "airport" : "Rawai"}: ${n0(e.missed.central)} riders missed (${n0(e.missed.low)}–${n0(e.missed.high)}), ${n0(e.residual.central)} still missed after the added buses. Modelled.`}</title>
            </g>
          );
        };
        return <g key={h.hour}>{row("in")}{row("out")}</g>;
      })}

      {note && (
        <g className="pd-note" transform={`translate(${air.x + 28} ${y(0.5 * 60)})`}>
          <text className="pd-lead" y="0">{wrap(note.first, noteW, 19).map((l, i) => <tspan key={l} x="0" dy={i ? 24 : 18}>{l}</tspan>)}</text>
          <text className="pd-body" y={18 + (wrap(note.first, noteW, 19).length - 1) * 24 + 12}>
            {note.rest.flatMap((s) => wrap(s, noteW, 17)).map((l, i) => <tspan key={l} x="0" dy={i ? 21 : 20}>{l}</tspan>)}
          </text>
        </g>
      )}

      {/* Hour names last, so no line or bar runs over them. */}
      {Array.from({ length: 9 }, (_, i) => i * 3).map((h) => (
        <text key={h} className="pd-hour" x="16" y={y(h * 60) + 5}>{hh(h)}</text>
      ))}
      <text className="pd-hour" x="16" y={bottom + 2}>24</text>
      <text className="pd-hour is-dim" x="16" y={top - 12}>hour</text>
    </svg>
  );
}

// ── tall ──────────────────────────────────────────────────────────────────

function Tall({ d, width, label }: { d: PlanSummary; width: number; label: string }) {
  const side = 20;
  const { k, view, air, raw, height: islandH } = useIsland(width, side, 10);
  const nameY = islandH + 22;
  const figY = nameY + 22;
  const figH = figureHeight("hero");
  const top = figY + figH + 28;
  const rh = 20;
  const cx = width / 2;
  const bottom = top + rh * 24;
  const peak = Math.max(1, ...d.hours.flatMap((h) => [h.end.in.missed.central, h.end.out.missed.central]));
  const room = cx - 28 - 16;
  const scale = room / peak;
  void k;

  return (
    <svg className="pd" width={width} height={bottom + 8} role="img" aria-label={label}>
      <Island view={view} width={width} height={islandH} clipLeft={air.x - 10} />
      <text className="pd-place" x={air.x} y={nameY} textAnchor="start">Airport</text>
      <text className="pd-place" x={raw.x} y={nameY} textAnchor="end">Rawai</text>

      <Figure x={20} y={figY} anchor="start" n={d.endTotals.in.missed.central} band={d.endTotals.in.missed} label="riders missed|at the airport" tone="yellow" size="hero" />
      <Figure x={width - 20} y={figY} anchor="end" n={d.endTotals.out.missed.central} band={d.endTotals.out.missed} label="riders who cannot|reach the airport" tone="paper" size="hero" />

      {d.hours.map((h) => {
        const cy = top + h.hour * rh + rh / 2;
        const thick = rh - 6;
        const row = (end: "in" | "out") => {
          const e = h.end[end];
          const carried = Math.max(0, e.missed.central - e.residual.central);
          const dir = end === "in" ? -1 : 1;
          const x0 = cx + dir * 22;
          const inner = barLen(carried, scale);
          const outer = barLen(e.residual.central, scale);
          const bar = (from: number, len: number) => (dir < 0 ? from - len : from);
          return (
            <g key={end}>
              {inner > 0 && <rect className="pd-carried" x={bar(x0, inner)} y={cy - thick / 2} width={inner} height={thick} />}
              {outer > 0 && <rect className="pd-left" x={bar(x0 + dir * inner, outer)} y={cy - thick / 2} width={outer} height={thick} />}
              <title>{`${hh(h.hour)}:00, ${end === "in" ? "airport" : "Rawai"}: ${n0(e.missed.central)} riders missed (${n0(e.missed.low)}–${n0(e.missed.high)}). Modelled.`}</title>
            </g>
          );
        };
        return (
          <g key={h.hour}>
            <path className={h.hour % 3 === 0 ? "pd-grid is-hour" : "pd-grid"} d={`M20 ${top + h.hour * rh}H${width - 20}`} />
            {row("in")}{row("out")}
            <text className="pd-hour" x={cx} y={cy + 5} textAnchor="middle">{hh(h.hour)}</text>
          </g>
        );
      })}
    </svg>
  );
}
