/**
 * The island with the airport bus road. Before a place is chosen its beaches
 * are buttons in the sea. After that it shows the trip: where the bus leaves,
 * where to get off and how far the door is from there.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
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

export function ArriveMap({ t, lang, board, to, result, hits, onPlace }: { t: ArriveText; lang: RiderLang; board: RiderBoard; to: Destination | null; result: Answer | null; /** What the letters typed so far could mean. */ hits: Destination[]; onPlace: (area: string) => void }) {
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
  const markY = apart(marks.map((m) => m.at.y), marks.map((m) => Math.min(2, Math.ceil((ems(m.title) * 19) / markW)) * 23 + 32), 40, h);

  const names = (ids: string[], right: boolean) => {
    const at = ids.map((id) => ({ id, ...page(areaOf(id)!) }));
    const ys = apart(at.map((a) => a.y), at.map(() => ROW), 28, h + 16);
    return at.map((a, i) => ({ ...a, row: ys[i]!, right }));
  };
  const places = to ? [] : [...names(WEST, false), ...names(EAST, true)];
  const others = to ? [] : [TOWN_STOPS, INLAND_STOPS].map((line) => line.map(page));
  const townRoad = bus && bus.kind !== "smart" ? (bus.kind === "town" ? TOWN_STOPS : INLAND_STOPS).slice(0, bus.stop + 1).map(page) : [];
  const edge = (right: boolean) => (right ? w - 94 : 100);

  return (
    <div className={`ar-map${to ? " is-trip" : ""}`} ref={el}>
      <IslandMap view={view} width={w} height={h} line={AIRPORT_LINE} stop={stops[0]!} dots={bus?.kind === "smart" ? [stops[bus.stop]!] : []} buses={board.buses} onLine={board.onLine} now={board.now}
        scale={0.75} label={t.mapLabel} part={part}>
        {[...others, townRoad].map((road, i) => road.length > 0 && <path key={i} className="ar-town" d={road.map((p, j) => `${j ? "L" : "M"}${p.x} ${p.y}`).join("")} />)}
        <g className="pn-leads">
          {places.map((p) => <path key={p.id} d={`M${p.x} ${p.y}L${edge(p.right)} ${p.row}`} />)}
          {marks.map((m, i) => <path key={i} d={`M${m.at.x} ${m.at.y}L${w * 0.47} ${markY[i]! - 10}`} />)}
        </g>
        {places.map((p) => <circle key={p.id} cx={p.x} cy={p.y} r={4} className="pi-dot" strokeWidth={2} />)}
        {hits.map((d, i) => <g key={i} transform={`translate(${page(d).x} ${page(d).y})`}><path className="ar-door is-hit" d="M-7 6V-3L0-9L7-3V6Z" /></g>)}
        {to && <g transform={`translate(${page(to).x} ${page(to).y})`}><path className="ar-door" d="M-7 6V-3L0-9L7-3V6Z" /></g>}
        {townRoad.length > 0 && <circle cx={townRoad.at(-1)!.x} cy={townRoad.at(-1)!.y} r={6} className="pi-dot" strokeWidth={3} />}
      </IslandMap>
      {places.map((p) => (
        <button key={p.id} type="button" className={p.right ? "is-east" : undefined} style={{ top: p.row }} onClick={() => onPlace(p.id)}>{AREA_NAMES[p.id]![lang]}</button>
      ))}
      {marks.length > 0 && (
        <ol>{marks.map((m, i) => <li key={i} style={{ top: markY[i], left, width: markW }}><strong>{m.title}</strong>{m.sub && <span>{m.sub}</span>}</li>)}</ol>
      )}
      {!to && <p className="ar-key">{t.mapKey}</p>}
      <p className="ar-heard" style={{ left }}>{board.reporting > 0 ? r.onMap(board.reporting) : board.feed === "connecting" ? r.liveConnecting : board.feed === "down" ? r.downShort : r.liveNone}</p>
    </div>
  );
}
