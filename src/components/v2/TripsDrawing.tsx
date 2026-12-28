/**
 * One recorded day on one line: place runs down the page, time runs across, and
 * every line is a bus. On the airport line the road itself stands beside it, so
 * a place on the island and the same place in the day share one line of the page.
 * Yellow drives away from the first terminal, white drives back. Salmon on the
 * edge is the longest wait at that end.
 */
import { useMemo } from "react";
import type { Departure } from "@shared/research";
import { serviceDayWindow } from "@shared/research";
import { AIRPORT_LINE, runsOf, type DayPoint } from "../../engine/dayLines";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, toKm, toPage, type View } from "../passenger/view";
import { LAND, SOUTH_KM, southAt, WEST_KM } from "./NowDrawing";
import type { LineDay } from "./Research";

export type Wait = { dir: "fwd" | "rev" | "lap"; from: number; to: number };

const PLACES: [stop: string, name: string][] = [
  ["Phuket Airport", "Airport"], ["Rawai Beach", "Rawai"], ["Patong PEA", "Patong"], ["Big C Kamala", "Kamala"],
  ["Karon Circle", "Karon"], ["Surin Beach", "Surin"], ["Kata Palm", "Kata"], ["Thalang Public Health Office", "Thalang"],
];
const NAME = 17;
const GAP_MIN = 6;
const TOP = 16;

type Path = { plate: string; dir: "fwd" | "rev" | "lap" | "idle"; seen: DayPoint[][]; silent: [DayPoint, DayPoint][] };

/** Break a trace where the tracker was silent, and keep the hole. */
function holes(points: DayPoint[]): Pick<Path, "seen" | "silent"> {
  const out: Pick<Path, "seen" | "silent"> = { seen: [], silent: [] };
  let part: DayPoint[] = [];
  for (const p of points) {
    const last = part[part.length - 1];
    if (last && p[0] - last[0] > GAP_MIN) { out.seen.push(part); out.silent.push([last, p]); part = []; }
    part.push(p);
  }
  if (part.length) out.seen.push(part);
  return out;
}

function pathsOf(line: LineDay, date: string): Path[] {
  const day0 = Date.parse(`${date}T00:00:00+07:00`);
  if (line.routeId === AIRPORT_LINE.routeId) {
    const window = serviceDayWindow(date);
    return window ? runsOf({ ...line, departures: line.departures ?? [] }, window[0]) : [];
  }
  return line.trips.map((t) => {
    const [a, b] = [(t.departMs - day0) / 60_000, (t.arriveMs - day0) / 60_000];
    const bus = line.buses.find((x) => x.plate === t.plate);
    return { plate: t.plate, dir: t.dir, ...holes((bus?.points ?? []).filter(([m]) => m >= a - 1 && m <= b + 1).map(([m, km]) => [m, km * 1000])) };
  });
}

export type Example = { plate: string; run: Path; at: { name: string; min: number; along: number }[] };
/** One bus to read the drawing by: a whole trip from the first end, never silent, leaving nearest to 10:00. */
export function exampleOf(line: LineDay, date: string): Example | null {
  if (line.loop) return null;
  const whole = pathsOf(line, date).filter((p) => p.dir === "fwd" && p.silent.length === 0 && p.seen.length === 1)
    .map((run) => ({ run, points: run.seen[0]! }))
    .filter(({ points }) => points[0]![1] < 1500 && points[points.length - 1]![1] > line.lengthM - 1500);
  if (whole.length === 0) return null;
  const { run, points } = whole.reduce((a, b) => (Math.abs(b.points[0]![0] - 600) < Math.abs(a.points[0]![0] - 600) ? b : a));
  const first = points[0]!, last = points[points.length - 1]!;
  const patong = line.routeId === AIRPORT_LINE.routeId ? AIRPORT_LINE.stops.find((s) => s.name.trim() === "Patong PEA")!.alongM : null;
  const middle = patong === null ? undefined : points.find((p) => p[1] >= patong);
  return { plate: run.plate, run, at: [{ name: line.from, min: first[0], along: first[1] }, ...(middle ? [{ name: "Patong", min: middle[0], along: middle[1] }] : []), { name: line.to, min: last[0], along: last[1] }] };
}
export const clock = (min: number) => { const m = Math.round(min); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

export function TripsDrawing({ line, date, w, h, words, tall, focus, onFocus, waits, nowMin, label, example }: {
  line: LineDay;
  date: string;
  w: number;
  h: number;
  /** The room the words keep on the left, in the sea. */
  words: number;
  tall: boolean;
  focus: string | null;
  onFocus: (plate: string) => void;
  waits: Wait[];
  /** Today only: the minute it is now. */
  nowMin: number | null;
  label: string;
  /** The bus the reader is shown first, with its times written on it. Gone once the reader picks a bus. */
  example: Example | null;
}) {
  const airport = line.routeId === AIRPORT_LINE.routeId;
  const paths = useMemo(() => pathsOf(line, date), [line, date]);
  const bottom = h - 34;
  const k = (bottom - TOP) / SOUTH_KM;
  const island = airport && !tall;
  const view: View = { turned: false, k, ox: words + 26 + k * WEST_KM[1], oy: TOP };
  const roadRight = view.ox - k * WEST_KM[0] + 14;
  const left = island ? roadRight + 84 : tall ? 70 : words + 210;
  const right = w - (tall ? 14 : 28);

  const all = paths.flatMap((p) => p.seen.flatMap((s) => [s[0]![0], s[s.length - 1]![0]]));
  const x0 = all.length ? Math.floor((Math.min(...all) - 10) / 60) * 60 : 300;
  const x1 = Math.max(x0 + 240, Math.ceil((Math.max(nowMin ?? 0, ...all, x0) + 10) / 60) * 60);
  const sx = (m: number) => left + ((m - x0) / (x1 - x0)) * (right - left);
  const sy = (metres: number) => (airport ? TOP + southAt(metres) * k : TOP + (metres / line.lengthM) * (bottom - TOP));

  const places = useMemo(() => {
    const taken: number[] = [];
    const put = (name: string, y: number, x: number | null) => {
      if (taken.some((t) => Math.abs(t - y) < NAME * 1.25)) return [];
      taken.push(y);
      return [{ name, y, x }];
    };
    if (airport) return PLACES.flatMap(([stop, name]) => {
      const s = AIRPORT_LINE.stops.find((q) => q.name.trim() === stop);
      if (!s) return [];
      const p = toPage(view, toKm(s.lat, s.lng));
      return put(name, p.y, p.x);
    });
    const ends = [line.stops[0], line.stops[line.stops.length - 1]].filter((s) => s !== undefined);
    return [...ends, ...line.stops.slice(1, -1)].flatMap((s) => put(s.name.trim(), sy(s.alongM), null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, w, h, words, tall]);

  const d = (points: DayPoint[]) => points.map(([m, along], i) => `${i ? "L" : "M"}${sx(m).toFixed(1)} ${sy(along).toFixed(1)}`).join("");
  const perHour = ((right - left) / (x1 - x0)) * 60;
  const every = perHour >= 34 ? 1 : perHour >= 17 ? 2 : 4;
  const hours: number[] = [];
  for (let m = x0; m <= x1; m += 60) if ((m / 60) % every === 0) hours.push(m);
  // Yellow on top: it is the way most arriving riders go.
  const drawn = [...paths].sort((a, b) => Number(a.plate === focus) - Number(b.plate === focus) || Number(a.dir === "fwd") - Number(b.dir === "fwd"));
  const fits = (name: string) => { const room = (left - words - 14) / NAME; let t = name; while (ems(t) > room && t.includes(" ")) t = t.slice(0, t.lastIndexOf(" ")); return t; };

  const nearEdge = nowMin !== null && sx(nowMin) + 40 > w;

  return (
    <svg className={`sd td${focus ? " has-focus" : example ? " has-example" : ""}`} width={w} height={h} role="group" aria-label={label}>
      {island && (
        <>
          <defs><clipPath id="td-land"><rect x="0" y="0" width={roadRight} height={h} /></clipPath></defs>
          <g clipPath="url(#td-land)">
            <Terrain matrix={matrixOf(view)} land={LAND} />
            <g transform={matrixOf(view)}>
              <path d={ROADS.get(line.routeId)} className="sd-road is-casing" />
              <path d={ROADS.get(line.routeId)} className="sd-road" />
            </g>
          </g>
        </>
      )}
      {hours.map((m) => (
        <g key={m}>
          <path className="td-grid" d={`M${sx(m)} ${TOP}V${bottom}`} />
          <text className="td-hour" x={sx(m)} y={bottom + 24} textAnchor="middle">{String((m / 60) % 24).padStart(2, "0")}</text>
        </g>
      ))}
      {places.map((p) => (
        <g key={p.name}>
          <path className="td-grid" d={`M${left} ${p.y}H${right}`} />
          {p.x !== null && island && <><path className="sd-lead" d={`M${p.x} ${p.y}H${left}`} /><circle className="sd-stop" cx={p.x} cy={p.y} r="4.5" /></>}
          <text className="td-place" x={left - 9} y={p.y + 6} textAnchor="end">{fits(p.name)}</text>
        </g>
      ))}
      {waits.map((g) => {
        const y = g.dir === "rev" ? bottom : TOP;
        return <path key={g.dir} className="td-wait" d={`M${sx(g.from)} ${y}H${sx(g.to)}`} />;
      })}
      {drawn.map((p, i) => (
        <g key={i} className={`td-run is-${p.dir}${p.plate === focus ? " is-picked" : ""}`} onClick={() => onFocus(p.plate)}>
          <title>{p.plate}</title>
          <path className="is-silent" d={p.silent.map(d).join("")} />
          <path d={p.seen.map(d).join("")} />
          <path className="td-hit" d={p.seen.map(d).join("")} />
        </g>
      ))}
      {!focus && example && (
        <g className="td-example" onClick={() => onFocus(example.plate)}>
          <path d={example.run.seen.map(d).join("")} />
          {example.at.map((p, i) => (
            <g key={p.name}>
              <circle cx={sx(p.min)} cy={sy(p.along)} r="6" />
              <text x={sx(p.min) + 12} y={sy(p.along) + (i === 0 ? 20 : i === example.at.length - 1 ? -8 : 6)}>{clock(p.min)}</text>
            </g>
          ))}
        </g>
      )}
      {nowMin !== null && nowMin > x0 && <><path className="td-now" d={`M${sx(nowMin)} ${TOP - 6}V${bottom}`} /><text className="td-hour is-now" x={sx(nowMin) + (nearEdge ? -7 : 7)} y={TOP + 6} textAnchor={nearEdge ? "end" : "start"}>now</text></>}
    </svg>
  );
}
