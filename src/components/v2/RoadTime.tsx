/**
 * Time on the road (/study/road): how long the airport bus really takes, hour
 * by hour, against the printed timetable, and where on the island the minutes
 * go. Counted from the recorded positions; nothing on this page is modelled.
 */
import { useMemo, useState } from "react";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { clockHour, lostOn, monthName, PUNCTUAL, span, worstHour, type Leg, type ToEnd, type Way } from "../../engine/punctual";
import { appPath } from "../../lib/paths";
import { roadPath, ROADS, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, toKm, toPage } from "../passenger/view";
import { LAND, roadLayout } from "./NowDrawing";
import { SeaFrame, TripsNav, type Room } from "./SeaFrame";
import "./roadTime.css";

const NOW = monthName(PUNCTUAL.now), THEN = monthName(PUNCTUAL.then);
const TO: Record<Way, string> = { rev: "to the airport", fwd: "to Rawai" };
const SHORT: Record<string, string> = { kata: "Kata", karon: "Karon", patong: "Patong", kamala: "Kamala", surin: "Surin", cherngtalay: "Cherngtalay", airport: "Airport", rawai: "Rawai" };
/** A leg is drawn slow when the usual bus loses this many minutes on it. */
const SLOW_MIN = 15;
/** Where a stop stands along the drawn road. */
const ALONG: Record<string, number> = {
  airport: 0, rawai: AIRPORT_LINE.lengthM,
  ...Object.fromEntries(([["kata", "Kata Palm"], ["karon", "Karon Circle"], ["patong", "Patong PEA"], ["kamala", "Big C Kamala"], ["surin", "Surin Beach"], ["cherngtalay", "Cherngtalay School"]] as const)
    .map(([id, name]) => [id, AIRPORT_LINE.stops.find((s) => s.name.trim() === name)!.alongM])),
};
const between = (a: string, b: string) => {
  const [lo, hi] = [Math.min(ALONG[a]!, ALONG[b]!), Math.max(ALONG[a]!, ALONG[b]!)];
  return AIRPORT_LINE.poly.filter((_, i) => AIRPORT_LINE.cum[i]! >= lo && AIRPORT_LINE.cum[i]! <= hi);
};
const dayText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function RoadTime() {
  const [way, setWay] = useState<Way>("rev");
  const [from, setFrom] = useState("patong");
  const side = PUNCTUAL.ways[way];
  const ride = side.toEnd.find((t) => t.from === from)!;
  const [picked, setPicked] = useState<number | null>(null);
  const hour = picked !== null && ride.hours.some((h) => h.hour === picked) ? picked : worstHour(ride.hours);
  return (
    <SeaFrame place="trips" title="Time on the road" className="rt" controls={<TripsNav current="road" />}>
      {(room) => (
        <>
          <Island room={room} way={way} from={from} hour={hour} pick={setFrom} />
          <section className="rt-ride" aria-label={`From ${SHORT[from]} ${TO[way]}`}>
            <div className="rt-words">
              <div className="rt-pick">
                <label>From <select value={from} onChange={(e) => setFrom(e.target.value)}>{side.toEnd.map((t) => <option key={t.from} value={t.from}>{SHORT[t.from]}</option>)}</select></label>
                <div className="sea__seg" role="group" aria-label="Direction">
                  {(["rev", "fwd"] as const).map((w) => <button key={w} type="button" aria-pressed={w === way} onClick={() => setWay(w)}>{TO[w]}</button>)}
                </div>
              </div>
              <Say ride={ride} />
            </div>
            <Hours ride={ride} way={way} hour={hour} pick={setPicked} width={room.tall ? room.w - 40 : room.w - 56 - 480} height={room.tall ? 300 : Math.max(250, Math.min(420, room.h - bandHeight(room) - 162))} />
          </section>
          <div className="sea__body">
            <Jam way="rev" from="surin" to="cherngtalay" title="To the airport, the minutes go between Surin and Cherngtalay" width={half(room)} />
            <Jam way="fwd" from="kamala" to="patong" title="To Rawai, they go on the way into Patong" width={half(room)} />
            <Waits />
            <Early />
            <More />
            <details className="sea__more">
              <summary>How these numbers are made</summary>
              <ul>
                <li>{PUNCTUAL.fixes.toLocaleString("en")} recorded positions, {dayText(PUNCTUAL.from)} to {dayText(PUNCTUAL.through)}. A bus sends about one a minute. The figures are fixed until the count is run again.</li>
                <li>The usual bus is the middle one: half were quicker. “One in ten” is the slowest tenth. An hour with fewer than eight recorded buses is left out.</li>
                <li>A bus has left a stop when it is 150 metres beyond it, so a bus that waits there has not left. It has arrived when it is 1 km from the airport or from Rawai Beach.</li>
                <li>A bus whose tracker was silent for 15 minutes on the way is not timed. If those were mostly the slow ones, the real times are longer.</li>
                <li>A clear road is the time one bus in ten manages on that stretch, in {THEN} and {NOW} together.</li>
                <li>To compare with a printed time, a bus must have left Airport or Rawai within ten minutes of a printed departure. The five buses a day that start at Kata Palm are timed on the road but not judged.</li>
                <li>{THEN} is the end of the wet season and {NOW} is high season. The record shows that the road got slower, not why.</li>
              </ul>
            </details>
            <footer className="sea__foot">
              <p>Everything here was recorded. No rider was counted.</p>
              <a href={appPath("/research")}>All findings</a>
            </footer>
          </div>
        </>
      )}
    </SeaFrame>
  );
}

const half = (room: Room) => (room.tall ? room.w - 40 : (room.w - 112) / 2);
const bandHeight = ({ w, h, tall }: Room) => (tall ? Math.round(w * 0.42) + 60 : Math.round(Math.max(300, Math.min(h * 0.48, w * 0.3))));

function Say({ ride }: { ride: ToEnd }) {
  const { slow, printed } = ride;
  return (
    <>
      <p className="sea__figure">{span(slow.now.mid)}</p>
      <p className="rt-lead"><b>is the usual ride between {clockHour(slow.from)} and {clockHour(slow.to)} in {NOW}.</b> The timetable says {span(printed)}.</p>
      <p>One bus in ten took {span(slow.now.late)} or longer.{slow.then && ` In ${THEN} the usual ride at these hours was ${span(slow.then.mid)}.`}</p>
    </>
  );
}

// ── the road ────────────────────────────────────────────────────────────────
function Island({ room, way, from, hour, pick }: { room: Room; way: Way; from: string; hour: number; pick: (id: string) => void }) {
  const { w, tall } = room;
  const height = bandHeight(room);
  const { view, land } = useMemo(() => roadLayout(w, 0, height, tall ? 26 : 150), [w, height, tall]);
  const matrix = matrixOf(view);
  const { stops, legs } = PUNCTUAL.ways[way];
  const size = tall ? 14 : 18;
  const start = way === "rev" ? { id: "rawai", lat: 7.772325, lng: 98.321846 } : { id: "airport", lat: 8.108179, lng: 98.306599 };
  const marks = [start, ...stops].map((s) => ({ id: s.id, ...toPage(view, toKm(s.lat, s.lng)) }));
  const taken: [number, number][] = [];
  const named = [...marks].sort((a, b) => rank(a.id, from) - rank(b.id, from)).filter((m) => {
    const wide = (ems(SHORT[m.id]!) * size) / 2 + 5, mid = Math.max(wide, Math.min(w - wide, m.x));
    if (taken.some(([a, b]) => mid + wide > a && mid - wide < b)) return false;
    taken.push([mid - wide, mid + wide]);
    return true;
  });
  const slow = legs.filter((l) => (lostOn(l, hour) ?? 0) >= SLOW_MIN);
  return (
    <section aria-label="Where the minutes go">
      <svg className="sd" width={w} height={height} role="img" aria-label={`The airport road at ${clockHour(hour)}, ${TO[way]}. ${slow.length ? slow.map((l) => `${SHORT[l.from]} to ${SHORT[l.to]}: ${lostOn(l, hour)} minutes lost`).join(". ") : `No stretch loses ${SLOW_MIN} minutes`}.`}>
        <clipPath id="rt-land"><rect width={w} height={height} /></clipPath>
        <g clipPath="url(#rt-land)">
          <Terrain matrix={matrix} land={LAND} />
          <g transform={matrix}>
            <path d={ROADS.get(AIRPORT_LINE.routeId)} className="sd-road is-casing" />
            <path d={ROADS.get(AIRPORT_LINE.routeId)} className="sd-road" />
            {slow.map((l) => <path key={l.from} d={roadPath({ poly: between(l.from, l.to) })} className="rt-slow" />)}
          </g>
        </g>
        {slow.map((l) => {
          const pts = between(l.from, l.to), p = pts[pts.length >> 1]!, at = toPage(view, toKm(p[0]!, p[1]!));
          return <text key={l.from} className="rt-lost" x={at.x + (tall ? 8 : 18)} y={Math.max(24, at.y - 14)} textAnchor="start">+{lostOn(l, hour)} min</text>;
        })}
        {named.map((m) => {
          const wide = (ems(SHORT[m.id]!) * size) / 2 + 5;
          return (
            <g key={m.id} className={m.id === from ? "rt-on" : undefined}>
              <path className="sd-lead" d={`M${m.x} ${m.y}V${land.bottom - 12 - size * 1.15}`} />
              <text className="sd-place" style={{ fontSize: size }} x={Math.max(wide, Math.min(w - wide, m.x))} y={land.bottom - 14} textAnchor="middle">{SHORT[m.id]}</text>
            </g>
          );
        })}
        {marks.map((m) => {
          const can = legs.some((l) => l.from === m.id);
          return (
            <g key={m.id} onClick={can ? () => pick(m.id) : undefined} style={can ? { cursor: "pointer" } : undefined}>
              <circle className={`sd-stop${m.id === from ? " rt-from" : ""}`} cx={m.x} cy={m.y} r={m.id === from ? 7 : 4.5} />
              <circle className="sd-hit" cx={m.x} cy={m.y} r="16" />
            </g>
          );
        })}
      </svg>
      <p className="rt-key">
        {slow.length
          ? <><b className="is-warn">Salmon</b> is where the usual bus loses {SLOW_MIN} minutes or more to traffic and stops at {clockHour(hour)}, against a clear road.</>
          : <>At {clockHour(hour)} no stretch costs the usual bus {SLOW_MIN} minutes more than a clear road.</>} Pick another hour below.
      </p>
    </section>
  );
}
const ORDER = ["airport", "rawai", "patong", "cherngtalay", "karon", "kamala", "surin", "kata"];
const rank = (id: string, from: string) => (id === from ? -1 : ORDER.indexOf(id));

// ── the ride, hour by hour ──────────────────────────────────────────────────
function Hours({ ride, way, hour, pick, width, height }: { ride: ToEnd; way: Way; hour: number; pick: (h: number) => void; width: number; height: number }) {
  const TOP = 30, BASE = height - 30, LEFT = 4;
  const top = Math.max(ride.printed, ...ride.hours.map((h) => h.now!.late));
  const y = (m: number) => BASE - (m / top) * (BASE - TOP);
  const col = (width - LEFT) / ride.hours.length, bar = Math.min(44, col * 0.72);
  const tight = col < 34;
  const line = y(ride.printed);
  /** The figure stands on its bar, or just above the printed line where the two would cross. */
  const over = (m: number) => { const at = y(m) - 6; return at > line - 6 && at - 12 < line + 3 ? line - 6 : at; };
  return (
    <div className="rt-hours">
      <svg className="sd" width={width} height={height} role="group" aria-label={`Minutes from ${SHORT[ride.from]} ${TO[way]}, by the hour the bus left, in ${NOW}`}>
        {ride.hours.map((h, i) => {
          const x = LEFT + i * col + (col - bar) / 2, s = h.now!, on = h.hour === hour;
          return (
            <g key={h.hour} className={`rt-hour${on ? " is-on" : ""}`} role="button" tabIndex={0} aria-pressed={on}
              aria-label={`${clockHour(h.hour)}: usually ${span(s.mid)}, one in ten ${span(s.late)} or longer, ${s.n} buses`}
              onClick={() => pick(h.hour)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(h.hour); } }}>
              <title>{`${clockHour(h.hour)}: usually ${span(s.mid)}, one in ten ${span(s.late)} or longer (${s.n} buses)`}</title>
              <rect className="sd-hit" x={LEFT + i * col} y={TOP - 20} width={col} height={height - TOP + 20} />
              <rect className="rt-tail" x={x} width={bar} y={y(s.late)} height={y(s.mid) - y(s.late)} />
              <rect className="rt-mid" x={x} width={bar} y={y(s.mid)} height={BASE - y(s.mid)} />
              {s.mid > ride.printed && <rect className="rt-over" x={x} width={bar} y={y(s.mid)} height={y(ride.printed) - y(s.mid)} />}
              {h.then && <path className="rt-then" d={`M${x - 3} ${y(h.then.mid)}h${bar + 6}`} />}
              {(!tight || i % 2 === ride.hours.findIndex((q) => q.hour === hour) % 2) && <text className="rt-num" x={x + bar / 2} y={over(s.late)} textAnchor="middle">{s.late}</text>}
              {(!tight || i % 2 === ride.hours.findIndex((q) => q.hour === hour) % 2) && <text className="rt-num" x={x + bar / 2} y={height - 8} textAnchor="middle">{String(h.hour).padStart(2, "0")}</text>}
            </g>
          );
        })}
        <path className="rt-printed" d={`M0 ${line}H${width}`} />
        <path className="rt-base" d={`M0 ${BASE}H${width}`} />
      </svg>
      <ul className="rt-legend">
        <li><i className="is-mid" />usual ride</li>
        <li><i className="is-over" />longer than printed</li>
        <li><i className="is-tail" />slowest tenth, minutes</li>
        <li><i className="is-printed" />printed, {ride.printed} min</li>
        <li><i className="is-then" />usual in {THEN}</li>
      </ul>
    </div>
  );
}

// ── the evidence ────────────────────────────────────────────────────────────
function Jam({ way, from, to, title, width }: { way: Way; from: string; to: string; title: string; width: number }) {
  const leg = PUNCTUAL.ways[way].legs.find((l) => l.from === from && l.to === to)!;
  const at = leg.hours.find((h) => h.hour === worstHour(leg.hours))!;
  return (
    <section>
      <h2>{title}</h2>
      <p className="rt-prose">On a clear road this stretch takes {leg.clear} minutes. At {clockHour(at.hour)} in {NOW} the usual bus takes <b className="is-warn">{at.now!.mid}</b> and one in ten takes {at.now!.late} or longer.{at.then && ` In ${THEN} the usual bus took ${at.then.mid}.`}</p>
      <JamLines leg={leg} width={width} />
    </section>
  );
}

export function JamLines({ leg, width, height: H = 190 }: { leg: Leg; width: number; height?: number }) {
  const BASE = H - 26, R = 92, hours = leg.hours.filter((h) => h.now);
  const h0 = hours[0]!.hour, h1 = hours.at(-1)!.hour, top = Math.max(...hours.map((h) => h.now!.mid));
  const x = (h: number) => 12 + ((h - h0) / (h1 - h0)) * (width - R - 12), y = (m: number) => BASE - (m / top) * (BASE - 24);
  const path = (key: "now" | "then") => hours.filter((h) => h[key]).map((h, i) => `${i ? "L" : "M"}${x(h.hour).toFixed(1)} ${y(h[key]!.mid).toFixed(1)}`).join("");
  const end = (key: "now" | "then") => hours.filter((h) => h[key]).at(-1)!;
  const [a, b] = [end("now"), end("then")], [ya, yb] = [y(a.now!.mid), y(b.then!.mid)];
  const apart = Math.max(0, 18 - Math.abs(ya - yb)) / 2;
  const peak = hours.find((h) => h.hour === worstHour(hours))!;
  return (
    <svg className="sd rt-lines" width={width} height={H} role="img" aria-label={`Minutes on this stretch by hour, ${THEN} and ${NOW}`}>
      <path className="rt-base" d={`M0 ${BASE}H${width - R}`} />
      <path className="rt-line is-then" d={path("then")} />
      <path className="rt-line is-now" d={path("now")} />
      <text className="rt-num is-now" x={x(peak.hour)} y={y(peak.now!.mid) - 8} textAnchor="middle">{peak.now!.mid} min</text>
      <text className="rt-num is-now" x={x(a.hour) + 8} y={ya + 5 + (ya <= yb ? -apart : apart)}>{NOW}</text>
      <text className="rt-num" x={x(b.hour) + 8} y={yb + 5 + (ya <= yb ? apart : -apart)}>{THEN}</text>
      {hours.filter((h) => h.hour % 3 === 0).map((h) => <text key={h.hour} className="rt-num" x={x(h.hour)} y={H - 6} textAnchor="middle">{String(h.hour).padStart(2, "0")}</text>)}
    </svg>
  );
}

function Waits() {
  const { bangla } = PUNCTUAL;
  return (
    <section>
      <h2>The bus stands {bangla.slow.mid} minutes in Patong, then drives into the traffic</h2>
      <p className="rt-prose">Buses to the airport wait at the Bangla stop for their printed time. That keeps the morning on time. Between 15:30 and 18:00 the usual bus still stands there for about {bangla.slow.mid} minutes, and then arrives late. An earlier printed time at Bangla in the late afternoon would give those minutes back to the riders on board.</p>
    </section>
  );
}

/** Stops where at least a quarter of the buses left before the printed time, the worst first. */
export const early = () => (["rev", "fwd"] as const).flatMap((way) => PUNCTUAL.ways[way].stops.slice(0, -1).filter((s) => s.gone >= 0.25 && s.come >= 5).map((s) => ({ way, ...s }))).sort((a, b) => b.gone - a.gone);

function Early() {
  const rows = early();
  return (
    <section>
      <h2>Stops where the bus often leaves before its printed time</h2>
      <table className="sea__table">
        <thead><tr><th scope="col">Stop</th><th scope="col" className="is-num">Left early</th><th scope="col" className="is-num">Come before</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.way + r.id}><th scope="row">{r.name}, {TO[r.way]}</th><td className="is-num">{Math.round(r.gone * 100)}%</td><td className="is-num">{r.come} min</td></tr>)}</tbody>
      </table>
      <p className="is-quiet rt-prose rt-note">{NOW}. “Come before” is how early to be there to find nine buses in ten.</p>
    </section>
  );
}

function More() {
  const a = PUNCTUAL.months[PUNCTUAL.then]!, b = PUNCTUAL.months[PUNCTUAL.now]!;
  return (
    <section className="is-wide">
      <h2>{b.buses - a.buses} more buses and {Math.round(b.leftAirport - a.leftAirport)} more departures a day, on a slower road</h2>
      <p className="rt-prose">In {THEN} {a.buses} buses worked this line on a usual day and {a.leftAirport} recorded departures a day left the airport. In {NOW} it was {b.buses} buses and {b.leftAirport} departures, close to the 30 the timetable promises. The service grew while the road got slower.</p>
    </section>
  );
}
