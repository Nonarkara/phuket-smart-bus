/**
 * The front of the depa · USDOT site: one bus ticket, printed in five copies.
 *
 * A paper air ticket was a carbon set. The traveller wrote once, and each hand it
 * passed through tore off the copy with what that hand needed. The reader fills
 * in the top copy here; the driver's, the fleet's, the operator's and the city's
 * copies print from the same trip.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import qrcode from "qrcode-generator";
import type { SlimDay } from "@shared/insights";
import "@fontsource/overpass/latin-400.css";
import "@fontsource/overpass/latin-600.css";
import "@fontsource/overpass/latin-800.css";
import island from "../../../data/island.json";
import { researchPath } from "../../../lib/paths";
import { ASSUMED, ROUND_TRIP_BAHT, SEATS, tripCost, TRIP_BAHT } from "../../../engine/tripCost";
import { ROADS } from "../../passenger/IslandMap";
import { matrixOf, toKm, toPage, type View } from "../../passenger/view";
import { LINES } from "../../v2/fleetRows";
import { SOUTH_KM } from "../../v2/NowDrawing";
import { clock, daysNear, DEPARTURES, NEAR_MIN, offTimetable, punchCard, queueFor, returnsAt, STOPS, tripFor, type PunchCard, type Queue, type Trip } from "./trip";
import "./ticket.css";

const BUS = "https://bus.nonarkara.org/";
const FIRST_LAND = 6 * 60;
const LAST_LAND = 22 * 60 + 45;
/** Stops named on the map; the list has them all. */
const NAMED: Record<number, string> = { 0: "Airport", 5: "Surin", 8: "Kamala", 9: "Patong", 10: "Karon", 13: "Kata", 15: "Rawai" };
const ROAD = LINES.find((l) => l.routeId === "rawai-airport")!.poly.map((p) => toKm(p[0]!, p[1]!));
const ROAD_TOP = Math.min(...ROAD.map((p) => p.y));
const ROAD_FOOT = Math.max(...ROAD.map((p) => p.y));
/** Each stop on the line's own road: the timetable's coordinates stand up to a kilometre from it. */
const AT = STOPS.map((s) => {
  const here = toKm(s.lat, s.lng);
  return ROAD.reduce((a, b) => (Math.hypot(b.x - here.x, b.y - here.y) < Math.hypot(a.x - here.x, a.y - here.y) ? b : a));
});
const baht = (n: number) => `${n < 0 ? "−" : ""}฿${Math.abs(Math.round(n)).toLocaleString("en")}`;
const people = (n: number) => (n >= 20 ? Math.round(n / 5) * 5 : Math.round(n));

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const el = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el.current) return;
    const read = () => el.current && setW(el.current.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);
  return [el, w];
}

/** Drawn at up to 1600 px and enlarged beyond, so a wall shows the same page larger. `room` is what the first screen leaves for the island. */
function usePage() {
  const read = () => {
    const zoom = Math.max(1, window.innerWidth / 1600);
    const tall = window.innerHeight / zoom;
    return { zoom, room: tall - 578, first: tall - 4 * 46 };
  };
  const [page, setPage] = useState(read);
  useEffect(() => {
    const on = () => setPage(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return page;
}

const LANDS = Array.from({ length: (LAST_LAND - FIRST_LAND) / 5 + 1 }, (_, i) => FIRST_LAND + i * 5);

export function TicketPage({ record }: { record?: SlimDay[] }) {
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const asked = (key: string, ok: number[], or: number) => { const n = Number(query.get(key)); return ok.includes(n) ? n : or; };
  const [to, setTo] = useState(() => asked("to", STOPS.map((_, i) => i).slice(1), 13));
  const [land, setLand] = useState(() => asked("land", LANDS, 14 * 60 + 10));
  const [days, setDays] = useState<SlimDay[] | null | undefined>(record);
  const { zoom, room, first } = usePage();

  useEffect(() => {
    if (record) return;
    let alive = true;
    fetch(researchPath("/api/research/period")).then((r) => r.json())
      .then((j) => alive && setDays(j?.ok ? j.days : null)).catch(() => alive && setDays(null));
    return () => { alive = false; };
  }, [record]);

  const trip = useMemo(() => tripFor(land, to), [land, to]);
  const card = useMemo(() => (days ? punchCard(days) : null), [days]);
  const queue = useMemo(() => (trip ? queueFor(trip.departs) : null), [trip]);
  const place = STOPS[to]!.name;
  const near = card && trip ? daysNear(card, trip.departs) : null;

  const none = "No bus left today";
  const copies: { id: string; name: string; line: string; short?: string; body: ReactNode }[] = [
    { id: "driver", name: "Driver", line: trip ? `Set down at ${place}, ${clock(trip.arrives)}` : none, body: trip && <DriverCopy trip={trip} to={to} /> },
    { id: "fleet", name: "Fleet", line: !trip ? none : card ? `A bus left near ${clock(trip.departs)} on ${near} of ${card.days.length} days` : days === null ? "The record is not answering" : "Reading the record", body: <FleetCopy card={card} trip={trip} failed={days === null} /> },
    { id: "operator", name: "Operator", line: queue ? queue.high === 0 ? "No estimate for this hour" : `${people(queue.low)} to ${people(queue.high)} riders for 25 seats, by estimate` : none, short: queue ? queue.high === 0 ? "No estimate" : `Estimate: ${people(queue.low)} to ${people(queue.high)} riders` : none, body: queue && trip && (queue.high === 0 ? <p className="tkt-none">The flight list behind the estimate has no arrivals before {clock(trip.departs)}, so nothing is estimated here. Pick another landing time on the passenger’s copy.</p> : <OperatorCopy queue={queue} departs={trip.departs} />) },
    { id: "city", name: "City and bank", line: `${tripCost({ riders: 0 }).breakEven} riders pay for one trip, by estimate`, short: `Estimate: ${tripCost({ riders: 0 }).breakEven} riders pay`, body: <CityCopy /> },
  ];

  return (
    <div className="tkt" style={{ zoom, "--first": `${first}px` } as CSSProperties}>
      <PassengerCopy {...{ to, setTo, land, setLand, trip, place, room }} />
      {copies.map((c, i) => (
        <Copy key={c.id} {...c} number={i + 2} below={copies.length - 1 - i} />
      ))}
      <Back />
    </div>
  );
}

function Copy({ id, name, line, short, body, number, below }: { id: string; name: string; line: string; short?: string; body: ReactNode; number: number; below: number }) {
  return (
    <>
      <span className="tkt-mark" id={id} />
      <a className={`tkt-edge is-${id}`} href={`#${id}`} style={{ "--below": below, zIndex: number } as CSSProperties}>
        <b>{name}</b><span className="tkt-edge__line">{short ? <><i>{line}</i><em>{short}</em></> : line}</span><span className="tkt-edge__n">Copy {number} of 5</span>
      </a>
      <section className={`tkt-copy is-${id}`} aria-label={`${name} copy`}>{body || <p className="tkt-none">Pick an earlier landing time on the passenger’s copy. The last bus leaves the airport at {clock(DEPARTURES[DEPARTURES.length - 1]!)}.</p>}</section>
    </>
  );
}

/* ── 1. Passenger ─────────────────────────────────────────────────────── */

function PassengerCopy({ to, setTo, land, setLand, trip, place, room }: { to: number; setTo: (n: number) => void; land: number; setLand: (n: number) => void; trip: Trip | null; place: string; room: number }) {
  return (
    <section className="tkt-copy is-passenger" aria-labelledby="tkt-title">
      <div className="tkt-main">
        <header className="tkt-head">
          <h1 id="tkt-title">How to build a public transit system</h1>
          <p>Fill in one bus ticket in Phuket. It prints five copies, one for each reader who has to say yes. Or open <a href="#research">the full research</a>.</p>
        </header>
        <div className="tkt-fill">
          <label className="tkt-field is-land">
            <span>Your plane lands at</span>
            <output>{clock(land)}</output>
            <input type="range" min={FIRST_LAND} max={LAST_LAND} step={5} value={land} onChange={(e) => setLand(Number(e.target.value))} aria-valuetext={clock(land)} />
          </label>
          <label className="tkt-field is-to">
            <span>You are going to</span>
            <select value={to} onChange={(e) => setTo(Number(e.target.value))}>
              {STOPS.map((s, i) => i > 0 && <option key={s.id} value={i}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <Island to={to} setTo={setTo} room={room} />
        <dl className="tkt-answer" aria-live="polite">
          {trip ? <>
            <div className="is-big"><dt>Bus leaves the airport</dt><dd>{clock(trip.departs)}</dd></div>
            <div className="is-ride"><dt>On the bus</dt><dd>{Math.floor((trip.arrives - trip.departs) / 60) > 0 && `${Math.floor((trip.arrives - trip.departs) / 60)} h `}{Math.round((trip.arrives - trip.departs) % 60)} min</dd></div>
            <div className="is-big"><dt>Reaches {place}</dt><dd>{clock(trip.arrives)}</dd></div>
          </> : <div className="is-big"><dt>After the last bus, {clock(DEPARTURES[DEPARTURES.length - 1]!)}</dt><dd>No bus</dd></div>}
        </dl>
      </div>
      <Stub title="Passenger">
        <dl>
          <div><dt>Bus fare</dt><dd>฿100</dd></div>
          <div><dt>Taxi, 2025 prices</dt><dd>฿600 to ฿1,500</dd></div>
          {trip && <div><dt>Wait after bags and passport</dt><dd>{trip.waits} min</dd></div>}
          <div><dt>Seat</dt><dd>Not reserved</dd></div>
        </dl>
        <Code to={to} land={land} />
      </Stub>
    </section>
  );
}

function Island({ to, setTo, room }: { room: number; to: number; setTo: (n: number) => void }) {
  const [el, w] = useWidth<HTMLDivElement>();
  const narrow = w < 700;
  // As wide as the paper, or as tall as the first screen leaves for it.
  const words = narrow ? 50 : 62;
  const tall = w / (SOUTH_KM + (narrow ? 4 : 5)) * (ROAD_FOOT - ROAD_TOP) + words + 14;
  const h = Math.round(narrow ? tall : Math.max(190, Math.min(tall, room)));
  const k = (h - words - 14) / (ROAD_FOOT - ROAD_TOP);
  const view: View = { turned: true, k, ox: (w - SOUTH_KM * k) / 2, oy: 14 - ROAD_TOP * k };
  const m = matrixOf(view);
  const names = h - 14;
  const xOf = (i: number) => toPage(view, AT[i]!).x;
  // A name too close to one already placed gives way; the ends and the chosen stop come first.
  const named: number[] = [];
  for (const i of [0, to, 15, 9, 13, 10, 5, 8]) if (i in NAMED && named.every((j) => j !== i && Math.abs(xOf(i) - xOf(j)) >= 62)) named.push(i);
  return (
    <div className="tkt-island" ref={el} style={{ height: h }}>
      {w > 0 && <svg width={w} height={h} role="group" aria-label="The airport bus road, north on the left">
        <g transform={m} className="tkt-island__ground" aria-hidden="true">
          {island.water.map((d, i) => <path key={`w${i}`} d={d} className="is-water" />)}
          {island.land.map((d, i) => <path key={i} d={d} />)}
        </g>
        <g transform={m}><path d={ROADS.get("rawai-airport")} className="tkt-island__road" /></g>
        {named.map((i) => {
          const p = toPage(view, AT[i]!);
          const on = i === to || i === 0;
          const x = i === 0 ? Math.max(p.x, narrow ? 47 : 30) : i === 15 ? Math.min(p.x, w - (narrow ? 40 : 26)) : p.x;
          return (
            <g key={i} className={`tkt-stop${on ? " is-on" : ""}`} onClick={i ? () => setTo(i) : undefined}>
              <path d={`M${p.x} ${p.y}V${names - 18}`} />
              <circle cx={p.x} cy={p.y} r={on ? 8 : 5} />
              <rect x={x - 34} y={names - 30} width="68" height="44" />
              <text x={x} y={names} textAnchor="middle">{NAMED[i]}</text>
            </g>
          );
        })}
        {!(to in NAMED) && (() => {
          const p = toPage(view, AT[to]!);
          return <circle className="tkt-island__other" cx={p.x} cy={p.y} r="8" />;
        })()}
      </svg>}
    </div>
  );
}

/** A code that opens this same ticket on a phone. */
function Code({ to, land }: { to: number; land: number }) {
  const path = useMemo(() => {
    const here = /nonarkara\.org$/.test(window.location.hostname) ? `${window.location.origin}/` : "https://depa-usdot.nonarkara.org/";
    const qr = qrcode(0, "M");
    qr.addData(`${here}?to=${to}&land=${land}`);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { d, n };
  }, [to, land]);
  return (
    <figure className="tkt-code">
      <svg viewBox={`0 0 ${path.n} ${path.n}`} role="img" aria-label="Code that opens this ticket on a phone" shapeRendering="crispEdges"><path d={path.d} /></svg>
      <figcaption>Opens this ticket on your phone</figcaption>
    </figure>
  );
}

function Stub({ title, children, to, link }: { title: string; children: ReactNode; to?: string; link?: string }) {
  return (
    <aside className="tkt-stub" aria-label={`${title}: stub`}>
      {children}
      {to && <a className="tkt-link" href={to}>{link}</a>}
    </aside>
  );
}

/* ── 2. Driver ────────────────────────────────────────────────────────── */

function DriverCopy({ trip, to }: { trip: Trip; to: number }) {
  const back = returnsAt(trip);
  const end = trip.times[trip.times.length - 1];
  return (
    <>
      <div className="tkt-main">
        <h2>The driver has to know: one rider off at {STOPS[to]!.name}.</h2>
        <ol className="tkt-run">
          {STOPS.map((s, i) => (
            <li key={s.id} className={i === to ? "is-down" : i > to ? "is-after" : ""}>
              <time>{trip.times[i] === null ? "–" : clock(trip.times[i]!)}</time>
              <i aria-hidden="true" />
              <span>{s.name}{i === to && <b>Set down here</b>}</span>
            </li>
          ))}
        </ol>
      </div>
      <Stub title="Driver" to="#build" link="How the driver’s screen was built">
        <h3>Still to settle</h3>
        <p>Today no message reaches the driver. In a pilot, the driver would see this stop and confirm it is safe to pull over.</p>
        <dl>
          {end != null && <div><dt>Ends at Rawai</dt><dd>{clock(end)}</dd></div>}
          <div><dt>Could leave again</dt><dd>{back === null ? "Tomorrow" : clock(back)}</dd></div>
        </dl>
      </Stub>
    </>
  );
}

/* ── 3. Fleet ─────────────────────────────────────────────────────────── */

const DAY_FROM = 7.5 * 60;
const DAY_TO = 24.25 * 60;

function FleetCopy({ card, trip, failed }: { card: PunchCard | null; trip: Trip | null; failed: boolean }) {
  const [el, w] = useWidth<HTMLDivElement>();
  const [over, setOver] = useState<number | null>(null);
  if (!card) return <p className="tkt-none">{failed ? "The record of departures is not answering. Nothing is shown in its place." : "Reading the record of departures."}</p>;
  const at = over ?? trip?.departs ?? DEPARTURES[0]!;
  const n = card.days.length;
  const narrow = w < 700;
  const row = narrow ? 7 : 8.4;
  const left = narrow ? 0 : 74;
  const x = (min: number) => left + ((min - DAY_FROM) / (DAY_TO - DAY_FROM)) * (w - left);
  const h = n * row;
  const near = daysNear(card, at);
  const extra = offTimetable(card);
  const label = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const min = DAY_FROM + (((e.clientX - box.left) * (w / box.width) - left) / (w - left)) * (DAY_TO - DAY_FROM);
    setOver(DEPARTURES.reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a)));
  };
  return (
    <>
      <div className="tkt-main">
        <h2>On {near} of {n} recorded days, a bus left the airport near {clock(at)}.</h2>
        <div className="tkt-punch" ref={el}>
          {w > 0 && <svg width={w} height={h + 34} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setOver(null)}
            role="img" aria-label={`Every recorded departure from the airport on ${n} days. ${near} of them have one near ${clock(at)}.`}>
            <rect className="is-pick" x={x(at - NEAR_MIN)} y="0" width={x(at + NEAR_MIN) - x(at - NEAR_MIN)} height={h + 34} />
            {DEPARTURES.map((m) => <path key={m} className="is-due" d={`M${x(m)} 0V${h}`} />)}
            {!narrow && card.days.map((d, i) => (i % 7 === 0) && <text key={d} x="0" y={i * row + 13}>{label(d)}</text>)}
            {card.punches.map((p, i) => <circle key={i} cx={x(p.min)} cy={p.day * row + row / 2} r={narrow ? 2 : 3} className={Math.abs(p.min - at) <= NEAR_MIN ? "is-near" : undefined} />)}
            {DEPARTURES.filter((m) => m % 60 === 0 && (!narrow || (m / 60) % 3 === 0) && Math.abs(m - at) > (narrow ? 90 : 40)).map((m) => <text key={m} x={x(m)} y={h + 24} textAnchor="middle">{clock(m)}</text>)}
            <text className="is-at" x={x(at)} y={h + 25} textAnchor="middle">{clock(at)}</text>
          </svg>}
        </div>
        <p className="tkt-key">A row is a day and a dot is a departure a tracker recorded. An upright line is a departure on the published timetable. Move across the drawing to read another one.</p>
      </div>
      <Stub title="Fleet" to={`${BUS}research`} link="Open the recorded trips">
        <h3>What the record adds</h3>
        <p>{card.punches.length - extra} of {card.punches.length} recorded departures left within {NEAR_MIN} minutes of a published time.</p>
        <h3>Still to settle</h3>
        <p>An empty place means no departure was recorded. It does not prove that no bus ran.</p>
      </Stub>
    </>
  );
}

/* ── 4. Operator ──────────────────────────────────────────────────────── */

function OperatorCopy({ queue, departs }: { queue: Queue; departs: number }) {
  const [buses, setBuses] = useState(1);
  const [el, w] = useWidth<HTMLDivElement>();
  const seats = buses * SEATS;
  const left = Math.max(0, queue.mid - seats);
  const spare = Math.max(0, seats - queue.mid);
  const per = w < 700 ? 13 : 25;
  const size = Math.max(1, w / per);
  const shown = Math.max(queue.high, seats);
  const rows = Math.ceil(shown / per);
  return (
    <>
      <div className="tkt-main">
        <h2>{left > 0 ? `About ${people(left)} riders are left at the kerb at ${clock(departs)}.` : `Everyone who wants the ${clock(departs)} bus gets a seat${spare > 5 ? `, and about ${people(spare)} seats go empty` : ""}.`}</h2>
        <fieldset className="tkt-pick">
          <legend>Buses leaving together at {clock(departs)}</legend>
          {[1, 2, 3, 4].map((b) => <button key={b} type="button" aria-pressed={b === buses} onClick={() => setBuses(b)}>{b}</button>)}
        </fieldset>
        <div className="tkt-queue" ref={el}>
          {w > 0 && <svg width={w} height={rows * size * 0.92 + 4} role="img" aria-label={`${people(queue.mid)} riders by estimate, ${seats} seats.`}>
            {Array.from({ length: shown }, (_, i) => {
              const cx = (i % per) * size + size / 2;
              const cy = Math.floor(i / per) * size * 0.92 + size * 0.46;
              const r = size * 0.3;
              return (
                <g key={i}>
                  {i < seats && <rect x={cx - size * 0.43} y={cy - size * 0.41} width={size * 0.86} height={size * 0.82} className="is-seat" />}
                  {i < queue.high && <circle cx={cx} cy={cy} r={r} className={i < queue.low ? "is-sure" : i < queue.mid ? "is-mid" : "is-high"} />}
                </g>
              );
            })}
          </svg>}
        </div>
        <ul className="tkt-keys">
          <li><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" className="is-sure" /></svg>Rider at half the estimate</li>
          <li><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" className="is-mid" /></svg>At the estimate</li>
          <li><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" className="is-high" /></svg>At double</li>
          <li><svg viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16" className="is-seat" /></svg>Seat</li>
        </ul>
      </div>
      <Stub title="Operator" to={`${BUS}plan`} link="Plan a whole day">
        <h3>By estimate</h3>
        <p>{people(queue.mid)} riders, and anywhere from {people(queue.low)} to {people(queue.high)}. The model takes an average weekday’s flights and guesses how many travellers from each region choose a bus.</p>
        <h3>Still to settle</h3>
        <p>No bus counts its riders today. One week of real boarding counts would replace this guess.</p>
      </Stub>
    </>
  );
}

/* ── 5. City and bank ─────────────────────────────────────────────────── */

function CityCopy() {
  const [out, setOut] = useState(25);
  const [home, setHome] = useState(4);
  const sum = (out + home) * 100 - ROUND_TRIP_BAHT;
  const cost = tripCost({ riders: 0 });
  const Row = ({ n, set, label }: { n: number; set: (n: number) => void; label: string }) => (
    <label className="tkt-seats">
      <span>{label}<b>{n} riders</b></span>
      <span className="tkt-seats__row" aria-hidden="true">
        {Array.from({ length: SEATS }, (_, i) => <i key={i} className={i < n ? (i < cost.breakEven ? "is-pays" : "is-over") : i < cost.breakEven ? "is-owed" : ""} />)}
      </span>
      <input type="range" min={0} max={SEATS} value={n} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );
  return (
    <>
      <div className="tkt-main">
        <h2>{sum >= 0 ? `This round trip leaves ${baht(sum)}.` : `This round trip is ${baht(-sum)} short.`}</h2>
        {Row({ n: out, set: setOut, label: "Airport to Rawai" })}
        {Row({ n: home, set: setHome, label: "Rawai back to the airport" })}
        <ul className="tkt-keys">
          <li><i className="is-pays" />Fare that pays for the trip</li>
          <li><i className="is-owed" />Seat that still has to be paid for</li>
          <li><i className="is-over" />Fare left over</li>
        </ul>
        <dl className="tkt-costs">
          <div><dt>One trip costs</dt><dd>{baht(TRIP_BAHT)}</dd></div>
          {cost.costs.map((c) => <div key={c.id}><dt>{c.label}</dt><dd>{baht(c.baht)}</dd></div>)}
        </dl>
      </div>
      <Stub title="City and bank" to="#feasibility" link="Read the finance study">
        <h3>By estimate</h3>
        <p>Fuel, driver, repairs and insurance over 54 km. Buying the bus, about {baht(ASSUMED.busBaht)}, comes on top.</p>
        <h3>Still to settle</h3>
        <p>Who pays when a trip falls short: the fare, the city or a sponsor. The proposal is a 90-day pilot that counts riders before a bank lends for more buses.</p>
      </Stub>
    </>
  );
}

/* ── The back ─────────────────────────────────────────────────────────── */

const CONDITIONS: [string, string][] = [
  ["Riders are estimated.", "About 5% of arriving travellers are assumed to take the bus. Nobody has measured it. A week of boarding counts would settle it."],
  ["Buses report where they are, not how full they are.", "The passenger counters on the fleet have never read above zero, so no page here shows a counted rider."],
  ["Las Vegas is a comparison, not a forecast.", "Its Strip bus made money for years, with more visitors, a shorter road and no ride-hailing when it began."],
  ["The money leaves things out.", "Tax, working capital and what a bus is worth at the end are not in the finance study. It is not a credit offer."],
  ["Comfort is not modelled.", "Air-conditioning and a polite driver decide whether people ride twice. Only a pilot can show that."],
  ["Heavy rain is hard to price.", "The model uses thirty-year rainfall averages, and storms are changing."],
];
const ROOMS: [string, string, string][] = [
  ["phuket", "Phuket", "The island, its roads and its bus systems"],
  ["evidence", "Evidence", "Las Vegas and other cities compared"],
  ["build", "Build and finance", "Method, prototype, law and the money"],
  ["fieldnotes", "Field notes", "People, history, glossary and sources"],
];

function Back() {
  return (
    <section className="tkt-back" aria-labelledby="tkt-back-title">
      <div>
        <h2 id="tkt-back-title">The small print, in large print</h2>
        <ol className="tkt-terms">
          {CONDITIONS.map(([what, why]) => <li key={what}><h3>{what}</h3><p>{why}</p></li>)}
        </ol>
      </div>
      <nav aria-label="The full research" id="research">
        <h2>The full research</h2>
        {ROOMS.map(([id, name, what]) => <a key={id} href={`#${id}`}><b>{name}</b><span>{what}</span></a>)}
      </nav>
      <footer>
        <div className="tkt-hosts">
          <img src={`${import.meta.env.BASE_URL}brand/depa.jpg`} alt="Digital Economy Promotion Agency (depa)" />
          <img src={`${import.meta.env.BASE_URL}brand/smart-city-thailand.jpg`} alt="Smart City Thailand Office" />
          <img src={`${import.meta.env.BASE_URL}brand/usdot.svg`} alt="U.S. Department of Transportation" />
        </div>
        <p>Hosted by depa, the Smart City Thailand Office and the U.S. Department of Transportation, with the Volpe Center, USC and Chulalongkorn University.</p>
      </footer>
    </section>
  );
}

export default TicketPage;
