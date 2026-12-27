/**
 * The walk to the bus (/study/walk): City Hub's walking map, taken at every
 * Smart Bus stop. First the whole island with each building lit or not, then
 * the ground round one stop, then the subdistricts. Nothing here is modelled
 * demand: it is ground and streets, and the page says what that leaves out.
 */
import { useMemo, useState } from "react";
import { median, oneIn, shareWithin, WALK, WALKS, without, type Minutes, type WalkStop } from "../../engine/walk";
import { appPath } from "../../lib/paths";
import { toKm, toPage } from "../passenger/view";
import { beachesOn, layout } from "./FleetDrawing";
import { SeaFrame, TripsNav, type Room } from "./SeaFrame";
import { WalkLand, WalkRound } from "./WalkDrawing";

const n0 = (n: number) => n.toLocaleString("en");
const LINES: [string, string][] = [["rawai-airport", "Airport line"], ["patong-old-bus-station", "Patong line and the shuttle between the two bus terminals"], ["dragon-line", "Dragon line"]];
const START = "bangla-patong";

export function Walk() {
  const [minutes, setMinutes] = useState<Minutes>(10);
  const [picked, pick] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get("stop");
    return WALK.stops.some((s) => s.id === asked) ? asked! : START;
  });
  const choose = (id: string) => {
    pick(id);
    window.history.replaceState(null, "", `${window.location.pathname}?stop=${id}`);
  };
  const stop = WALK.stops.find((s) => s.id === picked)!;
  return (
    <SeaFrame place="trips" title="The walk to the bus" className="wk" controls={<TripsNav current="walk" />}>
      {(room) => (
        <>
          <Island room={room} minutes={minutes} setMinutes={setMinutes} stop={stop} choose={choose} />
          <Round room={room} stop={stop} choose={choose} />
          <div className="sea__body">
            <Districts minutes={minutes} />
            <details className="sea__more">
              <summary>How these numbers are made</summary>
              <ul>
                <li>The measuring is <a href="https://hub.nonarkara.org">City Hub</a>’s own: a person walks 80 metres a minute along the streets, starting at the corner nearest the stop. Hills, waiting to cross a road and paths nobody has mapped are left out, so a real walk can take longer.</li>
                <li>Streets and buildings are from <a href="https://overturemaps.org">Overture Maps</a>, release {WALK.release}, which includes © OpenStreetMap contributors. {WALK.tracedPct}% of the building outlines were traced by a machine from satellite images. A building is a roof: it may be a house, a hotel or a shed.</li>
                <li>Stops are the {WALK.stops.length} places on the operator’s own map, both sides of the road, with the shuttle between the two bus terminals. Laguna has three buses a day each way. Promthep Cape, also three a day, is not on that map and is not counted.</li>
                <li>Airport Bus 8411, songthaews and the town buses have no stop list to measure. A building shown as far from a Smart Bus stop may be near one of those.</li>
                <li>The share of the circle counts sea and hillside as ground that was not reached. A stop on a beach can never fill its circle.</li>
              </ul>
            </details>
            <footer className="sea__foot">
              <p>Buildings are not riders. This page does not say how many people would come.</p>
              <a href={appPath("/study")}>Four weeks of trips</a>
            </footer>
          </div>
        </>
      )}
    </SeaFrame>
  );
}

function Island({ room, minutes, setMinutes, stop, choose }: { room: Room; minutes: Minutes; setMinutes: (m: Minutes) => void; stop: WalkStop; choose: (id: string) => void }) {
  const { w, h, tall } = room;
  const { view, height, names } = useMemo(() => layout({ w, h, tall }), [w, h, tall]);
  const beaches = useMemo(() => beachesOn(view, tall), [view, tall]);
  const town = toPage(view, toKm(7.8835, 98.3905));
  const share = shareWithin(WALK, minutes);
  const none = without(minutes);
  const words = (
    <div className="wk-say">
      <p className="sea__figure">{Math.round(share * 100)}%</p>
      <div>
        <p><b>of Phuket’s buildings are within {minutes} minutes’ walk of a Smart Bus stop</b></p>
        <p className="is-quiet">{n0(WALK.within[minutes]!)} of {n0(WALK.buildings)}, {oneIn(share)}.{none.length > 0 && ` ${list(none.map((d) => d.name))} have none.`}</p>
      </div>
    </div>
  );
  return (
    <section aria-label="Every building on the island">
      {tall && words}
      {tall && <Pick minutes={minutes} set={setMinutes} />}
      <WalkLand view={view} w={w} h={height} minutes={minutes} picked={stop.id} onPick={choose}>
        {beaches.map((p) => <text key={p.name} className="wk-name" x={tall ? names : p.x} y={tall ? p.y + 6 : names} textAnchor={tall ? "start" : "middle"}>{p.name}</text>)}
        <text className="wk-name" x={tall ? town.x + 18 : town.x + 1.9 * view.k} y={tall ? town.y - 2.6 * view.k : town.y + 5} textAnchor={tall ? "end" : "start"}>Old Town</text>
      </WalkLand>
      <div className="wk-under">
        {!tall && words}
        {!tall && <Pick minutes={minutes} set={setMinutes} />}
      </div>
    </section>
  );
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

const Pick = ({ minutes, set }: { minutes: Minutes; set: (m: Minutes) => void }) => (
  <div className="wk-pick">
    <div className="sea__seg" role="group" aria-label="Length of the walk">
      {WALKS.map((m) => <button key={m} type="button" aria-pressed={m === minutes} onClick={() => set(m)}>{m} minutes</button>)}
    </div>
    <p className="is-quiet"><i className="wk-key is-lit" />near a stop <i className="wk-key" />farther away</p>
  </div>
);

// ── one stop ────────────────────────────────────────────────────────────────
function Round({ room, stop, choose }: { room: Room; stop: WalkStop; choose: (id: string) => void }) {
  const size = room.tall ? Math.min(room.w - 24, 560) : Math.min(660, room.w * 0.46, Math.max(480, room.h - 120));
  const at = WALK.stops.indexOf(stop), step = (by: number) => choose(WALK.stops[(at + by + WALK.stops.length) % WALK.stops.length]!.id);
  return (
    <section className="wk-one" aria-labelledby="wk-one">
      <WalkRound stop={stop} size={size} />
      <div className="wk-about">
        <h2 id="wk-one" className="sea__h">Ten minutes on foot from</h2>
        <div className="wk-choose">
          <select aria-label="Stop" value={stop.id} onChange={(e) => choose(e.target.value)}>
            {LINES.map(([id, name]) => (
              <optgroup key={id} label={name}>
                {WALK.stops.filter((s) => s.lines[0] === id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </optgroup>
            ))}
          </select>
          <button type="button" onClick={() => step(-1)} aria-label="The stop before">‹</button>
          <button type="button" onClick={() => step(1)} aria-label="The next stop">›</button>
        </div>
        <div className="wk-say">
          <p className="sea__figure">{stop.reach}%</p>
          <div>
            <p><b>of the circle is reached</b></p>
            <p className="is-quiet">and {n0(stop.within)} buildings. The rest is sea, hillside, or a longer way round.</p>
          </div>
        </div>
        <Strip stop={stop} choose={choose} width={room.tall ? room.w - 40 : Math.min(620, room.w - size - 130)} />
        <p className="wk-ramp is-quiet"><i /> Bright is near the stop, dark gold is ten minutes away. The outer ring is ten minutes with nothing in the way, the inner one five. North is up.</p>
      </div>
    </section>
  );
}

/** Every stop on one scale, and under it the city centres City Hub measured in the same way. */
function Strip({ stop, choose, width }: { stop: WalkStop; choose: (id: string) => void; width: number }) {
  const X = (v: number) => 4 + ((v - 10) / 70) * (width - 8);
  const mid = median(WALK.stops.map((s) => s.reach)), midCity = median(WALK.cities.map((c) => c.reach));
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), v = 10 + (((e.clientX - box.left) * (width / box.width) - 4) / (width - 8)) * 70;
    choose(WALK.stops.reduce((a, s) => (Math.abs(s.reach - v) < Math.abs(a.reach - v) ? s : a)).id);
  };
  return (
    <figure className="wk-strip">
      <figcaption>The middle one of our {WALK.stops.length} stops reaches {Math.round(mid)}%. The middle one of {WALK.cities.length} city centres measured the same way reaches {Math.round(midCity)}%.</figcaption>
      <svg className="sd" width={width} height="124" role="img" onClick={pick} aria-label={`Share of the circle reached, from 10% to 80%. ${stop.name} is at ${stop.reach}%.`}>
        <text className="is-small" x="0" y="16">Our stops</text>
        <path className="wk-axis" d={`M0 46H${width}M0 92H${width}`} />
        {WALK.stops.map((s) => <path key={s.id} className="wk-tick" d={`M${X(s.reach)} 28V46`} />)}
        <path className="wk-tick is-on" d={`M${X(stop.reach)} 22V52`} />
        <text className="is-small" x="0" y="74">City centres</text>
        {WALK.cities.map((c) => <path key={c.name} className="wk-tick" d={`M${X(c.reach)} 74V92`}><title>{`${c.name}, ${c.reach}%`}</title></path>)}
        {[10, 30, 50, 70].map((v) => <text key={v} className="is-small" x={X(v)} y="114" textAnchor={v === 10 ? "start" : "middle"}>{v}%</text>)}
      </svg>
    </figure>
  );
}

// ── the subdistricts ────────────────────────────────────────────────────────
function Districts({ minutes }: { minutes: Minutes }) {
  const top = Math.max(...WALK.districts.map((d) => d.buildings)), none = without(minutes);
  const far = none.reduce((s, d) => s + d.buildings, 0);
  return (
    <section className="is-wide">
      <h2>{none.length > 0 ? `${n0(far)} buildings stand in subdistricts where no stop is within ${minutes} minutes` : `Every subdistrict has some buildings within ${minutes} minutes of a stop`}</h2>
      <DistrictRows minutes={minutes} top={top} />
    </section>
  );
}

export function DistrictRows({ minutes, top }: { minutes: number; top: number }) {
  return (
    <ul className="wk-rows">
      {WALK.districts.map((d) => (
        <li key={d.name} className={d.within[minutes] ? undefined : "is-none"}>
          <span>{d.name}</span>
          <span className="wk-bar" aria-hidden="true"><i style={{ width: `${(d.buildings / top) * 100}%` }}><b style={{ width: `${shareWithin(d, minutes) * 100}%` }} /></i></span>
          <span>{d.within[minutes] ? `${n0(d.within[minutes]!)} of ${n0(d.buildings)}` : `none of ${n0(d.buildings)}`}</span>
        </li>
      ))}
    </ul>
  );
}
