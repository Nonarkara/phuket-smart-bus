/**
 * Two drawings of the walk to the bus, for the console and the research site.
 * WalkLand is the island with every building on it, lit where a stop is near.
 * WalkRound is the ground round one stop, coloured by the minute it is reached.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { DRAWN_M, DRAWN_MIN, readSquares, WALK, type Ground, type Square, type WalkStop } from "../../engine/walk";
import { appPath } from "../../lib/paths";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { matrixOf, toKm, toPage, type View } from "../passenger/view";
import { LAND } from "./NowDrawing";
import "./walk.css";

type Got<T> = T | "failed" | null;
const kept = new Map<string, Promise<unknown>>();
/** One read of a file for as long as the page is open; a failed read may be tried again. */
function useFile<T>(name: string, read: (r: Response) => Promise<T>): Got<T> {
  const [got, set] = useState<{ name: string; value: Got<T> }>({ name, value: null });
  useEffect(() => {
    let alive = true;
    if (!kept.has(name)) kept.set(name, fetch(appPath(`/data/walk/${name}`)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return read(r); }));
    kept.get(name)!.then((v) => alive && set({ name, value: v as T }), () => { kept.delete(name); if (alive) set({ name, value: "failed" }); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  return got.name === name ? got.value : null;
}
const asSquares = (r: Response) => r.arrayBuffer().then(readSquares);
const asGround = (r: Response) => r.json() as Promise<Ground>;

const LIT = "#ffdf2b";
const DARK = "#dcebf0";

export function WalkLand({ view, w, h, minutes, picked, onPick, land = LAND, children }: {
  view: View; w: number; h: number; minutes: number; picked: string; onPick: (id: string) => void; land?: readonly string[]; children?: React.ReactNode;
}) {
  const squares = useFile<Square[]>("island.bin", asSquares);
  const canvas = useRef<HTMLCanvasElement>(null);
  const matrix = matrixOf(view);
  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext("2d");
    if (!el || !ctx || !Array.isArray(squares)) return;
    // The page is enlarged on a wall, so the canvas gets the pixels that are really there.
    const sharp = Math.min(4, window.devicePixelRatio * Math.max(1, el.getBoundingClientRect().width / w));
    el.width = Math.round(w * sharp);
    el.height = Math.round(h * sharp);
    ctx.scale(sharp, sharp);
    const cell = (WALK.cellM / 1000) * view.k * 0.92;
    const side = Math.max(1.25, cell);
    // On a phone the squares are drawn larger than their ground and pile up, so the far ones get fainter to stay grey.
    const thin = Math.min(1, cell / side) ** 1.5;
    for (const near of [false, true]) {
      ctx.fillStyle = near ? LIT : DARK;
      for (const s of squares) {
        if (s.min <= minutes !== near) continue;
        const p = toPage(view, { x: s.x + WALK.cellM / 2000, y: s.y + WALK.cellM / 2000 });
        ctx.globalAlpha = near ? Math.min(1, 0.62 + s.n / 16) : Math.min(0.85, 0.2 + s.n / 16) * thin;
        ctx.fillRect(p.x - side / 2, p.y - side / 2, side, side);
      }
    }
  }, [squares, view, w, h, minutes]);
  const dots = useMemo(() => WALK.stops.map((s) => ({ s, ...toPage(view, toKm(s.lat, s.lng)) })), [view]);
  const on = dots.find((d) => d.s.id === picked);
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), k = w / box.width;
    const x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
    const near = dots.map((d) => ({ d, far: Math.hypot(d.x - x, d.y - y) })).sort((a, b) => a.far - b.far)[0]!;
    if (near.far < 26) onPick(near.d.s.id);
  };
  const right = on && on.x > w * 0.72;
  return (
    <div className="wk-land" style={{ width: w, height: h }}>
      <svg width={w} height={h} aria-hidden="true"><Terrain matrix={matrix} land={land} /></svg>
      <canvas ref={canvas} aria-hidden="true" />
      {/* The list of stops below does the same from the keyboard. */}
      <svg width={w} height={h} role="img" onClick={pick}
        aria-label={`Phuket with every building on it. ${WALK.within[minutes]!.toLocaleString("en")} of ${WALK.buildings.toLocaleString("en")} are within ${minutes} minutes’ walk of a Smart Bus stop.`}>
        <g transform={matrix}>{[...ROADS].map(([id, d]) => <path key={id} d={d} className="wk-road" />)}</g>
        {dots.map((d) => <circle key={d.s.id} className="wk-dot" cx={d.x} cy={d.y} r={w < 500 ? 2 : 3} />)}
        {children}
        {on && <g className="wk-on">
          <circle cx={on.x} cy={on.y} r="7" />
          <text x={on.x + (right ? -13 : 13)} y={on.y - 11} textAnchor={right ? "end" : "start"}>{on.s.name}</text>
        </g>}
      </svg>
      {squares === "failed" && <p className="wk-lost" role="status">The buildings did not arrive. Load the page again to try once more.</p>}
    </div>
  );
}

/** Bright at the stop, darker as the walk gets longer. */
const inkOf = (minute: number) => `color-mix(in oklab, #b77a10 ${Math.round((minute / DRAWN_MIN) * 100)}%, #fff3a8)`;

export function WalkRound({ stop, size, land = LAND }: { stop: WalkStop; size: number; land?: readonly string[] }) {
  const got = useFile<Ground>(`${stop.id}.json`, asGround);
  const r = size / 2, k = (r - 2) / DRAWN_M;
  const at = toKm(stop.lat, stop.lng);
  const view: View = { turned: false, k: k * 1000, ox: r + at.y * k * 1000, oy: r - at.x * k * 1000 };
  const id = `wk-${stop.id}`;
  const others = WALK.stops.filter((s) => s.id !== stop.id).map((s) => toPage(view, toKm(s.lat, s.lng))).filter((p) => Math.hypot(p.x - r, p.y - r) < DRAWN_M * k - 8);
  return (
    <svg className="wk-round" viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img"
      aria-label={`The ground round ${stop.name}. Ten minutes on foot reach ${stop.reach}% of the circle and ${stop.within.toLocaleString("en")} buildings.`}>
      <clipPath id={id}><circle cx={r} cy={r} r={DRAWN_M * k} /></clipPath>
      <g clipPath={`url(#${id})`}>
        <rect width={size} height={size} fill={land[0]} />
        <Terrain matrix={matrixOf(view)} land={land} />
        {got && got !== "failed" && (
          <g transform={`translate(${r} ${r}) scale(${k})`}>
            <path d={got.water} className="wk-water" />
            <path d={got.streets[DRAWN_MIN]} className="wk-street is-far" />
            <path d={got.ground[DRAWN_MIN]} className="wk-house is-far" />
            {got.ground.slice(0, DRAWN_MIN).map((d, i) => <path key={i} d={d} className="wk-house" fill={inkOf(i)} />)}
            {got.streets.slice(0, DRAWN_MIN).map((d, i) => <path key={i} d={d} className="wk-street" stroke={inkOf(i)} />)}
          </g>
        )}
      </g>
      <circle className="wk-ring is-half" cx={r} cy={r} r={(DRAWN_M / 2) * k} />
      <circle className="wk-ring" cx={r} cy={r} r={DRAWN_M * k} />
      {others.map((p, i) => <circle key={i} className="wk-dot" cx={p.x} cy={p.y} r="4" />)}
      <g className="wk-on"><circle cx={r} cy={r} r="8" /></g>
      {got === "failed" && <text x={r} y={r + 40} textAnchor="middle">This drawing did not arrive</text>}
    </svg>
  );
}
