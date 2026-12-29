/**
 * The Now screen's drawing: the airport road on the island, north on the left,
 * and the buses on it. The day's waits are drawn below it (WaitsDrawing).
 */
import { useMemo } from "react";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { BusShape, ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, noseTurn, toKm, toPage, type View } from "../passenger/view";

export type DrawnBus = { id: string; plate: string; lat: number; lng: number; heading: number; moving: boolean; airportLine: boolean };

export const LAND = ["#17424a", "#1d4f54", "#255e5f", "#306f6b", "#40817a", "#57968c", "#76aea2"].map((sea, i) => `var(--land-${i}, ${sea})`); // red on /opsim: systems.css
/** The road's reach in kilometres: south from the airport, and west from 98.28 E. */
export const SOUTH_KM = 37.27;
export const WEST_KM = [-6.42, 0.57] as const;
/** Named places in the order they keep their name when room is short. */
const PLACES: [stop: string, name: string][] = [
  ["Phuket Airport", "Airport"], ["Rawai Beach", "Rawai"], ["Patong PEA", "Patong"], ["Big C Kamala", "Kamala"],
  ["Karon Circle", "Karon"], ["Surin Beach", "Surin"], ["Kata Palm", "Kata"],
];

/** Kilometres south of the airport at a distance along the road. */
export const southAt = (() => {
  const { poly, cum } = AIRPORT_LINE;
  const south = poly.map((p) => toKm(p[0]!, p[1]!).x);
  return (along: number) => {
    let lo = 1;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! < along) lo = mid + 1; else hi = mid;
    }
    const step = cum[lo]! - cum[lo - 1]!;
    const t = step ? Math.max(0, Math.min(1, (along - cum[lo - 1]!) / step)) : 0;
    return south[lo - 1]! + (south[lo]! - south[lo - 1]!) * t;
  };
})();

export type Layout = {
  view: View;
  /** The land is drawn inside this window. */
  land: { left: number; right: number; top: number; bottom: number };
};

/** The whole road across the page, from `top` to `bottom`, with `side` kept free at both ends. */
export function roadLayout(w: number, top: number, bottom: number, side: number): Layout {
  const [west, east] = WEST_KM;
  const k = Math.min((w - side * 2) / SOUTH_KM, (bottom - top - 78) / (east - west));
  return {
    view: { turned: true, k, ox: (w - k * SOUTH_KM) / 2, oy: top + 24 - k * west },
    land: { left: 0, right: w, top, bottom },
  };
}

/** Does the drawing reach this far? The town and the east coast lie beyond its edge. */
export function isDrawn({ view, land }: Layout, b: Pick<DrawnBus, "lat" | "lng">): boolean {
  const p = toPage(view, toKm(b.lat, b.lng));
  return p.x >= land.left + 8 && p.x <= land.right - 8 && p.y >= land.top + 8 && p.y <= land.bottom - 8;
}

export function NowDrawing({ width, height, layout, buses, nameSize, focusedId, onBus, label }: {
  width: number;
  height: number;
  layout: Layout;
  buses: readonly DrawnBus[];
  nameSize: number;
  focusedId: string | null;
  onBus: (id: string) => void;
  label: string;
}) {
  const { view, land } = layout;
  const matrix = matrixOf(view);

  const places = useMemo(() => {
    const taken: [number, number][] = [];
    return PLACES.flatMap(([stop, name]) => {
      const s = AIRPORT_LINE.stops.find((q) => q.name.trim() === stop);
      if (!s) return [];
      const p = toPage(view, toKm(s.lat, s.lng));
      const half = (ems(name) * nameSize) / 2 + 7;
      const mid = Math.max(half, Math.min(width - half, p.x)); // on a phone the airport's name is wider than its margin
      const free = taken.every(([a, b]) => mid + half < a || mid - half > b);
      if (!free) return [];
      taken.push([mid - half, mid + half]);
      return [{ name, mid, ...p }];
    });
  }, [view, width, nameSize]);

  return (
    <svg className="nd" width={width} height={height} role="group" aria-label={label}>
      <defs>
        <clipPath id="nd-land"><rect x={land.left} y={land.top} width={land.right - land.left} height={land.bottom - land.top} /></clipPath>
      </defs>
      <g clipPath="url(#nd-land)">
        <Terrain matrix={matrix} land={LAND} />
        <g transform={matrix}>
          {[...ROADS].filter(([id]) => id !== AIRPORT_LINE.routeId).map(([id, d]) => <path key={id} d={d} className="nd-road is-other" />)}
          <path d={ROADS.get(AIRPORT_LINE.routeId)} className="nd-road is-casing" />
          <path d={ROADS.get(AIRPORT_LINE.routeId)} className="nd-road" />
        </g>
      </g>

      {places.map((p) => (
        <g key={p.name}>
          <path className="nd-lead" d={`M${p.x} ${p.y}V${land.bottom - 12 - nameSize * 1.15}`} />
          <circle className="nd-stop" cx={p.x} cy={p.y} r="4.5" />
          <text className="nd-place" fontSize={nameSize} x={p.mid} y={land.bottom - 14} textAnchor="middle">{p.name}</text>
        </g>
      ))}

      {[...buses].sort((a, b) => Number(a.airportLine) - Number(b.airportLine) || Number(a.moving) - Number(b.moving)).map((b) => {
        const p = toPage(view, toKm(b.lat, b.lng));
        if (!isDrawn(layout, b)) return null;
        return (
          <g key={`${b.id} ${matrix}`} className={`nd-bus${b.airportLine ? "" : " is-other"}${b.id === focusedId ? " is-focused" : ""}`} style={{ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)` }}
            role="button" tabIndex={0} aria-label={`Bus ${b.plate}, ${b.moving ? "moving" : "standing"}`}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onBus(b.id); } }}
            onClick={(e) => { e.stopPropagation(); onBus(b.id); }}>
            <title>{b.plate}</title>
            <circle r="22" className="nd-hit" />
            <BusShape moving={b.moving} turn={noseTurn(view, b.heading)} />
          </g>
        );
      })}
    </svg>
  );
}
