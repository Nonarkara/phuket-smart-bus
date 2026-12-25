/**
 * The two pictures of /opsim. The airport road on the island with the buses on
 * it, as close together as the chosen fleet can run them; and under it one
 * column for each bus added: what its riders pay, what they save, and the line
 * a bus has to reach to pay for itself.
 */
import { useMemo } from "react";
import type { Plan } from "../../engine/fleetInvest";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { BusShape, ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, toKm, toPage, type Point, type View } from "../passenger/view";
import { SOUTH_KM, WEST_KM } from "./NowDrawing";

/** The island in the red of the ฿100 note, which is the fare. */
export const LAND = ["#6d2438", "#7d2f43", "#8f3d4f", "#a24e5c", "#b5636c", "#c97d80", "#dd9d99"];

const PLACES: [stop: string, name: string][] = [["Phuket Airport", "Airport"], ["Rawai Beach", "Rawai"], ["Patong PEA", "Patong"], ["Big C Kamala", "Kamala"], ["Karon Circle", "Karon"], ["Surin Beach", "Surin"], ["Kata Palm", "Kata"]];
type Track = { cum: number[]; pts: Point[] };
/** A road measured along its length, from the airport end. */
export function trackOf(poly: number[][]): Track {
  const cum = [0];
  const pts = poly.map((p) => toKm(p[0]!, p[1]!));
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return { cum, pts };
}
const AIRPORT_TRACK = trackOf(AIRPORT_LINE.poly[0]![0]! > AIRPORT_LINE.poly.at(-1)![0]! ? AIRPORT_LINE.poly : [...AIRPORT_LINE.poly].reverse());

/** A point on the road, `share` of the way from the airport, and which way the road runs there on the page. */
export function onRoad(view: View, share: number, { cum, pts }: Track = AIRPORT_TRACK) {
  const d = share * cum.at(-1)!;
  const i = Math.min(pts.length - 1, Math.max(1, cum.findIndex((c) => c >= d)));
  const t = (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1);
  const [a, b] = [toPage(view, pts[i - 1]!), toPage(view, pts[i]!)];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, turn: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
}

/** `gapShare`: how much of the road lies between one bus and the next going the same way. */
export function RoadBand({ width, height, left, right, top, gapShare, label }: { width: number; height: number; left: number; right: number; top: number; gapShare: number; label: string }) {
  const view = useMemo<View>(() => {
    const k = (width - left - right) / SOUTH_KM;
    return { turned: true, k, ox: left, oy: top - k * WEST_KM[0] };
  }, [width, left, right, top]);
  const m = matrixOf(view);
  const places = useMemo(() => {
    const taken: [number, number][] = [];
    return PLACES.flatMap(([stop, name]) => {
      const s = AIRPORT_LINE.stops.find((q) => q.name.trim() === stop);
      if (!s) return [];
      const p = toPage(view, toKm(s.lat, s.lng));
      const half = (ems(name) * 17) / 2 + 8;
      if (taken.some(([a, b]) => p.x + half > a && p.x - half < b)) return [];
      taken.push([p.x - half, p.x + half]);
      return [{ name, ...p }];
    });
  }, [view]);
  const buses = [];
  for (let s = gapShare / 2; s < 1; s += gapShare) {
    buses.push({ key: `s${s}`, south: true, ...onRoad(view, s) });
    // Half a gap further on, so the two directions are never drawn on top of each other.
    if (s + gapShare / 2 < 1) buses.push({ key: `n${s}`, south: false, ...onRoad(view, s + gapShare / 2) });
  }
  return (
    <svg className="sd os-road" width={width} height={height} role="img" aria-label={label}>
      <Terrain matrix={m} land={LAND} />
      <g transform={m}><path d={ROADS.get(AIRPORT_LINE.routeId)} className="sd-road is-casing" /><path d={ROADS.get(AIRPORT_LINE.routeId)} className="sd-road" /></g>
      {places.map((p) => (
        <g key={p.name}>
          <path className="sd-lead" d={`M${p.x} ${p.y}V${height - 28}`} />
          <circle className="sd-stop" cx={p.x} cy={p.y} r="4.5" />
          <text className="sd-place" x={p.x} y={height - 10} textAnchor="middle">{p.name}</text>
        </g>
      ))}
      {buses.map((b) => <g key={b.key} className={b.south ? "is-picked" : ""} transform={`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)})`}><BusShape moving turn={b.south ? b.turn : b.turn + 180} scale={width < 600 ? 0.8 : 1.15} /></g>)}
    </svg>
  );
}

const million = (n: number) => `฿${(n / 1e6).toFixed(1)}M`;

export function BusColumns({ plan, added, fleetToday, width, height, onPick }: { plan: Plan; added: number; fleetToday: number; width: number; height: number; onPick: (n: number) => void }) {
  const n = plan.buses.length;
  const narrow = width < 600;
  const left = narrow ? 0 : 8;
  const step = (width - left) / n;
  const top = narrow ? 84 : 62;
  const base = height - 52;
  const peak = Math.max(plan.yearlyCost * 1.12, ...plan.buses.map((b) => b.fares + b.savings + Math.max(0, b.carbon)));
  const y = (v: number) => base - (v / peak) * (base - top);
  const x = (i: number) => left + i * step;
  const wide = step * (narrow ? 0.72 : 0.62);
  const line = y(plan.yearlyCost);
  const mark = (count: number, words: string, row: number) => {
    // The mark stands after the last bus it counts.
    const at = x(count) - (step - wide) / 2;
    const size = 17;
    const end = at + ems(words) * size + 10 > width;
    return (
      <g key={words}>
        <path className="os-mark" d={`M${at} ${row - 14}V${base}`} />
        <text className="os-markname" x={end ? at - 7 : at + 7} y={row} textAnchor={end ? "end" : "start"}>{words}</text>
      </g>
    );
  };
  const best = plan.best ? `Sweet spot: ${fleetToday + plan.best} buses` : `Sweet spot: no added bus`;
  return (
    <svg className="sd os-columns" width={width} height={height} role="img" aria-label={`One column for each added bus. ${best}. Worth it for the island: up to ${fleetToday + plan.islandLimit} buses. One bus costs ${million(plan.yearlyCost)} a year.`}>
      {plan.buses.map((b, i) => {
        const on = b.n <= added;
        const fares = base - y(b.fares);
        const gain = base - y(b.savings + Math.max(0, b.carbon));
        return (
          <g key={b.n} className={on ? "os-bus is-on" : "os-bus"} onClick={() => onPick(b.n)}>
            <rect className="sd-hit" x={x(i)} y={top} width={step} height={height - top} />
            <rect className="os-fares" x={x(i) + (step - wide) / 2} y={base - fares} width={wide} height={fares} />
            <rect className="os-gain" x={x(i) + (step - wide) / 2} y={base - fares - gain} width={wide} height={gain} />
            <text className="os-count" x={x(i) + step / 2} y={base + 44} textAnchor="middle">{!narrow || i % 3 === 0 || b.n === added ? fleetToday + b.n : ""}</text>
            <g className={on ? "is-picked" : ""} transform={`translate(${x(i) + step / 2} ${base + 15})`}><BusShape moving scale={narrow ? 0.55 : 1.05} /></g>
            <title>{`Bus ${fleetToday + b.n}: about ${Math.round(b.riders)} more riders a day, ${million(b.fares)} in fares a year, by estimate.`}</title>
          </g>
        );
      })}
      <path className="os-cost" d={`M${left} ${line}H${width}`} />
      {mark(plan.best, best, narrow ? 18 : 16)}
      {mark(plan.islandLimit, `Worth it for the island: ${fleetToday + plan.islandLimit}`, narrow ? 44 : 42)}
    </svg>
  );
}
