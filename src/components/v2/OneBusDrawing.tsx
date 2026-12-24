/**
 * One bus's day: the road it drove on the island, and its speed under it. Both
 * are made only of positions it sent, so a silent tracker is a hole in both.
 */
import { useId, useMemo } from "react";
import type { BusDay, FixRow } from "../../engine/busDay";
import { BusShape, ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, noseTurn, toKm, toPage, type View } from "../passenger/view";
import { LAND } from "./NowDrawing";

type Box = { l: number; r: number; t: number; b: number };

const PLACES: [name: string, lat: number, lng: number][] = [
  ["Airport", 8.1085, 98.307], ["Patong", 7.896, 98.297], ["Rawai", 7.772, 98.322], ["Phuket Town", 7.8835, 98.3905], ["Kamala", 7.952, 98.283],
  ["Karon", 7.843, 98.294], ["Thalang", 8.02, 98.333], ["Chalong", 7.846, 98.339], ["Kathu", 7.911, 98.347], ["Surin", 7.976, 98.28], ["Kata", 7.82, 98.299],
];

/** The bus's whole day in the box, never closer than a view of the nearest few kilometres. */
function frame(points: readonly { lat: number; lng: number }[], box: Box, turned: boolean): View {
  const pts = (points.length ? points : [{ lat: 8.1, lng: 98.3 }, { lat: 7.78, lng: 98.32 }]).map((p) => toKm(p.lat, p.lng));
  const span = (v: number[], least: number) => {
    const [a, b] = [Math.min(...v), Math.max(...v)];
    const pad = Math.max(1.1, (least - (b - a)) / 2);
    return [a - pad, b + pad] as const;
  };
  const [x0, x1] = span(pts.map((p) => p.x), 9);
  const [y0, y1] = span(pts.map((p) => p.y), 7);
  const [bw, bh] = [box.r - box.l, box.b - box.t];
  const k = turned ? Math.min(bw / (x1 - x0), bh / (y1 - y0)) : Math.min(bw / (y1 - y0), bh / (x1 - x0));
  const [cx, cy] = [(box.l + box.r) / 2, (box.t + box.b) / 2];
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  return turned ? { turned, k, ox: cx - mx * k, oy: cy - my * k } : { turned, k, ox: cx + my * k, oy: cy - mx * k };
}

export function BusRoad({ day, w, h, turned, now, label }: { day: BusDay; w: number; h: number; turned: boolean; now: { lat: number; lng: number; heading: number; moving: boolean } | null; label: string }) {
  const id = useId();
  const box = { l: 0, r: w, t: 0, b: h };
  const view = useMemo(() => frame(day.fixes, box, turned), [day, w, h, turned]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = matrixOf(view);
  const at = (lat: number, lng: number) => toPage(view, toKm(lat, lng));
  const parts = useMemo(() => day.parts.map((p) => (p.length > 1 ? `M${p.map((f) => { const q = at(f.lat, f.lng); return `${q.x.toFixed(1)} ${q.y.toFixed(1)}`; }).join("L")}` : "")), [day, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const bus = now ? at(now.lat, now.lng) : null;
  // A name keeps clear of the ones before it, of the bus, and of the edge.
  const taken: Box[] = bus ? [{ l: bus.x - 30, r: bus.x + 30, t: bus.y - 26, b: bus.y + 26 }] : [];
  const names = PLACES.flatMap(([name, lat, lng]) => {
    const p = at(lat, lng);
    const half = ems(name) * 9 + 6;
    // Under the place when north is left; beside it, out to sea or inland, when north is up.
    const y = turned ? p.y + 34 : p.y + 6;
    if (p.x < 0 || p.x > w || y < 20 || y > h - 10) return [];
    const x = Math.max(half + 4, Math.min(w - half - 4, turned ? p.x : p.x + (half + 12) * (lng < 98.325 ? -1 : 1)));
    const b = { l: x - half, r: x + half, t: y - 20, b: y + 8 };
    if (taken.some((o) => b.l < o.r && b.r > o.l && b.t < o.b && b.b > o.t)) return [];
    taken.push(b);
    return [{ name, x, y }];
  });
  return (
    <svg className="sd" width={w} height={h} role="img" aria-label={label}>
      <defs><clipPath id={id}><rect width={w} height={h} /></clipPath></defs>
      <g clipPath={`url(#${id})`}>
        <Terrain matrix={m} land={LAND} />
        <g transform={m}>{[...ROADS].map(([r, d]) => <path key={r} d={d} className="ob-line" />)}</g>
        {parts.map((d, i) => d && <path key={i} d={d} className="ob-road" />)}
        {names.map((n) => <text key={n.name} className="sd-place" x={n.x} y={n.y} textAnchor="middle">{n.name}</text>)}
        {bus && now && <g transform={`translate(${bus.x} ${bus.y})`} className="sd-bus is-picked"><BusShape moving={now.moving} scale={1.7} turn={now.moving ? noseTurn(view, now.heading) : 0} /></g>}
      </g>
    </svg>
  );
}

export function BusSpeed({ day, date, w, h, left, right }: { day: BusDay; date: string; w: number; h: number; left: number; right: number }) {
  const midnight = Date.parse(`${date}T00:00:00+07:00`);
  const min = (f: FixRow) => (f.fix_ms - midnight) / 60_000;
  const first = day.fixes[0];
  const last = day.fixes.at(-1);
  const t0 = Math.min(300, first ? Math.floor(min(first) / 60) * 60 : 300);
  const t1 = Math.max(1440, last ? Math.ceil(min(last) / 60) * 60 : 1440);
  const top = Math.max(80, Math.ceil(Math.max(0, ...day.fixes.map((f) => f.speed_kph ?? 0)) / 40) * 40);
  const [y0, y1] = [28, h - 26];
  const X = (m: number) => left + ((m - t0) / (t1 - t0)) * (right - left);
  const Y = (v: number) => y1 - (v / top) * (y1 - y0);
  const step = right - left < 460 ? 6 : 3;
  const hours: number[] = [];
  for (let m = Math.ceil(t0 / (step * 60)) * step * 60; m <= t1; m += step * 60) hours.push(m);
  return (
    <svg className="sd ob-speed" width={w} height={h} role="img" aria-label={`Speed through the day, in km/h, up to ${top}`}>
      <text className="ob-title" x={left} y={14}>Speed through the day, km/h</text>
      {[0, top / 2, top].map((v) => (
        <g key={v}><path className="ob-grid" d={`M${left} ${Y(v)}H${right}`} /><text className="ob-small" x={left - 8} y={Y(v) + 5} textAnchor="end">{v}</text></g>
      ))}
      {hours.map((m) => <text key={m} className="ob-small" x={X(m)} y={h - 4} textAnchor="middle">{String((m / 60) % 24).padStart(2, "0")}</text>)}
      {day.parts.map((p, i) => {
        const sent = p.filter((f) => f.speed_kph !== null);
        return sent.length > 1 && <path key={i} className="ob-trace" d={`M${sent.map((f) => `${X(min(f)).toFixed(1)} ${Y(f.speed_kph!).toFixed(1)}`).join("L")}`} />;
      })}
    </svg>
  );
}
