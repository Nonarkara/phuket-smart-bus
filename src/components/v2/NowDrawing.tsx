/**
 * The Now screen's drawing: the airport road on the island, and beside it the
 * day's runs along the same road. A place on the map and the same place in the
 * runs share one line of the page, so a gap between two lines is a wait at that
 * place.
 *
 * Wide, north is on the left and time runs down from now. Tall, north is up and
 * time runs left from now.
 */
import { memo, useMemo } from "react";
import { AIRPORT_LINE, type BusRun, type DayPoint } from "../../engine/dayLines";
import { BusShape, ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, noseTurn, toKm, toPage, type View } from "../passenger/view";

export type DrawnBus = { id: string; plate: string; lat: number; lng: number; heading: number; moving: boolean; airportLine: boolean };

/** A wait at one end of the road, in minutes of the service day. */
export type DrawnWait = { end: "airport" | "rawai"; fromMin: number; toMin: number; min: number };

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
  /** The chart of runs, in page pixels. `now` is the edge beside the road. */
  chart: { left: number; right: number; top: number; bottom: number };
  /** The land is drawn inside this window; the rest is sea. */
  land: { left: number; right: number; top: number; bottom: number };
};

export function wideLayout(w: number, h: number, mast: number, foot: number): Layout {
  const side = w < 1200 ? 206 : 238;
  const k = (w - side * 2) / SOUTH_KM;
  const room = h - mast - foot;
  // The whole road shows under the masthead, then its beaches, then the names.
  const oy = mast + 24 - k * WEST_KM[0];
  const beaches = oy + k * 4.2 + 44;
  const top = Math.round(Math.max(mast + room * 0.45, oy + k * WEST_KM[1] + 74, Math.min(beaches, mast + room * 0.56)));
  return {
    view: { turned: true, k, ox: side, oy },
    chart: { left: side, right: side + k * SOUTH_KM, top, bottom: h - foot },
    land: { left: 0, right: w, top: mast, bottom: top },
  };
}

export function tallLayout(w: number, h: number): Layout {
  const k = (h - 44) / SOUTH_KM;
  const road = k * (WEST_KM[1] - WEST_KM[0]);
  const ox = w - 14 - road + k * WEST_KM[1];
  const now = w - 14 - road - 66;
  return {
    view: { turned: false, k, ox, oy: 16 },
    chart: { left: 14, right: now, top: 16, bottom: 16 + k * SOUTH_KM },
    land: { left: now, right: w, top: 0, bottom: h },
  };
}

/** The first minute the chart shows: the start of service, but never less than four hours. A narrow chart holds only those four. */
export const chartStart = (now: number, room: number) => (room < 260 ? now - 240 : Math.min(330, now - 240));

const trace = (points: DayPoint[], place: (along: number) => number) =>
  points.map(([m, along], i) => `${i ? "L" : "M"}${m} ${place(along).toFixed(1)}`).join("");

const Runs = memo(function Runs({ runs, view }: { runs: readonly BusRun[]; view: View }) {
  const paths = useMemo(() => {
    const place = (along: number) => (view.turned ? view.ox : view.oy) + southAt(along) * view.k;
    return (["rev", "fwd"] as const).map((dir) => {
      const mine = runs.filter((r) => r.dir === dir);
      return {
        dir,
        seen: mine.flatMap((r) => r.seen.map((p) => trace(p, place))).join(""),
        silent: mine.flatMap((r) => r.silent.map((p) => trace(p, place))).join(""),
      };
    });
  }, [runs, view]);
  return <>{paths.map((p) => (
    <g key={p.dir} className={`nd-run is-${p.dir}`}>
      <path d={p.silent} className="is-silent" />
      <path d={p.seen} />
    </g>
  ))}</>;
});

/** Does the drawing reach this far? The town and the east coast lie beyond its edge. */
export function isDrawn({ view, land }: Layout, b: Pick<DrawnBus, "lat" | "lng">): boolean {
  const p = toPage(view, toKm(b.lat, b.lng));
  return p.x >= land.left + 8 && p.x <= land.right - 8 && p.y >= land.top + 8 && p.y <= land.bottom - 8;
}

export function NowDrawing({ width, height, layout, now, runs, upTo, buses, nameSize, focusedId, onBus, waits, label }: {
  width: number;
  height: number;
  layout: Layout;
  /** Minute of the service day. */
  now: number;
  runs: readonly BusRun[];
  /** The runs are known up to this minute; null = up to now. */
  upTo: number | null;
  buses: readonly DrawnBus[];
  nameSize: number;
  focusedId: string | null;
  onBus: (id: string) => void;
  /** The day's longest wait at each end, where it is worth a mark. */
  waits: readonly DrawnWait[];
  label: string;
}) {
  const { view, chart, land } = layout;
  const turned = view.turned;
  const depth = turned ? chart.bottom - chart.top : chart.right - chart.left;
  const start = chartStart(now, depth);
  const pace = depth / (now - start);
  const at = (m: number) => (turned ? chart.top + (now - m) * pace : chart.right - (now - m) * pace);
  // The runs are drawn in minutes and page places, then laid on the page in one move.
  const minutes = turned ? `matrix(0 ${-pace} 1 0 0 ${chart.top + now * pace})` : `matrix(${pace} 0 0 1 ${chart.right - now * pace} 0)`;
  const matrix = matrixOf(view);

  const places = useMemo(() => {
    const taken: [number, number][] = [];
    return PLACES.flatMap(([stop, name]) => {
      const s = AIRPORT_LINE.stops.find((q) => q.name.trim() === stop);
      if (!s) return [];
      const p = toPage(view, toKm(s.lat, s.lng));
      const mid = turned ? p.x : p.y;
      const half = turned ? (ems(name) * nameSize) / 2 + 7 : nameSize * 0.62;
      const free = taken.every(([a, b]) => mid + half < a || mid - half > b);
      if (!free) return [];
      taken.push([mid - half, mid + half]);
      return [{ name, ...p }];
    });
  }, [view, turned, nameSize]);

  const every = pace * 60 >= (turned ? 20 : 30) ? 1 : pace * 60 >= 12 ? 2 : 4;
  const hours = [];
  for (let m = Math.ceil(start / 60) * 60; m < now; m += 60) if ((m / 60) % every === 0) hours.push(m);
  const hourRoom = turned ? 16 : 26;

  return (
    <svg className="nd" width={width} height={height} role="group" aria-label={label}>
      <defs>
        <clipPath id="nd-land"><rect x={land.left} y={land.top} width={land.right - land.left} height={land.bottom - land.top} /></clipPath>
        <clipPath id="nd-chart"><rect x={chart.left - 3} y={chart.top - (turned ? 0 : 3)} width={chart.right - chart.left + (turned ? 6 : 3)} height={chart.bottom - chart.top + (turned ? 0 : 6)} /></clipPath>
      </defs>
      <g clipPath="url(#nd-land)">
        <Terrain matrix={matrix} land={LAND} />
        <g transform={matrix}>
          {[...ROADS].filter(([id]) => id !== AIRPORT_LINE.routeId).map(([id, d]) => <path key={id} d={d} className="nd-road is-other" />)}
          <path d={ROADS.get(AIRPORT_LINE.routeId)} className="nd-road is-casing" />
          <path d={ROADS.get(AIRPORT_LINE.routeId)} className="nd-road" />
        </g>
      </g>

      {hours.map((m) => {
        const q = at(m);
        const name = String((m / 60 + 24) % 24).padStart(2, "0");
        return (
          <g key={m}>
            <path className="nd-grid" d={turned ? `M${chart.left} ${q}H${chart.right}` : `M${q} ${chart.top}V${chart.bottom}`} />
            {now - m > hourRoom / pace && (turned
              ? <text className="nd-hour" x={chart.left - 11} y={q + 5} textAnchor="end">{name}</text>
              : q > chart.left + 8 && <text className="nd-hour" x={q} y={chart.bottom + 19} textAnchor="middle">{name}</text>)}
          </g>
        );
      })}
      {places.map((p) => (
        <g key={p.name}>
          <path className="nd-grid" d={turned ? `M${p.x} ${chart.top}V${chart.bottom}` : `M${chart.left} ${p.y}H${chart.right}`} />
          <path className="nd-lead" d={turned ? `M${p.x} ${p.y}V${chart.top - 12 - nameSize * 1.15}` : `M${p.x} ${p.y}H${chart.right + 14 + ems(p.name) * nameSize}`} />
          <circle className="nd-stop" cx={p.x} cy={p.y} r="4.5" />
          <text className="nd-place" fontSize={nameSize} x={turned ? p.x : chart.right + 9} y={turned ? chart.top - 14 : p.y + nameSize * 0.35} textAnchor={turned ? "middle" : "start"}>{p.name}</text>
        </g>
      ))}
      <g clipPath="url(#nd-chart)"><g transform={minutes}><Runs runs={runs} view={view} /></g></g>
      {waits.map((w) => {
        // On the edge of the runs where that end of the road is, as on Trips.
        const from = Math.max(w.fromMin, start);
        if (w.toMin <= from) return null;
        const long = Math.abs(at(w.toMin) - at(from));
        const airport = w.end === "airport";
        return turned
          ? <rect key={w.end} className="nd-wait" x={airport ? chart.left - 4 : chart.right - 4} width="8" y={at(w.toMin)} height={long}><title>{w.min} min without a bus</title></rect>
          : <rect key={w.end} className="nd-wait" x={at(from)} width={long} y={airport ? chart.top - 4 : chart.bottom - 4} height="8"><title>{w.min} min without a bus</title></rect>;
      })}
      {upTo !== null && (turned
        ? <rect className="nd-unread" x={chart.left} y={chart.top} width={chart.right - chart.left} height={Math.min(depth, (now - upTo) * pace)} />
        : <rect className="nd-unread" x={Math.max(chart.left, at(upTo))} y={chart.top} width={Math.min(depth, (now - upTo) * pace)} height={chart.bottom - chart.top} />)}
      <path className="nd-now" d={turned ? `M${chart.left} ${chart.top}H${chart.right}` : `M${chart.right} ${chart.top}V${chart.bottom}`} />
      {turned
        ? <text className="nd-hour is-now" x={chart.left - 11} y={chart.top + 5} textAnchor="end">now</text>
        : <text className="nd-hour is-now" x={chart.right} y={chart.bottom + 19} textAnchor="middle">now</text>}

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
