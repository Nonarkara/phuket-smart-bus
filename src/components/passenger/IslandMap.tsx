/**
 * The island, drawn from its terrain, with the rider's line on it and every bus
 * heard in the last 15 minutes. A bus shape is moving and points the way it is
 * going; a small square is standing. Buses on other lines are paler.
 */
import { memo, useMemo } from "react";
import type { LiveBus } from "@shared/pksbFeed";
import island from "../../data/island.json";
import { LINES, stateOf, type Line } from "../v2/fleetRows";
import type { Stop } from "./arrivals";
import { matrixOf, noseTurn, toKm, toPage, type View } from "./view";

/** Low ground to hilltops. */
const LAND: readonly string[] = ["#175f50", "#1e6f5b", "#2d8267", "#439674", "#62ab85", "#88c09a", "#b2d6b4"];
const WATER_OPACITY = [0.61, 0.47, 0.33, 0.19];

export const Terrain = memo(function Terrain({ matrix, land = LAND }: { matrix: string; land?: readonly string[] }) {
  return (
    <g transform={matrix}>
      {island.water.map((d, i) => <path key={i} d={d} className="pi-water" opacity={WATER_OPACITY[i]} />).reverse()}
      {island.land.map((d, i) => <path key={i} d={d} fill={land[i]} fillRule="evenodd" />)}
    </g>
  );
});

export const roadPath = (line: Pick<Line, "poly">) => line.poly.map((p, i) => {
  const { x, y } = toKm(p[0]!, p[1]!);
  return `${i ? "L" : "M"}${(x * 100).toFixed(1)} ${(y * 100).toFixed(1)}`;
}).join("");
export const ROADS = new Map(LINES.map((l) => [l.routeId, roadPath(l)]));

export function IslandMap({ view, width, height, line, stop, dots, buses, onLine, now, scale, label, clip, part, children }: {
  view: View;
  width: number;
  height: number;
  line: Line;
  stop: Stop;
  /** Places on the line that the page names. */
  dots: Stop[];
  buses: readonly LiveBus[];
  onLine: ReadonlySet<string>;
  now: number;
  /** Size of the marks, 1 on a laptop. */
  scale: number;
  label: string;
  /** Draw only between these two heights: a window onto the land instead of open sea. */
  clip?: [number, number];
  /** Only this much of the road is the rider's; the rest of the line is drawn like any other. */
  part?: string;
  children?: React.ReactNode;
}) {
  const matrix = matrixOf(view);
  const marks = useMemo(() => buses.flatMap((b) => {
    const state = stateOf(b, now);
    if (state === "quiet" || state === "off") return [];
    return [{ bus: b, moving: state === "driving", mine: onLine.has(b.plate), at: toPage(view, toKm(b.lat, b.lng)) }];
  }).sort((a, b) => Number(a.mine) - Number(b.mine) || Number(a.moving) - Number(b.moving)), [buses, now, onLine, view]);
  const here = toPage(view, toKm(stop.lat, stop.lng));

  // A bus glides to its next fix, but a page that changes shape is a new drawing, so the view is in the key.
  return (
    <svg className="pi-map" width={width} height={height} role="img" aria-label={label}>
      {clip && <defs><clipPath id="pi-window"><rect x="0" y={clip[0]} width={width} height={clip[1] - clip[0]} /></clipPath></defs>}
      <g clipPath={clip && "url(#pi-window)"}>
        <Terrain matrix={matrix} />
        <g transform={matrix}>
          {LINES.filter((l) => (l.routeId !== line.routeId || part !== undefined) && (l.loop || line.routeId === "rawai-airport" || l.routeId === "rawai-airport"))
            .map((l) => <path key={l.routeId} d={ROADS.get(l.routeId)} className="pi-road is-other" strokeWidth={3 * scale} />)}
          <path d={part ?? ROADS.get(line.routeId)} className="pi-road is-casing" strokeWidth={10 * scale} />
          <path d={part ?? ROADS.get(line.routeId)} className="pi-road is-mine" strokeWidth={6 * scale} />
        </g>
      </g>
      {children}
      {dots.map((s) => {
        const p = toPage(view, toKm(s.lat, s.lng));
        return <circle key={s.name} cx={p.x} cy={p.y} r={5 * scale} className="pi-dot" strokeWidth={2 * scale} />;
      })}
      <circle cx={here.x} cy={here.y} r={9 * scale} className="pi-dot" strokeWidth={4 * scale} />
      {marks.filter((m) => !clip || (m.at.y > clip[0] + 12 * scale && m.at.y < clip[1] - 12 * scale)).map((m) => (
        <g key={`${m.bus.plate} ${matrix}`} className={`pi-bus is-${m.moving ? "moving" : "standing"}${m.mine ? "" : " is-other"}`} style={{ transform: `translate(${m.at.x.toFixed(1)}px, ${m.at.y.toFixed(1)}px)` }}>
          <title>{m.bus.plate}</title>
          <BusShape moving={m.moving} scale={scale} turn={noseTurn(view, m.bus.heading)} />
        </g>
      ))}
    </svg>
  );
}

/** One marker key for the map and for the words that explain it. */
export function BusShape({ moving, scale = 1, turn = 0 }: { moving: boolean; scale?: number; turn?: number }) {
  return moving ? (
    <g transform={`rotate(${Math.round(turn)}) scale(${scale})`}>
      <path d="M-12-5H9L12-2V2L9 5H-12Z" className="pi-body" />
      <path d="M6-3.5V3.5" className="pi-glass" />
    </g>
  ) : <rect x={-4 * scale} y={-4 * scale} width={8 * scale} height={8 * scale} className="pi-square" />;
}
