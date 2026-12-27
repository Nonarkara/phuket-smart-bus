/**
 * Every bus on the whole island. Wide, north is on the left, as on Now and the
 * rider's page; tall, north is up. The scale is the largest at which the airport,
 * Rawai and both coasts all show.
 */
import { useMemo } from "react";
import { BusShape, ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, noseTurn, toKm, toPage, type View } from "../passenger/view";
import { ALL_STOPS, isOut, type Row } from "./fleetRows";
import { LAND, SOUTH_KM } from "./NowDrawing";
import type { Room } from "./SeaFrame";

/** Kilometres west of 98.28 E: past the town on the east side, and the beaches on the west. */
const EAST = -14.9;
const WEST = 0.7;
const NAME = 18;

const BEACHES: [stop: string, name: string][] = [
  ["Phuket Airport", "Airport"], ["Rawai Beach", "Rawai"], ["Patong PEA", "Patong"], ["Big C Kamala", "Kamala"],
  ["Karon Circle", "Karon"], ["Surin Beach", "Surin"], ["Kata Palm", "Kata"],
];

export function layout({ w, h, tall }: Room): { view: View; height: number; names: number } {
  if (tall) {
    const k = Math.min((w - 104) / (WEST - EAST), 21);
    return { view: { turned: false, k, ox: w - 14 + EAST * k, oy: 24 }, height: Math.round(k * SOUTH_KM + 52), names: 20 };
  }
  // The land takes what the first screen can spare once the count under it has its room.
  const k = Math.min((w - 190) / SOUTH_KM, Math.max(400, h - 58 - 250) / (WEST - EAST + 1.6));
  const oy = 12 - EAST * k;
  const names = Math.round(oy + k * 1.5 + 30);
  return { view: { turned: true, k, ox: (w - k * SOUTH_KM) / 2, oy }, height: names + 14, names };
}

/** The beaches whose names fit side by side, where their stop stands. */
export function beachesOn(view: View, tall: boolean) {
  const taken: [number, number][] = [];
  return BEACHES.flatMap(([stop, name]) => {
    const s = ALL_STOPS.find((q) => q.name.trim() === stop);
    if (!s) return [];
    const p = toPage(view, toKm(s.lat, s.lng));
    const mid = tall ? p.y : p.x;
    const half = tall ? NAME * 0.62 : (ems(name) * NAME) / 2 + 7;
    if (taken.some(([a, b]) => mid + half >= a && mid - half <= b)) return [];
    taken.push([mid - half, mid + half]);
    return [{ name, ...p }];
  });
}

export function FleetDrawing({ room, rows, picked, onPick }: { room: Room; rows: readonly Row[]; picked: string | null; onPick: (plate: string) => void }) {
  const { w, h, tall } = room;
  const { view, height, names } = useMemo(() => layout({ w, h, tall }), [w, h, tall]);
  const matrix = matrixOf(view);
  const places = useMemo(() => beachesOn(view, tall), [view, tall]);
  const town = toPage(view, toKm(7.8835, 98.3905));
  const heard = rows.filter(isOut).sort((a, b) => Number(a.bus.plate === picked) - Number(b.bus.plate === picked) || Number(a.state === "driving") - Number(b.state === "driving"));
  const one = rows.find((r) => r.bus.plate === picked);
  const shown = one && !isOut(one) ? [...heard, one] : heard;

  return (
    <div className="sea__map">
      <svg className="sd" width={w} height={height} role="group" aria-label={`Phuket with ${heard.length} buses on it`}>
        <Terrain matrix={matrix} land={LAND} />
        <g transform={matrix}>
          {[...ROADS].map(([id, d]) => <path key={`c${id}`} d={d} className="sd-road is-casing" />)}
          {[...ROADS].map(([id, d]) => <path key={id} d={d} className={`sd-road${id === "rawai-airport" ? "" : " is-other"}`} />)}
        </g>
        {places.map((p) => (
          <g key={p.name}>
            <path className="sd-lead" d={tall ? `M${p.x} ${p.y}H${names + ems(p.name) * NAME + 8}` : `M${p.x} ${p.y}V${names - 20}`} />
            <circle className="sd-stop" cx={p.x} cy={p.y} r="4.5" />
            <text className="sd-place" x={tall ? names : p.x} y={tall ? p.y + 6 : names} textAnchor={tall ? "start" : "middle"}>{p.name}</text>
          </g>
        ))}
        <text className="sd-place" x={town.x} y={tall ? town.y - 2.6 * view.k : town.y - 1.9 * view.k} textAnchor={tall ? "end" : "middle"} dx={tall ? 18 : 0}>Old Town</text>
        {shown.map((r) => {
          const p = toPage(view, toKm(r.bus.lat, r.bus.lng));
          const on = r.bus.plate === picked;
          const right = p.x > w - 90;
          return (
            <g key={`${r.bus.plate} ${matrix}`} className={`sd-bus${on ? " is-picked" : ""}${r.state === "late" ? " is-late" : ""}`} style={{ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)` }}
              role="button" tabIndex={0} aria-pressed={on} aria-label={`Bus ${r.bus.plate}, ${r.state === "driving" ? "moving" : "standing"}`}
              onClick={() => onPick(r.bus.plate)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(r.bus.plate); } }}>
              <title>{r.bus.plate}</title>
              <circle r="14" className="sd-hit" />
              <BusShape moving={r.state === "driving"} scale={on ? 1.5 : 1} turn={noseTurn(view, r.bus.heading)} />
              {on && <text className="sd-plate" x={right ? -18 : 18} y={-12} textAnchor={right ? "end" : "start"}>{r.bus.plate}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
