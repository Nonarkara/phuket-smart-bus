/** The airport bus's road on the island, drawn on the hub's paper. Same terrain and same road as the console. */
import { useEffect, useRef, useState } from "react";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { matrixOf, toKm, toPage, type View } from "../passenger/view";
import { SOUTH_KM } from "../v2/NowDrawing";

const LAND = ["#e9e7df", "#e1ded3", "#d8d4c6", "#cec9b8", "#c3bda9", "#b8b19a", "#aca48b"];
const PLACES: [name: string, lat: number, lng: number, note?: string][] = [
  ["Airport", 8.1085, 98.307, "20 departures a day"], ["Patong", 7.896, 98.297], ["Rawai", 7.772, 98.322, "54 km away"],
];

export function HubIsland() {
  const el = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(() => Math.min(window.innerWidth, 1440));
  useEffect(() => {
    if (!el.current) return;
    const read = () => el.current && setW(el.current.clientWidth || 1440);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);
  const narrow = w < 700;
  const k = w / (SOUTH_KM + (narrow ? 5 : 6));
  const h = Math.round(Math.max(210, Math.min(640, k * 14)));
  // The road and its names stand in the lower part; the sea off the west coast holds the names.
  const names = h - (narrow ? 32 : 40);
  const view: View = { turned: true, k, ox: (w - SOUTH_KM * k) / 2, oy: names - (narrow ? 34 : 46) - 1.9 * k };
  const m = matrixOf(view);
  const road = ROADS.get("rawai-airport");
  return (
    <div className="lp-island" ref={el}>
      <svg width={w} height={h} role="img" aria-label="Phuket with north on the left. The airport bus runs 54 km down the west coast from the airport, through Patong, to Rawai.">
        <Terrain matrix={m} land={LAND} />
        <g transform={m}><path d={road} className="lp-island__road is-casing" /><path d={road} className="lp-island__road" /></g>
        {PLACES.map(([name, lat, lng, note]) => {
          const p = toPage(view, toKm(lat, lng));
          const anchor = !narrow || name === "Patong" ? "middle" : name === "Airport" ? "start" : "end";
          const x = anchor === "middle" ? p.x : anchor === "start" ? 16 : w - 16;
          return (
            <g key={name}>
              <path className="lp-island__lead" d={`M${p.x} ${p.y + 7}V${names - 20}`} />
              <circle className="lp-island__stop" cx={p.x} cy={p.y} r="6" />
              <text className="is-name" x={x} y={names} textAnchor={anchor}>{name}</text>
              {note && <text x={x} y={names + 21} textAnchor={anchor}>{note}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
