/**
 * The island as something to choose from: each place is a button at the end of
 * a thin line from where it stands. The sheets use it for "where are you" and
 * for the ticket. No buses here: this drawing asks a question, the board answers it.
 *
 * Wide, north is on the left and the names stand on one line under the land.
 * Tall, north is up and the names stand in the sea. A short town line keeps
 * north up at both, and on a phone its names step down under it.
 */
import { useLayoutEffect, useMemo, useState } from "react";
import { type Line } from "../v2/fleetRows";
import type { Stop } from "./arrivals";
import { ROADS, roadPath, Terrain } from "./IslandMap";
import { ems, fitLine, matrixOf, toKm, toPage, type View } from "./view";

/** `inland`: stands on the far side of the island, so its name does not join the beaches'. */
export type Pick = { id: string; at: Stop; name: string; inland?: boolean; /** Named, not offered: the stop the rider stands at. */ fixed?: boolean; /** Left out where the sea is narrow. */ spare?: boolean; /** On a loop: which side of its dot has room. */ left?: boolean };

const ROW = 44; // a finger

/** The road a rider covers between two stops, always the way the bus drives round a loop. */
export function rideBetween(line: Line, from: Stop, to: Stop): string {
  const cut = (a: number, b: number) => line.poly.filter((_, i) => line.cum[i]! >= a && line.cum[i]! <= b);
  if (line.loop && to.alongM < from.alongM) return roadPath({ poly: [...cut(from.alongM, Infinity), ...cut(0, to.alongM)] });
  const [a, b] = [from.alongM, to.alongM].sort((x, y) => x - y);
  return roadPath({ poly: cut(a!, b!) });
}

/** Keep things in order and at least their own size apart, inside the two ends. Neighbours that collide give way equally. */
export function spread(want: number[], half: number[], lo: number, hi: number): number[] {
  const up: number[] = [], down: number[] = [];
  want.forEach((x, i) => up.push(Math.max(x, i ? up[i - 1]! + half[i - 1]! + half[i]! : lo + half[i]!)));
  for (let i = want.length - 1; i >= 0; i--) down[i] = Math.min(want[i]!, i === want.length - 1 ? hi - half[i]! : down[i + 1]! - half[i + 1]! - half[i]!);
  // Each pass keeps the distances and one of the ends, so their middle keeps the distances too. Then the ends are put right.
  const out = up.map((x, i) => (x + down[i]!) / 2);
  out.forEach((x, i) => { out[i] = Math.max(x, i ? out[i - 1]! + half[i - 1]! + half[i]! : lo + half[i]!); });
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i]!, i === out.length - 1 ? hi - half[i]! : out[i + 1]! - half[i + 1]! - half[i]!);
  return out;
}

/** The room there is, and the size its names are set in. */
function useBox() {
  const [node, ref] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState({ w: 390, screen: 800, type: 18 });
  useLayoutEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return;
    const read = () => { if (node.clientWidth) setBox({ w: node.clientWidth, screen: window.innerHeight, type: parseFloat(getComputedStyle(node).fontSize) || 18 }); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(node);
    window.addEventListener("resize", read);
    return () => { ro.disconnect(); window.removeEventListener("resize", read); };
  }, [node]);
  return { ref, ...box };
}

export function PickIsland({ line, roads, ride, here, lit, picks: given, picked, onPick, label, share = 0.62 }: {
  /** The line that decides the shape of the drawing. */
  line: Line;
  /** Every road to draw. */
  roads: readonly Line[];
  /** The part of the road in yellow. */
  ride?: string;
  here: Stop;
  /** A stop pointed at in the list beside the drawing. */
  lit?: Stop | null;
  picks: Pick[];
  picked?: string;
  /** Without it the names are words, not buttons. */
  onPick?: (id: string) => void;
  label: string;
  /** How much of the window's height a wide drawing may take. */
  share?: number;
}) {
  const { ref, w, screen, type } = useBox();
  const long = line.routeId === "rawai-airport";
  const wide = w >= 640;
  const u = wide ? Math.max(1, Math.min(w / 1340, screen / 860, 1.8)) : 1;
  const row = ROW * (wide ? Math.max(1, u * 0.95) : 1);
  const picks = wide ? given : given.filter((p) => !p.spare);

  const { view, h, foot } = useMemo((): { view: View; h: number; foot: number } => {
    if (long && wide) {
      // Old Town lies 13 km east of the airport's line, the last cape 3 km west of it.
      const k = Math.min((w - 130 * u) / 37.2, (screen * share - 70 * u) / 17);
      const foot = 17 * k + 10 * u;
      return { view: { turned: true, k, ox: (w - 37.2 * k) / 2 - 4 * u, oy: 14 * k + 8 * u }, h: foot + row, foot };
    }
    if (long) {
      const h = Math.max(410, Math.min(600, screen * 0.52));
      const k = Math.min((h - 62) / 37.2, (w - 205) / 17);
      // The western cape, 3.3 km out, stays clear of the names in the sea.
      return { view: { turned: false, k, ox: Math.max((w - 17 * k) / 2, 90 + 3.3 * k), oy: 32 }, h, foot: h };
    }
    if (line.loop) {
      // The loop doubles back on itself, so its names stand on the land beside their dots.
      const h = wide ? screen * share : 400;
      const side = wide ? 190 * u : 124;
      return { view: fitLine(line, { left: side, right: w - side, top: 40, bottom: h - 40 }), h, foot: h };
    }
    // The easternmost name reads to the right of its own line.
    const east = line.stops.reduce((a, b) => (b.lng > a.lng ? b : a));
    const first = given.filter((p) => !p.spare).reduce((a, b) => (Math.abs(b.at.lng - east.lng) < Math.abs(a.at.lng - east.lng) ? b : a));
    const land = wide ? Math.min(screen * share - row - 20, w * 0.42) : 210;
    const foot = land + 10;
    return { view: fitLine(line, { left: wide ? 120 * u : 40, right: w - (wide ? 120 * u : ems(first.name) * type + 32), top: 40, bottom: land - 30 }), h: wide ? foot + row : foot + picks.length * 40 + 8, foot };
  }, [long, wide, w, screen, share, u, row, type, line, given, picks.length]);

  const page = (s: { lat: number; lng: number }) => toPage(view, toKm(s.lat, s.lng));
  const all = picks.map((p) => ({ ...p, dot: page(p.at), half: ems(p.name) * type / 2 + 9 * u }));
  type Set = { pick: Pick; dot: { x: number; y: number }; style: React.CSSProperties; to: string; side?: string };
  const placed: Set[] = [];
  const shore = all.filter((p) => !p.inland);
  if (line.loop) {
    for (const side of [shore.filter((p) => p.left), shore.filter((p) => !p.left)]) {
      side.sort((a, b) => a.dot.y - b.dot.y);
      const ys = spread(side.map((p) => p.dot.y), side.map(() => ROW / 2 + 2), 0, h);
      side.forEach((p, i) => {
        const x = p.left ? { right: w - p.dot.x + 5 * u } : { left: p.dot.x + 5 * u };
        placed.push({ pick: p, dot: p.dot, to: "", side: wide ? "is-land" : "is-land is-narrow", style: { ...x, top: ys[i], transform: "translateY(-50%)" } });
      });
    }
  } else if (wide) {
    const sorted = shore.sort((a, b) => a.dot.x - b.dot.x);
    const xs = spread(sorted.map((p) => p.dot.x), sorted.map((p) => p.half), 8, w - 8);
    sorted.forEach((p, i) => placed.push({ pick: p, dot: p.dot, style: { left: xs[i], top: foot + row / 2, transform: "translate(-50%, -50%)" }, to: `L${p.dot.x} ${foot - 14 * u}L${xs[i]} ${foot + row / 2 - type * 0.75}` }));
  } else if (long) {
    const sorted = shore.sort((a, b) => a.dot.y - b.dot.y);
    const ys = spread(sorted.map((p) => p.dot.y), sorted.map(() => ROW / 2), 4, h - 4);
    const edge = Math.max(12, view.ox - 3.3 * view.k - 110);
    sorted.forEach((p, i) => placed.push({ pick: p, dot: p.dot, style: { left: edge, top: ys[i], transform: "translateY(-50%)" }, to: `L${edge + 2 * p.half} ${ys[i]}` }));
  } else {
    // Steps: the easternmost name stands highest, so no line runs through a word.
    const sorted = shore.sort((a, b) => b.dot.x - a.dot.x);
    sorted.forEach((p, i) => {
      const y = foot + 20 + i * 40;
      const left = p.dot.x + 2 * p.half + 8 <= w;
      placed.push({ pick: p, dot: p.dot, style: left ? { left: p.dot.x, top: y, transform: "translateY(-50%)" } : { right: w - p.dot.x, top: y, transform: "translateY(-50%)" }, to: `V${y + 9}` });
    });
  }
  for (const p of all.filter((x) => x.inland)) {
    placed.push(wide
      ? { pick: p, dot: p.dot, style: { left: p.dot.x + 46 * u, top: p.dot.y + 6 * u, transform: "translateY(-50%)" }, to: "", side: "is-land" }
      : { pick: p, dot: p.dot, style: { right: 8, top: p.dot.y, transform: "translateY(-50%)", maxWidth: 76, whiteSpace: "normal" }, to: `L${w - 82} ${p.dot.y}` });
  }

  const matrix = matrixOf(view);
  const at = page(here);
  const lamp = lit ? page(lit) : null;
  return (
    <div className="pk" ref={ref} style={{ height: h }} role="group" aria-label={label}>
      <svg width={w} height={h} aria-hidden="true">
        <defs><clipPath id="pk-land"><rect width={w} height={foot} /></clipPath></defs>
        <g clipPath="url(#pk-land)">
          <Terrain matrix={matrix} />
          <g transform={matrix}>
            {roads.map((l) => <path key={l.routeId} d={ROADS.get(l.routeId)} className="pi-road is-casing" strokeWidth={6 * u} />)}
            {roads.map((l) => <path key={l.routeId} d={ROADS.get(l.routeId)} className="pk-road" strokeWidth={3 * u} />)}
            {ride && <><path d={ride} className="pi-road is-casing" strokeWidth={9 * u} /><path d={ride} className="pi-road is-mine" strokeWidth={6 * u} /></>}
          </g>
        </g>
        <g className="pn-leads">{placed.map((p) => p.to && <path key={p.pick.id} d={`M${p.dot.x} ${p.dot.y}${p.to}`} />)}</g>
        {placed.map((p) => <circle key={p.pick.id} cx={p.dot.x} cy={p.dot.y} r={4.5 * u} className="pi-dot" strokeWidth={2 * u} />)}
        <circle cx={at.x} cy={at.y} r={7 * u} className="pk-here" strokeWidth={3 * u} />
        {lamp && <circle cx={lamp.x} cy={lamp.y} r={10 * u} className="pk-lit" strokeWidth={3 * u} />}
      </svg>
      {placed.map(({ pick, style, side }) => onPick && !pick.fixed
        ? <button key={pick.id} type="button" className={side} style={style} aria-pressed={picked === undefined ? undefined : picked === pick.id} onClick={() => onPick(pick.id)}>{pick.name}</button>
        : <span key={pick.id} className={`${side ?? ""}${picked === pick.id ? " is-picked" : ""}`} style={style}>{pick.name}</span>)}
    </div>
  );
}
