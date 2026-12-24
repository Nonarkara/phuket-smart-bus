/**
 * The first screen: the island with the buses on it, and under it one yellow
 * line that says when the next bus leaves this stop and when it reaches the
 * places down the road, each time under its own beach. The sea holds the words.
 *
 * A wide screen turns the island so that north is on the left and the road runs
 * along the page. A tall screen keeps north up: the time comes first and the
 * places are listed in the sea beside the road.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Line } from "../v2/fleetRows";
import type { Dir, Stop } from "./arrivals";
import { BusShape, IslandMap } from "./IslandMap";
import { downTheRoad, LOOP_NAMES, placesOn, publishedName, type Place } from "./places";
import type { Published, RiderBoard, Way } from "./riderBoard";
import { placeName, waitText, type RiderLang, type RiderText } from "./riderText";
import { ems, figureEms, fitLine, placeNext, readsRight, toKm, toPage, type View } from "./view";

export type Copy = { t: RiderText; lang: RiderLang };

export const fareOf = (line: Pick<Line, "routeId">) => ({ "rawai-airport": 100, "dragon-line": 0 }[line.routeId as string] ?? 50);

export function clock(minute: number): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
export const kmText = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/** Where a bus going this way ends up, in the reader's language. */
export function endOf(line: Line, dir: Dir, { t, lang }: Copy): string {
  if (line.loop) return t.loop;
  const stop = dir === "fwd" ? line.stops[line.stops.length - 1]! : line.stops[0]!;
  // Old Town's last stop is a school street nobody asks for by name.
  return line.routeId === "rawai-airport" ? placeName(stop.name, lang, stop.nameTh) : placeName(dir === "fwd" ? line.to : line.from, lang);
}

type Headline = {
  /** A figure when there is one, words when there is not. */
  figure: string | null; unit: string; words: string;
  /** How long that is, and who says so. */
  aside: string; basis: string;
  /** The minute of the day the bus is here, when anybody can say. */
  atMin: number | null;
};

export function headline(way: Way, board: RiderBoard, { t, lang }: Copy): Headline {
  const { next } = way;
  const none = { figure: null, unit: "", words: "", aside: "", basis: "", atMin: null };
  if (next.kind === "none") return { ...none, words: t.noTime, basis: board.feed === "connecting" ? t.liveConnecting : board.lineFeedDown || board.feed === "down" ? t.trackerDown : t.noTimeWhy };
  if (next.kind === "distance") return { ...none, words: t.away(kmText(next.awayM)), basis: t.byGps };
  const day = next.kind === "timetable" && next.atMin >= 1440 && next.min >= 90 ? t.tomorrow : "";
  if (next.kind === "timetable") return { ...none, figure: clock(next.atMin), aside: day || t.inTime(waitText(t, next.min)), basis: way.from ? `${t.atPlace(placeName(way.from.name, lang, way.from.nameTh))}, ${t.byTimetable}` : t.byTimetable, atMin: next.atMin };
  const atMin = board.nowMin + Math.round(next.min);
  if (next.min === 0) return { ...none, words: t.hereNow, basis: t.byGps, atMin };
  // Past an hour a clock time is easier to plan around than a count of minutes.
  if (next.min >= 60) return { ...none, figure: clock(atMin), aside: t.inTime(waitText(t, next.min)), basis: t.byGps, atMin };
  const n = Math.max(1, Math.round(next.min));
  return { ...none, figure: String(n), unit: t.min(n).replace(String(n), "").trim(), aside: t.about(clock(atMin)), basis: t.byGps, atMin };
}

/** A bus the timetable has before the one the GPS can time. The rider must not walk away from it. */
const soonerOf = (way: Way) => (way.next.kind === "live" && way.timetable[0] && way.timetable[0].waitMin < way.next.min ? way.timetable[0] : null);

/** When the next bus reaches the places ahead. A bus timed by its GPS keeps the ride times of the published run it is nearest to. */
function roadOf(line: Line, stop: Stop, way: Way, atMin: number | null) {
  const run = way.timetable[0];
  if (way.next.kind === "timetable" && atMin !== null) return downTheRoad(line, way.from ?? stop, way.dir, atMin);
  const ride = downTheRoad(line, stop, way.dir, run?.arrivalMin ?? 0);
  const known = atMin !== null && run && !way.from;
  return ride.map((r) => ({ ...r, atMin: known && r.atMin !== null ? atMin + r.atMin - run.arrivalMin : null }));
}

/** The timetable's times after the one the headline already shows. */
const later = (way: Way): Published[] => way.timetable.slice(way.next.kind === "timetable" ? 1 : 0).slice(0, 2);

function useSize() {
  const el = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: typeof window === "undefined" ? 1280 : window.innerWidth, h: typeof window === "undefined" ? 720 : window.innerHeight });
  useLayoutEffect(() => {
    const node = el.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const read = () => { if (node.clientWidth) setSize({ w: node.clientWidth, h: node.clientHeight }); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  return { el, ...size };
}

type Actions = { /** How far the nearest stop is, when the device just found it. */ note: string; onStop: () => void; onPay: () => void; onStreet: () => void };
type Shared = { board: RiderBoard; copy: Copy; w: number; h: number; mapLabel: string } & Actions;

export function NextBoard({ board, copy, wide, header, ...actions }: { board: RiderBoard; copy: Copy; wide: boolean; header: React.ReactNode } & Actions) {
  const { el, w, h } = useSize();
  const { t, lang } = copy;
  const mapLabel = board.reporting > 0 ? t.heard(board.reporting) : board.feed === "connecting" ? t.liveConnecting : t.liveNone;
  const shared = { board, copy, w, h, mapLabel, ...actions };
  // Choosing a way replaces the two buttons with its answer, so the keyboard is taken to the answer.
  const at = `${board.stopRef.routeId} ${board.stopRef.index}`;
  const before = useRef({ at, dir: board.dir });
  useEffect(() => {
    if (before.current.at === at && before.current.dir === null && board.dir) el.current?.querySelector<HTMLElement>("#pa-stop")?.focus({ preventScroll: true });
    before.current = { at, dir: board.dir };
  }, [at, board.dir, el]);
  return (
    <section ref={el} className={`pn ${wide ? "is-wide" : "is-tall"}`} aria-label={placeName(board.stop.name, lang, board.stop.nameTh)} data-next={board.way?.next.kind ?? "choose"}>
      {wide ? <WideBoard {...shared} header={header} /> : <TallBoard {...shared} header={header} />}
    </section>
  );
}

const px = (n: number) => `${Math.round(n * 10) / 10}px`;

const PATONG = 16;
/** The kerb to stand at, where the stop's own name is not enough. */
function kerb(board: RiderBoard, dir: Dir | null, t: RiderText): string {
  if (board.line.routeId !== "rawai-airport") return "";
  if (board.stopRef.index === 0) return t.airportDoor;
  if (!dir || board.stopRef.index !== PATONG) return "";
  return dir === "rev" ? t.beachRoad : "PEA";
}

/** Patong has a kerb each way, so there the place is named first and the kerb after it. */
function nameOf(board: RiderBoard, dir: Dir | null, { t, lang }: Copy) {
  const place = kerb(board, dir, t);
  const name = place && board.stopRef.index > 0 ? placeName("Patong", lang) : placeName(board.stop.name, lang, board.stop.nameTh);
  return { name, place };
}

/** After midnight is still tonight for a rider who is waiting now. */
const isTomorrow = (r: Published) => r.arrivalMin >= 1440 && r.waitMin >= 180;
/** Published times, with "tomorrow" said once. */
function laterText(rows: Published[], t: RiderText): string {
  return rows.map((r) => `${r === rows.find(isTomorrow) ? `${t.tomorrow} ` : ""}${clock(r.arrivalMin)}`).join(t.and);
}

function Sources({ board, copy: { t, lang }, way, when, road, note }: { board: RiderBoard; copy: Copy; way: Way | null; when: string; road: boolean; note: string }) {
  if (note) return <p className="pn-source" role="status">{note}</p>;
  if (way?.next.kind === "live" && when) return <p className="pn-source">{t.srcLive(when)}{road && ` ${t.srcRide}`}</p>;
  if (way?.next.kind === "timetable" && way.from) return <p className="pn-source">{t.srcNear(placeName(way.from.name, lang, way.from.nameTh))}</p>;
  // With both ways on show, each time already says where it comes from.
  const times = board.feed === "down" || way?.next.kind !== "timetable" ? "" : t.srcTable;
  const heard = board.feed === "connecting" ? t.liveConnecting
    : board.feed === "down" ? t.liveDown
    : board.reporting > 0 ? t.heard(board.reporting) : `${t.liveNone}.`;
  return <p className="pn-source">{times && `${times} `}<span role="status">{heard}</span></p>;
}

function Key({ t, u }: { t: RiderText; u: number }) {
  return (
    <ul className="pn-key">
      <li><svg width={px(28 * u)} height={px(16 * u)} viewBox="-14 -8 28 16" aria-hidden="true"><BusShape moving /></svg>{t.keyMoving}</li>
      <li><svg width={px(16 * u)} height={px(16 * u)} viewBox="-8 -8 16 16" aria-hidden="true"><BusShape moving={false} /></svg>{t.keyStanding}</li>
    </ul>
  );
}

function Fare({ board, t }: { board: RiderBoard; t: RiderText }) {
  const airportLine = board.line.routeId === "rawai-airport";
  const fromAirport = airportLine && board.stopRef.index === 0;
  // ฿750 is the airport road's average, so it is said only for a trip that starts or ends there.
  const airportTrip = fromAirport || (airportLine && board.dir === "rev");
  return (
    <p className="pn-fare" id="pa-fare">
      <strong>{fromAirport ? t.toBeach : t.fareLine(fareOf(board.line))}</strong>{" "}
      {airportTrip && <span>{t.taxiAbout}</span>}
    </p>
  );
}

/** Two ways out of this stop: each half of the line is a button that says where it goes and when. */
function Ways({ board, copy, order, split }: { board: RiderBoard; copy: Copy; order: Way[]; split?: number }) {
  const { t } = copy;
  return (
    <div className="pn-ways" role="group" aria-label={t.whichWay} style={split ? { gridTemplateColumns: `${px(split)} minmax(0, 1fr)` } : undefined}>
      {order.map((w) => {
        const h = headline(w, board, copy);
        const from = kerb(board, w.dir, t);
        return (
          <button key={w.dir} type="button" className={`is-${w.dir}`} onClick={() => board.setDir(w.dir)}>
            <span>{t.toward(endOf(board.line, w.dir, copy))}</span>
            <strong>{h.figure ? `${h.figure}${h.unit && ` ${h.unit}`}` : h.words}</strong>
            <small>{[from, h.aside, h.figure || h.atMin !== null || w.next.kind === "distance" ? h.basis : ""].filter(Boolean).join(", ")}</small>
          </button>
        );
      })}
    </div>
  );
}

function OtherWay({ board, copy }: { board: RiderBoard; copy: Copy }) {
  const other = board.dirs.find((d) => d !== board.dir);
  if (!board.dir || !other) return null;
  return <button type="button" className="pn-link" onClick={() => board.setDir(other)}>{copy.t.otherWay(endOf(board.line, other, copy))}</button>;
}

// ── wide ───────────────────────────────────────────────────────────────────
/** A strip of sea along the top for the name, the key and the languages. The land starts under it. */
const MASTHEAD = 54;
/** The page is five equal strips: three of island, the next bus, and what follows it. */
export function wideView(line: Line, w: number, h: number, u: number): View {
  if (line.routeId === "rawai-airport") {
    // As wide as the page allows, unless the capes, 2.6 km out, would then run under the stop's name.
    const k = Math.min((w - 250 * u) / 37.15, (h * 0.6 - (MASTHEAD + 118) * u) / 9.4);
    // The road's easternmost bend is 6.5 km above the airport's own line: keep it under the masthead.
    return { turned: true, k, ox: 112 * u, oy: Math.max(h * 0.37, 6.5 * k + (MASTHEAD + 20) * u) };
  }
  return fitLine(line, { left: 150 * u, right: w - 130 * u, top: 88 * u, bottom: h * 0.6 - 160 * u });
}

function WideBoard({ board, copy, w, h, header, mapLabel, note, onStop, onPay, onStreet }: Shared & { header: React.ReactNode }) {
  const { t, lang } = copy;
  const { line, stop, dir, way } = board;
  const u = Math.max(0.8, Math.min(w / 1440, h / 789, 2.4));
  const view = useMemo(() => wideView(line, w, h, u), [line, w, h, u]);
  const band = h * 0.6;
  const bandH = h * 0.2;
  const margin = 32 * u;
  const start = 100 * u;
  const stopX = line.loop ? start : toPage(view, toKm(stop.lat, stop.lng)).x;
  const stopY = toPage(view, toKm(stop.lat, stop.lng)).y;

  const head = way ? headline(way, board, copy) : null;
  const right = line.loop || !dir || readsRight(line, view.turned, dir);
  const road = way && head?.atMin != null ? roadOf(line, stop, way, head.atMin) : [];
  const rows = way ? later(way) : [];
  const roads = rows.map((r) => downTheRoad(line, way?.from ?? stop, dir!, r.arrivalMin));
  const columns = road.flatMap(({ place, atMin }, i) => {
    if (atMin === null) return [];
    const at = line.stops[place.index]!;
    const name = place.name[lang];
    const p = toPage(view, toKm(at.lat, at.lng));
    return [{ place, name, atMin, y: p.y, x: p.x, half: Math.max(ems(name) * 11, ems("00:00") * 16) * u, then: roads.map((r) => r[i]?.atMin ?? null) }];
  });

  const shown = head?.figure ?? head?.words ?? "";
  const units = head?.figure ? figureEms(shown, head.unit) : ems(shown);
  const spot = placeNext({
    width: w, margin: right ? Math.min(start, stopX) : margin, gap: 22 * u, stopX, right, columns, units,
    max: head?.figure ? bandH : bandH * 0.42, min: head?.figure ? 84 * u : 30 * u,
  });
  // The stop's own name takes the same free side as its figure.
  const { name, place } = nameOf(board, dir, copy);
  const end = dir ? endOf(line, dir, copy) : "";
  const nameW = Math.max(ems(`${name}, ${place}`) * 28, ems(`${head?.aside ?? ""}, ${head?.basis ?? ""}`) * 20) * u;
  const order = [...board.ways].sort((a, b) => Number(readsRight(line, view.turned, a.dir)) - Number(readsRight(line, view.turned, b.dir)));
  const split = Math.max(w * 0.34, Math.min(stopX, w * 0.66));
  const label = dir
    ? { left: Math.max(spot.lo, Math.min(spot.left, spot.hi - nameW)), width: Math.min(nameW + 12 * u, spot.hi - spot.lo) }
    : { left: Math.max(margin, Math.min(split - (ems(name) * 28 * u) / 2, w - margin - ems(name) * 28 * u)), width: ems(name) * 30 * u + 12 * u };
  // A name too long for its side takes a second line, and the land stops higher to leave it on the sea.
  const wraps = nameW > spot.hi - spot.lo + 12 * u;
  const clip: [number, number] = [MASTHEAD * u, view.turned ? h : band - (wraps ? 144 : 112) * u];
  const lead = band - (wraps ? 130 : 98) * u;
  // A stop near the end of the road has its two ways nearer the middle, and its line walks over to them.
  const leadPath = dir ? `V${lead}` : `V${band - 66 * u}H${split}V${band - 44 * u}`;
  const sooner = way && soonerOf(way);
  // Beside the figure, on whichever side of it the yellow line is emptier.
  const edge = spot.left + spot.size * units;
  const roomRight = w - margin - edge >= spot.left - start;

  return (
    <div className="pn-wide" style={{ "--u": u, "--band": px(band), "--band-h": px(bandH), "--start": px(start), "--margin": px(margin) } as CSSProperties}>
      <IslandMap view={view} width={w} height={h} line={line} stop={stop} buses={board.buses} onLine={board.onLine} now={board.now} scale={u} label={mapLabel}
        clip={clip} dots={placesOn(line).filter((p) => p.index !== board.stopRef.index).map((p) => line.stops[p.index]!)}>
        <g className="pn-leads">
          {!line.loop && <path d={`M${stopX} ${stopY}${leadPath}`} />}
          {spot.kept.map((c) => <path key={c.place.index} d={`M${c.x} ${c.y}V${band - 44 * u}`} />)}
        </g>
        {line.loop && <LoopNames line={line} view={view} lang={lang} skip={board.stopRef.index} u={u} />}
      </IslandMap>
      {header}
      <div className="pn-tools">
        {board.reporting > 0 && <><b>{t.onMap(board.reporting)}</b><Key t={t} u={u} /></>}
        <button type="button" className="pn-link" onClick={onStreet}>{t.streetMap}</button>
      </div>

      {view.turned && <svg className="pn-north" viewBox="0 0 54 16" role="img" aria-label="N"><path d="M52 8H20M20 8l9-5M20 8l9 5" /><text x="0" y="14">N</text></svg>}
      <div className="pn-band" />
      <div className="pn-stop" style={{ left: px(label.left), width: px(label.width) }}>
        <h2 id="pa-stop" tabIndex={-1}>{name}{place && <span>, {place}</span>}</h2>
        {dir && <p>{line.loop ? end : t.going(end)}</p>}
        {dir && head && (head.figure || head.atMin !== null) && <p>{head.aside && <strong>{head.aside}</strong>}{head.aside && ", "}{head.basis}</p>}
      </div>
      {way && head ? (
        <>
          <div className={`pn-now${head.figure ? "" : " is-words"}`} style={{ left: px(spot.left), "--t-display": px(spot.size) } as CSSProperties}>
            <strong>{shown}{head.unit && <span>{head.unit}</span>}</strong>
          </div>
          {sooner && (
            <p className="pn-sooner" style={roomRight ? { left: px(edge + 28 * u), maxWidth: px(w - margin - edge - 28 * u) } : { right: px(w - spot.left + 28 * u), maxWidth: px(spot.left - start - 28 * u), textAlign: "right" }}>
              {t.alsoDue(clock(sooner.arrivalMin))}
            </p>
          )}
          {!head.figure && head.atMin === null && <p className="pn-why" style={{ left: px(spot.left) }}>{head.basis}</p>}
          {line.loop
            ? <p className="pn-loop" style={{ left: px(spot.left + spot.size * units + 56 * u) }}>{(sooner ? rows.slice(1) : rows).length > 0 && (way.next.kind === "timetable" || sooner ? t.then : t.thenTimetable)(laterText(sooner ? rows.slice(1) : rows, t))}</p>
            : (
              <ol className="pn-road" aria-label={t.going(endOf(line, dir!, copy))}>
                {spot.kept.map((c) => (
                  <li key={c.place.index} style={{ left: px(c.x) }}>
                    <span>{c.name}</span>
                    <b>{clock(c.atMin)}</b>
                    {c.then.map((m, i) => <small key={i}>{m === null ? "" : clock(m)}</small>)}
                  </li>
                ))}
              </ol>
            )}
          {!line.loop && (
            <p className="pn-later" style={{ left: px(spot.left) }}>
              {rows.map((r, i) => (
                <small key={r.arrivalMin}>
                  {clock(r.arrivalMin)}
                  {i === 0 && (way.from ? ` ${t.atPlace(placeName(way.from.name, lang, way.from.nameTh))}` : way.next.kind !== "timetable" && ` ${t.timetableWord}`)}
                  {r === rows.find(isTomorrow) && ` ${t.tomorrow}`}
                </small>
              ))}
            </p>
          )}
        </>
      ) : (
        <>
          <Ways board={board} copy={copy} order={order} split={split} />
          {order.map((o, i) => later(o).length > 0 && (
            <p key={o.dir} className="pn-after" style={i === 0 ? { right: px(w - split + 24 * u) } : { left: px(split + 25 * u) }}>
              {(o.next.kind === "timetable" ? t.then : t.thenTimetable)(laterText(later(o), t))}
            </p>
          ))}
        </>
      )}

      <div className="pn-foot">
        <div>
          <Fare board={board} t={t} />
          <Sources board={board} copy={copy} way={way} note={note} road={spot.kept.length > 0} when={head?.figure ? `${head.figure}${head.unit && ` ${head.unit}`}` : head?.words ?? ""} />
        </div>
        <OtherWay board={board} copy={copy} />
        <button type="button" className="pn-link" onClick={onStop}>{t.anotherStop}</button>
        <button type="button" className="pa-button pa-button--main" onClick={onPay}>{t.howToPay}</button>
      </div>
    </div>
  );
}

function LoopNames({ line, view, lang, skip, u }: { line: Line; view: View; lang: RiderLang; skip: number; u: number }) {
  return (
    <g className="pn-names">
      {LOOP_NAMES.filter((n) => n.index !== skip).map((n) => {
        const s = line.stops[n.index]!;
        const p = toPage(view, toKm(s.lat, s.lng));
        return (
          <g key={n.index}>
            <circle cx={p.x} cy={p.y} r={5 * u} className="pi-dot" strokeWidth={2 * u} />
            <text x={p.x + (n.left ? -14 : 14) * u} y={p.y + 5 * u} textAnchor={n.left ? "end" : "start"}>{n.name[lang]}</text>
          </g>
        );
      })}
    </g>
  );
}

// ── tall ───────────────────────────────────────────────────────────────────
function TallBoard({ board, copy, w, header, mapLabel, note, onStop, onPay, onStreet }: Shared & { header: React.ReactNode }) {
  const { t, lang } = copy;
  const { line, stop, dir, way } = board;
  const mapEl = useRef<HTMLDivElement>(null);
  const [mapH, setMapH] = useState(546);
  useLayoutEffect(() => {
    const node = mapEl.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setMapH(node.clientHeight));
    ro.observe(node);
    setMapH(node.clientHeight || 546);
    return () => ro.disconnect();
  }, []);
  const airportLine = line.routeId === "rawai-airport";
  const u = Math.max(1, Math.min(w / 390, mapH / 546, 1.7));
  const head = way ? headline(way, board, copy) : null;
  const road = way ? roadOf(line, stop, way, head?.atMin ?? null) : [];
  const rows = way ? later(way) : [];
  const { name, place } = nameOf(board, dir, copy);
  const end = dir ? endOf(line, dir, copy) : "";

  // Names stand level with their beach, moved apart only as far as a line of type needs.
  const listed = dir ? road : placesOn(line).filter((p) => p.index !== board.stopRef.index).map((p) => ({ place: p, atMin: null }));
  const under = airportLine || line.loop ? 0 : listed.length * 27 * u + 30;
  const view = useMemo<View>(() => airportLine
    ? { turned: false, k: (mapH - 82) / 37.15, ox: Math.max(232 * u, w * 0.56), oy: 40 }
    : fitLine(line, line.loop ? { left: 134, right: w - 134, top: 84, bottom: mapH - 50 } : { left: 34, right: w - 34, top: 76, bottom: mapH - under - 24 }), [airportLine, line, w, mapH, u, under]);
  const items: { key: number; place: Place; at: number; atMin: number | null; dot: { x: number; y: number } }[] = [];
  for (const { place: p, atMin } of [...listed].sort((a, b) => a.place.index - b.place.index)) {
    const s = line.stops[p.index]!;
    const dot = toPage(view, toKm(s.lat, s.lng));
    items.push({ key: p.index, place: p, at: dot.y, atMin: head?.atMin == null ? null : atMin, dot });
  }
  const timed = items.some((i) => i.atMin !== null);
  const sooner = way && soonerOf(way);
  const lineH = 28 * u;
  if (airportLine) for (let i = 1; i < items.length; i++) items[i]!.at = Math.max(items[i]!.at, items[i - 1]!.at + lineH);
  const figure = head?.figure ?? head?.words ?? "";
  const aside = head ? Math.max(ems(head.aside) * 19, ems(head.basis) * 15) : 0;
  // A named stop beside the time makes a long line, which may turn once.
  const beside = way?.next.kind === "timetable" && way.from ? Math.min(aside, w * 0.4) : aside;
  // The figure takes what the wait beside it leaves.
  const size = head?.figure ? Math.min(102 * u, (w - 40 - beside - 14) / figureEms(figure, head.unit)) : 34;

  return (
    <div className="pn-tall" style={{ "--u": u } as CSSProperties}>
      <div className="pn-top">
        {header}
        <div className="pn-stop">
          <h2 id="pa-stop" tabIndex={-1}>{name}{place && <span>, {place}</span>}</h2>
          <button type="button" className="pn-link" aria-label={`${t.change}. ${t.anotherStop}`} onClick={onStop}>{t.change}</button>
        </div>
        {note && <p role="status">{note}</p>}
        {way && head ? (
          <>
            <div className={`pn-now${head.figure ? "" : " is-words"}`} style={{ "--t-display": px(size) } as CSSProperties}>
              <strong>{figure}{head.unit && <span>{head.unit}</span>}</strong>
              <p>{head.aside && <strong>{head.aside}</strong>}<span>{head.basis}</span></p>
            </div>
            <p className="pn-later">
              {sooner ? <>{t.toward(end)}{lang === "zh" ? "。" : lang === "th" ? " " : ". "}<strong>{t.alsoDue(clock(sooner.arrivalMin))}</strong></> : rows.length > 0 ? `${(way.next.kind === "timetable" ? t.then : t.thenTimetable)(laterText(rows, t))}, ${line.loop ? end : t.going(end)}` : line.loop ? end : t.toward(end)}
            </p>
            <OtherWay board={board} copy={copy} />
          </>
        ) : <Ways board={board} copy={copy} order={board.ways} />}
      </div>

      <div className="pn-map" ref={mapEl}>
        <IslandMap view={view} width={w} height={mapH} line={line} stop={stop} buses={board.buses} onLine={board.onLine} now={board.now} scale={0.72 * u} label={mapLabel}
          clip={airportLine ? undefined : [52, mapH - under]} dots={items.map((i) => line.stops[i.key]!)}>
          {airportLine && <g className="pn-leads">{items.map((i) => <path key={i.key} d={`M${i.dot.x} ${i.dot.y}L${(timed ? 158 : 106) * u} ${i.at}`} />)}</g>}
          {line.loop && <LoopNames line={line} view={view} lang={lang} skip={board.stopRef.index} u={u} />}
        </IslandMap>
        {/* The airport's own line of type is at the top of the sea when the bus is going there. */}
        <div className={`pn-tools${airportLine ? "" : " is-row"}`} style={airportLine && items.some((i) => i.key === 0) ? { top: px(40 + 22 * u) } : undefined}>
          {board.reporting === 0
            ? <b role="status">{board.feed === "connecting" ? t.liveConnecting : board.feed === "down" ? t.downShort : t.liveNone}</b>
            : <>{airportLine && !items.some((i) => i.key === 0) && <b>{t.onMap(board.reporting)}</b>}<Key t={t} u={u} /></>}
          <button type="button" className="pn-link" onClick={onStreet}>{t.streetMap}</button>
        </div>
        {!line.loop && (
          <ol className={`pn-list${airportLine ? "" : " is-under"}`} aria-label={dir ? t.going(end) : undefined}>
            {(airportLine || dir !== "rev" ? items : [...items].reverse()).map((i) => (
              <li key={i.key} style={airportLine ? { top: px(i.at) } : undefined}>{timed && <b>{i.atMin === null ? "" : clock(i.atMin)}</b>}<span>{i.place.name[lang]}</span></li>
            ))}
          </ol>
        )}
      </div>

      <div className="pn-foot">
        <Fare board={board} t={t} />
        <button type="button" className="pa-button pa-button--main" onClick={onPay}>{t.howToPay}</button>
      </div>
    </div>
  );
}
