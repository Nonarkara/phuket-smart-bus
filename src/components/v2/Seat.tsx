/**
 * The driver's seat (/opsim/drive): ride one recorded trip down the airport
 * road, by day, by night and in the rain, and under it the proposal it stands
 * for: drivers anyone can watch, and a bonus for every three safe months.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appPath } from "../../lib/paths";
import { usePhuketWeather } from "../../engine/weatherFeed";
import { ASSUMED, TRIP_BAHT, TRIP_KM, TRIPS_PER_DAY } from "../../engine/tripCost";
import { getBangkokNowFractionalMinutes } from "../../engine/time";
import { isGaugeFresh } from "@shared/weather";
import { DriveView, type Sight } from "../../drive/DriveView";
import { clock, type Moment } from "../../drive/drive";
import type { TripFix } from "../../drive/world";
import { bonusSums, hillLine, rainOf, speedSummary } from "./seatFacts";
import { SeaFrame, type Room } from "./SeaFrame";
import "./seat.css";

const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const LIMITS = "https://www.thairath.co.th/news/local/2249027";
const NCA = "https://www.transtimenews.co/7104/";
const GAO = "https://www.gao.gov/products/gao-12-329";

/** Metres from the airport. The first is where the page opens: cliffs on the left, the sea on the right. */
const START = 31_200;
const PLACES: [name: string, m: number][] = [
  ["Airport", 0], ["Thalang", 11_100], ["Surin", 21_700], ["Kamala", 25_300], ["Sea cliffs", START], ["Patong", 35_000], ["Karon", 41_000], ["Kata", 44_500], ["South hill", 48_400], ["Rawai", 53_300],
];
const RAIN: [name: string, amount: number][] = [["Dry", 0], ["Rain", 0.45], ["Storm", 1]];
const TIMES: [name: string, hour: number][] = [["Morning", 7.5], ["Noon", 12.5], ["Sunset", 18.2], ["Night", 20]];

/** The road from the side: its hills, its places, and the bus on it. The slider lies over it. */
function Hills({ sight, m, w, tall, goTo }: { sight: Sight | null; m: number; w: number; tall: boolean; goTo: (m: number) => void }) {
  const h = tall ? 54 : 62;
  const line = useMemo(() => (sight ? hillLine(sight.world, w, h) : null), [sight, w, h]);
  const length = sight?.world.length ?? TRIP_KM * 1000, x = (at: number) => (at / length) * w;
  const near = PLACES.reduce((a, p) => (p[1] <= m + 400 ? p : a), PLACES[0]!);
  return (
    <div className="dv-hills" style={{ width: w }}>
      <div className="dv-line">
        <svg width={w} height={h} aria-hidden="true">
          {line && <><path className="dv-land" d={`${line}L${w} ${h}L0 ${h}Z`} /><path className="dv-road" d={line} /></>}
          <path className="dv-here" d={`M${x(m)} 0V${h}`} />
          <circle className="dv-dot" cx={x(m)} cy={sight ? h - 4 - (sight.world.pose(m).y / 200) * (h - 10) : h - 4} r="7" />
        </svg>
        <input type="range" min={0} max={Math.floor(length)} step={50} value={Math.round(m)} disabled={!sight} aria-label="Place on the road" aria-valuetext={`${(m / 1000).toFixed(1)} km from the airport, ${near[0]}`} onChange={(e) => goTo(Number(e.target.value))} />
      </div>
      {tall ? (
        <label className="dv-jump">Go to
          <select value={near[0]} disabled={!sight} onChange={(e) => goTo(PLACES.find((p) => p[0] === e.target.value)![1])}>
            {PLACES.map(([name]) => <option key={name}>{name}</option>)}
          </select>
        </label>
      ) : (
        <div className="dv-places">
          {PLACES.map(([name, at], i) => (
            <button key={name} type="button" disabled={!sight} aria-pressed={name === near[0]} onClick={() => goTo(at)}
              style={i === 0 ? { left: 0 } : i === PLACES.length - 1 ? { right: 0 } : { left: x(at), transform: "translateX(-50%)" }}>{name}</button>
          ))}
        </div>
      )}
    </div>
  );
}

function Ride({ w, h, tall, onSight }: Room & { onSight: (s: Sight) => void }) {
  const [sight, setSight] = useState<Sight | null>(null);
  const [now, setNow] = useState<Moment>({ m: START, kph: 0, sec: 0, playing: false, ended: false });
  const [hour, setHour] = useState(17.4);
  const [rain, setRain] = useState(0);
  const [real, setReal] = useState(false);
  const view = useRef<HTMLDivElement>(null), mark = useRef(0);
  const weather = usePhuketWeather();
  const gauge = useMemo(() => (weather?.gauges ?? []).filter((g) => g.rain1hMm !== null && isGaugeFresh(g, Date.now())).sort((a, b) => b.rain1hMm! - a.rain1hMm!)[0], [weather]);

  const ready = useCallback((s: Sight) => {
    setSight(s); onSight(s);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) s.drive.play(true);
  }, [onSight]);
  const moment = useCallback((m: Moment) => {
    setNow(m);
    // The light follows the trip, a minute at a time.
    const gone = m.sec - mark.current;
    if (gone < 0 || gone > 90) mark.current = m.sec;
    else if (gone >= 60) { mark.current = m.sec; setHour((x) => (x + gone / 3600) % 24); }
  }, []);
  useEffect(() => { sight?.drive.weather(hour, rain); }, [sight, hour, rain]);
  useEffect(() => {
    if (!real) return;
    const read = () => { setHour(getBangkokNowFractionalMinutes() / 60); setRain(rainOf(gauge?.rain1hMm ?? 0)); };
    read();
    const t = setInterval(read, 60_000);
    return () => clearInterval(t);
  }, [real, gauge]);

  const next = sight?.world.head.stops.find((s) => s.m > now.m + 15);
  const away = next ? next.m - now.m : 0;
  const mine = (change: () => void) => { setReal(false); change(); };
  const inner = w - (tall ? 40 : 56);
  const phone = tall && w < 600;
  const height = tall ? Math.max(300, Math.min(h * 0.56, w * 1.15)) : Math.max(300, h - 58 - (w < 1200 ? 256 : 208));

  const time = (
    <label className="dv-time">
      <span>Time <b>{clock(hour)}</b></span>
      <input type="range" min={5} max={24} step={0.1} value={hour < 5 ? 24 : hour} aria-valuetext={clock(hour)} onChange={(e) => mine(() => setHour(Number(e.target.value)))} />
    </label>
  );
  return (
    <section className="dv-ride" aria-label="The ride">
      <div className="dv-view" style={{ height }} ref={view}>
        <DriveView start={START} onReady={ready} onMoment={moment} />
        <p className="dv-tag">Simulation, drawn from map data</p>
        {document.fullscreenEnabled && !phone && <button className="dv-full" type="button" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : view.current?.requestFullscreen())}>Full screen</button>}
      </div>
      <div className="dv-strip">
        <div className="dv-say">
          <button className="dv-go" type="button" disabled={!sight} onClick={() => sight?.drive.play(!now.playing)}>{now.playing ? "Pause" : now.ended ? "Drive again" : "Drive"}</button>
          <p className="dv-speed"><b>{Math.round(now.kph)}</b> km/h</p>
          <p className="dv-next"><span className="is-quiet">{next ? "Next stop" : "End of the road"}</span> <b>{next?.name ?? "Rawai Beach"}</b>{next && <span className="is-quiet"> {away >= 1000 ? `${(away / 1000).toFixed(1)} km` : `${Math.round(away / 10) * 10} m`}</span>}</p>
        </div>
        <div className="dv-sky">
          {!phone && time}
          <div className="sea__seg" role="group" aria-label="Time of day">{TIMES.map(([name, at]) => <button key={name} type="button" aria-pressed={!real && Math.abs(hour - at) < 0.3} onClick={() => mine(() => setHour(at))}>{name}</button>)}</div>
          <div className="sea__seg" role="group" aria-label="Rain">{RAIN.map(([name, much]) => <button key={name} type="button" aria-pressed={!real && rain === much} onClick={() => mine(() => setRain(much))}>{name}</button>)}</div>
          <div className="sea__seg"><button type="button" aria-pressed={real} onClick={() => setReal(!real)}>Phuket now</button></div>
        </div>
      </div>
      <div className="dv-foot"><Hills sight={sight} m={now.m} w={inner} tall={tall} goTo={(m) => sight?.drive.goTo(m)} /></div>
      <p className="dv-now is-quiet" role="status">{real
        ? gauge ? `It is ${clock(hour)} in Phuket. The rain gauge at ${gauge.nameEn} measured ${gauge.rain1hMm} mm in the last hour.` : `It is ${clock(hour)} in Phuket. No rain gauge answers right now, so the road is drawn dry.`
        : "One recorded trip from the airport to Rawai. Pick a place, a time of day and the rain."}</p>
    </section>
  );
}

function Speeds({ fixes, w, tall }: { fixes: readonly TripFix[]; w: number; tall: boolean }) {
  const h = tall ? 220 : 260, left = 34, foot = 28, top = 90;
  const x = (m: number) => left + (m / (TRIP_KM * 1000)) * (w - left - 6), y = (kph: number) => 8 + (1 - kph / top) * (h - foot - 8);
  const s = speedSummary(fixes);
  return (
    <section className="is-wide">
      <h2>On this trip the bus was at or under 60 km/h in {s.under60} of {s.total} readings</h2>
      <svg className="dv-chart" width={w} height={h} role="img" aria-label={`Recorded speed along the road. The fastest reading is ${s.fastest} km/h. None is above 80.`}>
        {[0, 30].map((k) => <g key={k}><path className="dv-hair" d={`M${left} ${y(k)}H${w}`} /><text x={left - 8} y={y(k) + 5} textAnchor="end">{k}</text></g>)}
        {([[60, "60, the limit in built-up areas"], [80, "80, the limit outside them"]] as const).map(([k, words]) => <g key={k}><path className="dv-limit" d={`M${left} ${y(k)}H${w}`} /><text x={left - 8} y={y(k) + 5} textAnchor="end">{k}</text><text x={w - 4} y={y(k) - 6} textAnchor="end">{words}</text></g>)}
        {fixes.map(([sec, m, kph]) => <path key={sec} className={kph > 60 ? "dv-stem is-over" : "dv-stem"} d={`M${x(m)} ${y(0)}V${Math.min(y(0) - 2, y(kph))}`} />)}
        {PLACES.filter(([name]) => (tall ? ["Airport", "Patong", "Rawai"] : ["Airport", "Thalang", "Surin", "Kamala", "Patong", "Karon", "Kata", "Rawai"]).includes(name)).map(([name, at], i, all) => <text key={name} x={i === all.length - 1 ? w - 4 : x(at)} y={h - 6} textAnchor={i === 0 ? "start" : i === all.length - 1 ? "end" : "middle"}>{name}</text>)}
      </svg>
      <p className="dv-prose is-quiet">Each line is one reading from the bus’s own tracker, about one a minute. The limits are <a href={LIMITS}>Thailand’s rules of 2021</a> for a bus with more than 15 passengers; on a divided highway outside a town it is 90. Which bus it was, and when, is left out on purpose. One good trip is an example, not proof about every driver.</p>
    </section>
  );
}

function Bonus() {
  const [bonus, setBonus] = useState(10_000);
  const s = bonusSums(bonus);
  return (
    <section>
      <h2>Three safe months, paid at once</h2>
      <p className="dv-prose">Why wait a year? A driver who drives safely for three months is paid for it then, and starts again the next day.</p>
      <label className="dv-time dv-bonus">
        <span>Bonus <b>{bonus ? `฿${n0(bonus)}` : "none"}</b></span>
        <input type="range" min={0} max={30_000} step={1000} value={bonus} aria-valuetext={`${n0(bonus)} baht`} onChange={(e) => setBonus(Number(e.target.value))} />
      </label>
      <p className="dv-prose">{bonus
        ? <>If all <b>{s.drivers} drivers</b> of today’s airport line earn it every time, it takes <b>฿{(s.perYear / 1e6).toFixed(2)} million a year</b>. That is about ฿{n0(s.perTrip)} on a trip that costs ฿{n0(TRIP_BAHT)} to run, by estimate.</>
        : "Move the slider to see what it takes."}</p>
      <p className="dv-prose is-quiet">The amount is assumed. Drivers are estimated from {TRIPS_PER_DAY} trips a day, {ASSUMED.shiftKm} km to a shift and 294 working days a year. The coach company Nakhonchai Air has done it: <a href={NCA}>฿9.26 million among 292 drivers</a> for half of 2019.</p>
    </section>
  );
}

function Page(room: Room) {
  const [sight, setSight] = useState<Sight | null>(null);
  const wide = room.w - (room.tall ? 40 : 56);
  return (
    <>
      <Ride {...room} onSight={setSight} />
      <div className="sea__body dv-body">
        <section className="is-wide dv-case">
          <h2 className="dv-big">What if anyone could ride along?</h2>
          <div className="dv-three">
            <p><b>Anyone can watch.</b> A mother, a tourist or a mayor opens this page and sees the road as the driver sees it.</p>
            <p><b>The bus is shown, never the name.</b> People watch the driving. Who is driving stays between the driver and the company.</p>
            <p><b>Safe driving pays, every three months.</b> The driver has something to be proud of and does not wait a year for it.</p>
          </div>
          <p className="dv-prose is-quiet">This is a proposal. Nobody has agreed to it yet, and no real driver can be watched here.</p>
        </section>
        <Bonus />
        <section>
          <h2>Rules that keep it fair</h2>
          <ul className="dv-list">
            <li><b>Measured, not guessed.</b> The driver sees the same record as the company and can answer it.</li>
            <li><b>Honesty never costs the bonus.</b> Reporting a mistake, a bad brake or a near miss is safe. American experts warn that <a href={GAO}>rewards for few reports may hide accidents</a>.</li>
            <li><b>Being late is not unsafe.</b> No part of the bonus depends on the timetable, so nobody speeds to earn it.</li>
            <li><b>Too tired to drive? Say so.</b> A driver who hands over the wheel keeps the bonus.</li>
          </ul>
        </section>
        {sight && <Speeds fixes={sight.world.head.trip} w={wide} tall={room.tall} />}
        <section>
          <h2>What the trackers can prove today</h2>
          <table className="sea__table dv-table">
            <thead><tr><th scope="col">Question</th><th scope="col">Today</th><th scope="col">What it needs</th></tr></thead>
            <tbody>
              <tr><th scope="row">How fast?</th><td>Once a minute</td><td>Every second, against the limit on that road</td></tr>
              <tr><th scope="row">On its road?</th><td>Yes</td><td>Nothing more</td></tr>
              <tr><th scope="row">Hard braking?</th><td className="is-warn">No</td><td>A motion sensor in the bus</td></tr>
              <tr><th scope="row">Phone or seat belt?</th><td className="is-warn">No</td><td>A camera the drivers agree to</td></tr>
              <tr><th scope="row">Hours at the wheel?</th><td className="is-warn">No</td><td>The company’s shift list</td></tr>
            </tbody>
          </table>
          <p className="dv-prose is-quiet">So today’s record can show a driver was too fast. It cannot yet show that a driver was safe.</p>
        </section>
        <section>
          <h2>Before anyone rides with a real driver</h2>
          <ul className="dv-list">
            <li><b>The drivers agree,</b> in writing, and can change their mind without losing pay.</li>
            <li><b>The bus company agrees.</b> The buses, the shifts and the record are the company’s.</li>
            <li><b>A lawyer checks Thailand’s Personal Data Protection Act.</b> A bus on a known shift can point to a person even without a name.</li>
            <li><b>The public view runs a little late,</b> so nobody can use it to wait for one driver.</li>
          </ul>
        </section>
        <section className="is-wide">
          <h2>What is real here and what is drawn</h2>
          <div className="dv-three">
            <p><b>From maps:</b> the hills, the road and its bends, where buildings stand, the bus stops, traffic lights and crossings.</p>
            <p><b>From one bus:</b> its position and speed about once a minute. Between two readings the movement is filled in.</p>
            <p><b>Drawn by us:</b> trees, shop fronts, signs, power lines, people, other traffic, the inside of the bus, and the light and rain you choose.</p>
          </div>
        </section>
        <footer className="sea__foot">
          <p>Hills: Terrain Tiles on AWS (Mapzen). Roads, buildings and stops: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, by way of Overture Maps, with some buildings from Google and Microsoft. Woods and fields: ESA WorldCover, CC BY 4.0. Drawn with three.js.</p>
          <p><a href={appPath("/governor")}>Road deaths in Phuket</a></p>
        </footer>
      </div>
    </>
  );
}

export function Seat() {
  return <SeaFrame place="seat" title="The driver's seat: a simulated ride from Phuket Airport to Rawai Beach" className="dv">{(room) => <Page {...room} />}</SeaFrame>;
}
