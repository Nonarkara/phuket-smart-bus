/**
 * The island with the airport bus road. Before a place is chosen its beaches
 * are buttons in the sea. After that it shows the trip: where the bus leaves,
 * where to get off and how far the door is from there.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { BusToy } from "./Buses";
import { AREA_NAMES, type ArriveText } from "./arriveText";
import { IslandMap, roadPath } from "./IslandMap";
import { clock, kmText } from "./NextBoard";
import type { RiderBoard } from "./riderBoard";
import { placeName, RIDER_TEXT, waitText, type RiderLang } from "./riderText";
import { arrives, AIRPORT_LINE, areaOf, INLAND_STOPS, stopOf, TOWN_STOPS, type Answer, type Destination } from "./trip";
import { ems, toKm, toPage, type View } from "./view";

const WEST = ["naiyang", "bangtao", "surin", "kamala", "patong", "karon", "kata", "rawai"];
const EAST = ["oldtown", "chalong"];
const ROW = 44; // a finger

/** Keep labels in order and apart, and inside the drawing. `tall` is the room each one needs below its own line. */
function apart(ys: number[], tall: number[], top: number, bottom: number): number[] {
  const out: number[] = [];
  ys.forEach((y, i) => out.push(Math.max(y, top, i ? out[i - 1]! + tall[i - 1]! : 0)));
  for (let i = out.length - 1, limit = bottom; i >= 0; i--) limit = out[i] = Math.min(out[i]!, limit - tall[i]!);
  return out;
}

export function ArriveMap({ onMove, t, lang, board, to, result, hits, onPlace }: { /** Where the ride above puts its bus, 0 at the airport and 1 at the stop. */ onMove: RefObject<((p: number) => void) | null>; t: ArriveText; lang: RiderLang; board: RiderBoard; to: Destination | null; result: Answer | null; /** What the letters typed so far could mean. */ hits: Destination[]; onPlace: (area: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [{ w, h }, setSize] = useState({ w: 390, h: 480 });
  useLayoutEffect(() => {
    const node = el.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const read = () => { if (node.clientWidth) setSize({ w: node.clientWidth, h: node.clientHeight }); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  const view = useMemo<View>(() => {
    const k = Math.min((h - 88) / 37.15, (w - 215) / 17);
    return { turned: false, k, ox: to ? Math.max(w * 0.54, 200) : (w - 17 * k) / 2 - 2, oy: 48 };
  }, [w, h, to]);
  const page = (p: { lat: number; lng: number }) => toPage(view, toKm(p.lat, p.lng));
  const r = RIDER_TEXT[lang];
  const { stops, cum, poly } = AIRPORT_LINE;
  const bus = result?.bus ?? null;
  const stop = bus && stopOf(bus);
  const part = useMemo(() => (bus?.kind === "smart" ? roadPath({ poly: poly.filter((_, i) => cum[i]! <= stops[bus.stop]!.alongM) }) : to ? "" : undefined), [bus?.kind, bus?.stop, to, poly, cum, stops]);

  const marks: { at: { x: number; y: number }; title: string; sub: string }[] = [];
  if (to) {
    // 8580 prints no times: the latest it should leave, and about when it gets there.
    const loose = bus?.kind === "inland";
    const reach = bus && arrives(bus);
    marks.push({ at: page(stops[0]!), title: reach ? (loose ? t.leavesBy : t.leaves)(clock(bus.departMin)) : t.airport, sub: reach ? { smart: t.leavesFrom, town: t.leavesOrange, inland: t.leavesInland }[bus.kind] : "" });
    if (stop && bus) {
      const name = placeName(stop.name, lang, stop.nameTh);
      marks.push({ at: page(stop), title: reach ? `${loose ? "≈ " : ""}${clock(bus.departMin + bus.rideMin)} ${name}` : name, sub: reach ? t.getOff : t.nearestStop });
    }
    marks.push({
      at: page(to), title: to.name ?? AREA_NAMES[to.area]![lang],
      sub: bus && bus.walkMin !== null ? t.onFoot(waitText(r, bus.walkMin), kmText(bus.walkM!)) : bus?.walkM != null ? t.farther(kmText(bus.walkM)) : t.onlyCar,
    });
  }
  // On a tablet the labels keep the left edge of the words above them.
  const left = Math.max(20, w / 2 - 300);
  const markW = w * 0.47 - left - 4;
  const markY = apart(marks.map((m) => m.at.y), marks.map((m) => Math.min(2, Math.ceil((ems(m.title) * 19) / markW)) * 23 + Math.ceil((ems(m.sub ?? "") * 14) / markW) * 18 + 14), 40, h);

  const names = (ids: string[], right: boolean) => {
    const at = ids.map((id) => ({ id, ...page(areaOf(id)!) }));
    const ys = apart(at.map((a) => a.y), at.map(() => ROW), 28, h + 16);
    return at.map((a, i) => ({ ...a, row: ys[i]!, right }));
  };
  const places = to ? [] : [...names(WEST, false), ...names(EAST, true)];
  // Untracked lines: straight from stop to stop, because nobody has published their road. Before a place is chosen, both; after that, the rider's own.
  const untracked = (["town", "inland"] as const).filter((kind) => (to ? bus?.kind === kind : true)).map((kind) => ({ kind, road: (kind === "town" ? TOWN_STOPS : INLAND_STOPS).slice(0, to ? bus!.stop + 1 : undefined).map(page) }));
  const last = to ? untracked[0]?.road.at(-1) : undefined;
  // The bus of the ride above, on the island. Gone when it stands at either end, where the stops are.
  const toy = useRef<SVGGElement>(null);
  useEffect(() => {
    onMove.current = (p) => {
      const g = toy.current;
      if (!g || !bus) return;
      g.style.display = p <= 0 || p >= 1 ? "none" : "";
      let at: { lat: number; lng: number };
      if (bus.kind === "smart") {
        const m = p * stops[bus.stop]!.alongM, i = Math.max(1, cum.findIndex((c) => c >= m)), u = (m - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1), a = poly[i - 1]!, b = poly[i]!;
        at = { lat: a[0]! + u * (b[0]! - a[0]!), lng: a[1]! + u * (b[1]! - a[1]!) };
      } else {
        const line = bus.kind === "town" ? TOWN_STOPS : INLAND_STOPS, min = p * line[bus.stop]!.min, i = Math.max(1, line.findIndex((s) => s.min >= min)), a = line[i - 1]!, b = line[i]!, u = (min - a.min) / (b.min - a.min || 1);
        at = { lat: a.lat + u * (b.lat - a.lat), lng: a.lng + u * (b.lng - a.lng) };
      }
      const { x, y } = toPage(view, toKm(at.lat, at.lng));
      g.setAttribute("transform", `translate(${x.toFixed(1)} ${(y + 6).toFixed(1)}) scale(.3) translate(-75 0)`);
    };
    return () => { onMove.current = null; };
  }, [onMove, bus, view, stops, cum, poly]);
  const edge = (right: boolean) => (right ? w - 94 : 100);

  return (
    <div className={`ar-map${to ? " is-trip" : ""}`} ref={el}>
      <IslandMap view={view} width={w} height={h} line={AIRPORT_LINE} stop={stops[0]!} dots={bus?.kind === "smart" ? [stops[bus.stop]!] : []} buses={board.buses} onLine={board.onLine} now={board.now}
        scale={0.75} label={t.mapLabel} part={part}>
        {untracked.map(({ kind, road }) => {
          const d = road.map((p, j) => `${j ? "L" : "M"}${p.x} ${p.y}`).join("");
          return <g key={kind} className={`ar-town is-${kind}`}><path className="is-under" d={d} /><path className="is-over" d={d} /></g>;
        })}
        <g className="pn-leads">
          {places.map((p) => <path key={p.id} d={`M${p.x} ${p.y}L${edge(p.right)} ${p.row}`} />)}
          {marks.map((m, i) => <path key={i} d={`M${m.at.x} ${m.at.y}L${w * 0.47} ${markY[i]! - 10}`} />)}
        </g>
        {places.map((p) => <circle key={p.id} cx={p.x} cy={p.y} r={4} className="pi-dot" strokeWidth={2} />)}
        {hits.map((d, i) => <g key={i} transform={`translate(${page(d).x} ${page(d).y})`}><path className="ar-door is-hit" d="M-7 6V-3L0-9L7-3V6Z" /></g>)}
        {to && <g transform={`translate(${page(to).x} ${page(to).y})`}><path className="ar-door" d="M-7 6V-3L0-9L7-3V6Z" /></g>}
        {last && <circle cx={last.x} cy={last.y} r={6} className="pi-dot" strokeWidth={3} />}
        {bus && <g ref={toy} style={{ display: "none" }}><BusToy kind={bus.kind} /></g>}
      </IslandMap>
      {places.map((p) => (
        <button key={p.id} type="button" className={p.right ? "is-east" : undefined} style={{ top: p.row }} onClick={() => onPlace(p.id)}>{AREA_NAMES[p.id]![lang]}</button>
      ))}
      {marks.length > 0 && (
        <ol>{marks.map((m, i) => <li key={i} style={{ top: markY[i], left, width: markW }}><strong>{m.title}</strong>{m.sub && <span>{m.sub}</span>}</li>)}</ol>
      )}
      <p className="ar-heard" style={{ left }}>{board.reporting > 0 ? r.onMap(board.reporting) : board.feed === "connecting" ? r.liveConnecting : board.feed === "down" ? r.downShort : r.liveNone}</p>
    </div>
  );
}
