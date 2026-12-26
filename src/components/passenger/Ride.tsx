/**
 * The ride, before you take it: the bus drives from the airport to your stop
 * over the road's real hills, with the sea on the side where it really is.
 * It plays once when a place is picked; after that a finger drives it.
 * Heights and sea come from scripts/build-ride.py. The roads of 8411 and 8580
 * were never surveyed, so theirs are drawn flat and say nothing about the sea.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import ride from "../../data/ride.json";
import { AREA_NAMES, type ArriveText } from "./arriveText";
import { BusToy, calm, Family, honk, hop } from "./Buses";
import { clock } from "./NextBoard";
import { placeName, type RiderLang } from "./riderText";
import { AIRPORT_LINE, INLAND_STOPS, stopOf, TOWN_STOPS, type BusTrip } from "./trip";

const PX_PER_KM = 62;
const BASE = 126; // the road at sea level, from the top of the scene
const PX_PER_M = 0.34;
const TOY = 0.62;
const TOY_X = 116; // where the bus stands while the land goes by
const SECONDS = 11;
const BACK = 0.55; // far hills pass more slowly

/** Beaches and towns in the order the Smart Bus passes them, kilometres from the airport. */
const PASSED: [area: string, km: number][] = [["thalang", 12.4], ["bangtao", 18.4], ["surin", 22.2], ["kamala", 25.3], ["patong", 34.3], ["karon", 42.4], ["kata", 45.4], ["rawai", 54.2]];

type Sign = { x: number; name: string };
type Road = { long: number; at: (x: number) => number; signs: Sign[]; sea: [number, number][] };

function roadOf(bus: BusTrip, lang: RiderLang): Road {
  const stop = stopOf(bus), own = placeName(stop.name, lang, stop.nameTh);
  if (bus.kind !== "smart") {
    const stops = (bus.kind === "town" ? TOWN_STOPS : INLAND_STOPS).slice(0, bus.stop + 1), px = 22;
    return { long: stops.at(-1)!.min * px, at: () => 12, sea: [], signs: stops.slice(1).map((s) => ({ x: s.min * px, name: placeName(s.name, lang) })) };
  }
  const km = AIRPORT_LINE.stops[bus.stop]!.alongM / 1000;
  const { heights, stepM } = ride;
  return {
    long: km * PX_PER_KM,
    at: (x) => {
      const i = Math.max(0, Math.min(heights.length - 1.001, (x / PX_PER_KM) * (1000 / stepM))), a = Math.floor(i);
      const u = i - a, s = u * u * (3 - 2 * u);
      return heights[a]! * (1 - s) + heights[a + 1]! * s;
    },
    signs: [...PASSED.filter(([, at]) => at < km - 2.6).map(([id, at]) => ({ x: at * PX_PER_KM, name: AREA_NAMES[id]![lang] })), { x: km * PX_PER_KM, name: own }],
    sea: ride.sea.map(([a, b]) => [(Number(a) / 1000) * PX_PER_KM, (Number(b) / 1000) * PX_PER_KM]),
  };
}

/** The slider's handle is the same bus, small. */
const thumb = (paint: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='-3 -73 156 76'><g stroke='#07262e' stroke-width='6' stroke-linejoin='round'><path fill='${paint}' d='M0-9V-60Q0-69 9-69H132Q142-69 144-60L150-32V-9Z'/><path fill='#fff' d='M12-55H104V-33H12ZM124-55H137L142-33H124Z'/></g><g fill='#07262e'><circle cx='32' cy='-10' r='13'/><circle cx='112' cy='-10' r='13'/></g></svg>`)}")`;
const THUMB = { smart: thumb("#ffdf2b"), town: thumb("#f0803c"), inland: thumb("#2f7fc1") };

const Palm = ({ x, y, tall }: { x: number; y: number; tall: number }) => (
  <g transform={`translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${tall})`}><path className="rd-trunk" d="M0 0Q3-14 1-26" /><path className="rd-leaf" d="M1-26Q-8-34-14-24Q-7-29 1-26Q-6-24-9-15Q-4-23 1-26Q8-35 16-25Q8-29 1-26Q9-24 11-15Q6-23 1-26Z" /></g>
);

export function Ride({ t, lang, bus, onMove }: { t: ArriveText; lang: RiderLang; bus: BusTrip; /** Tells the drawing of the island how far the bus is, 0 to 1. */ onMove: RefObject<((p: number) => void) | null> }) {
  const road = useMemo(() => roadOf(bus, lang), [bus.kind, bus.stop, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLDivElement>(null), near = useRef<SVGGElement>(null), far = useRef<SVGGElement>(null), toy = useRef<SVGGElement>(null), slider = useRef<HTMLInputElement>(null);
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState("");
  const at = useRef(0);
  const y = (x: number) => BASE - road.at(x) * PX_PER_M;

  const paint = (p: number) => {
    at.current = p;
    const x = p * road.long, wheel = 32 * TOY;
    const [back, front] = [y(x - wheel), y(x + wheel)];
    near.current?.setAttribute("transform", `translate(${(TOY_X - x).toFixed(1)} 0)`);
    far.current?.setAttribute("transform", `translate(${(TOY_X - x * BACK).toFixed(1)} 0)`);
    toy.current?.setAttribute("transform", `translate(${TOY_X} ${((back + front) / 2).toFixed(1)}) rotate(${((Math.atan2(front - back, 2 * wheel) * 180) / Math.PI).toFixed(1)}) scale(${TOY}) translate(-60 0)`);
    toy.current?.style.setProperty("--roll", `${(x / (10 * TOY)).toFixed(2)}rad`);
    const place = road.signs.filter((s) => s.x <= x + 40).at(-1);
    const what = road.sea.some(([a, b]) => x >= a - 14 && x <= b + 14) ? t.seaRight : road.at(x) >= 45 ? t.hillUp(Math.round(road.at(x))) : "";
    const now = [`${bus.kind === "inland" || (p > 0 && p < 1) ? "≈ " : ""}${clock(bus.departMin + bus.rideMin * p)}`, what || (place?.name ?? t.airport)].join("  ");
    setNote(now);
    if (slider.current) {
      slider.current.value = String(Math.round(p * 1000));
      slider.current.style.setProperty("--at", `${p * 100}%`);
      slider.current.setAttribute("aria-valuetext", now);
    }
    onMove.current?.(p);
  };
  const painter = useRef(paint);
  painter.current = paint;
  useEffect(() => { painter.current(at.current); }, [lang, bus.departMin]);

  // A new road starts at the airport, and plays by itself once it can be seen.
  useEffect(() => {
    painter.current(0);
    setPlaying(false);
    if (calm() || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { seen.disconnect(); setPlaying(true); } }, { threshold: 0.6 });
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, [road.long, bus.kind]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0, last = 0;
    // A short way takes less time. It pulls away and brakes like a bus.
    const speed = 1 / Math.min(SECONDS, Math.max(5, road.long / 190));
    const go = (now: number) => {
      const p = at.current, ease = Math.min(1, 0.12 + p * 9, 0.12 + (1 - p) * 9);
      const next = Math.min(1, p + (last ? Math.min(50, now - last) / 1000 : 0) * speed * 1.12 * ease);
      last = now;
      painter.current(next);
      if (next < 0.9995) frame = requestAnimationFrame(go);
      else { painter.current(1); setPlaying(false); }
    };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
  }, [playing, road.long]);

  const land = useMemo(() => {
    let top = "";
    for (let x = -700; x <= road.long + 1300; x += 8) top += `${top ? "L" : "M"}${x} ${(BASE - road.at(Math.max(0, Math.min(road.long, x))) * PX_PER_M).toFixed(1)}`;
    // Far hills everywhere but where the sea is.
    let hills = "M-900 100";
    for (let x = -900; x <= road.long * BACK + 1300; x += 12) {
      const here = x / BACK, d = Math.min(400, ...road.sea.map(([a, b]) => Math.max(a - here, here - b, 0)));
      const open = road.sea.length ? Math.min(1, d / 130) : 1;
      hills += `L${x} ${(100 - open * (30 + 13 * Math.sin(x / 71) + 8 * Math.sin(x / 29 + 1))).toFixed(1)}`;
    }
    return { top, hills: `${hills}V100Z` };
  }, [road]);
  const palms = useMemo(() => {
    const out = [];
    for (let x = -330, i = 0; x < road.long + 900; x += 47 + ((i * 37) % 61), i++) if (road.signs.every((s) => Math.abs(s.x - x) > 22)) out.push({ x, tall: 0.75 + ((i * 7) % 5) / 10 });
    return out;
  }, [road]);

  const drive = () => { if (!playing && at.current >= 0.999) painter.current(0); setPlaying(!playing); };
  return (
    <section className="ar-ride" ref={box} aria-label={t.ride}>
      <svg aria-hidden="true" height="168" width="100%">
        <rect className="rd-sky" width="100%" height="78" /><rect className="rd-sea" y="78" width="100%" height="90" />
        <g ref={far}>
          {road.sea.map(([a, b], i) => <path key={i} className="rd-boat" transform={`translate(${((a + b) / 2) * BACK + 70} 88) scale(.7)`} d="M-22-4Q-8 3 14 0Q22-3 26-12Q16-5 2-5ZM-6-5V-12H8V-5" />)}
          <path className="rd-far" d={land.hills} />
        </g>
        <g ref={near}>
          <path className="rd-land" d={`${land.top}V170H-700Z`} />
          {palms.map((p, i) => <Palm key={i} x={p.x} y={y(Math.max(0, Math.min(road.long, p.x))) - 3} tall={p.tall} />)}
          <path className="rd-plane" transform={`translate(-78 ${y(0) - 7})`} d="M-26-6Q-30-10-34-24H-26L-16-11H18Q30-10 32-5T20 0H-20ZM-4-3L-18 6H-8L8-3" />
          {road.signs.map((s, i) => (
            <g key={i} transform={`translate(${s.x + 52} ${y(s.x + 52)})`}><path className="rd-pole" d="M0 0V-44" /><path className="rd-sign" d="M-7-58H7V-44H-7Z" /><text x="12" y="-47">{s.name}</text></g>
          ))}
          <path className="rd-casing" d={land.top} /><path className="rd-road" d={land.top} />
          <g transform={`translate(${road.long + 150} ${y(road.long) - 3})`}><Family /></g>
          <path className="rd-house" transform={`translate(${road.long + 222} ${y(road.long) - 3})`} d="M-20 0V-28L0-46L20-28V0ZM-6 0V-17H6V0" />
        </g>
        <g ref={toy}><BusToy kind={bus.kind} /></g>
      </svg>
      <p aria-hidden="true">{note}</p>
      <input ref={slider} style={{ "--thumb": THUMB[bus.kind] } as React.CSSProperties} type="range" min="0" max="1000" defaultValue="0" aria-label={t.drive} onChange={(e) => { setPlaying(false); painter.current(Number(e.target.value) / 1000); }} />
      <div>
        <button type="button" onClick={drive}>{playing ? t.rideStop : t.ridePlay}</button>
        <button type="button" onClick={() => { honk(); hop(toy.current?.querySelector(".by-body")); }}>{t.horn}</button>
      </div>
    </section>
  );
}

/** Between the last bus and the first the yellow bus is in bed. */
export const AsleepBus = () => (
  <svg className="ar-asleep" viewBox="0 0 220 84" aria-hidden="true">
    <path className="rd-moon" d="M196 10A15 15 0 1 0 210 32A12 12 0 0 1 196 10Z" />
    <text x="158" y="34">z</text><text x="170" y="20">z</text>
    <g transform="translate(4 80)"><BusToy kind="smart" asleep /></g>
    <path className="rd-ground" d="M0 81H220" />
  </svg>
);
