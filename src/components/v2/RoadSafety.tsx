/**
 * Road safety (/governor): foreigners killed and injured on Phuket's roads, one
 * mark for each person killed, from ThaiRSC. What a bus could change is this
 * project's own estimate and says so.
 */
import { MODAL_SHIFT_RATE, RIDERS_PER_INJURY, THAIRSC_2026_FOREIGNERS as ROADS_2026, TOURIST_INJURY_RATE_PER_TRIP } from "../../engine/safetyData";
import { appPath } from "../../lib/paths";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { matrixOf, toKm, toPage, type View } from "../passenger/view";
import { LAND, SOUTH_KM } from "./NowDrawing";
import { PlanNav } from "./PlanNav";
import { SeaFrame, type Room } from "./SeaFrame";
import "./roadSafety.css";

const n0 = (n: number) => n.toLocaleString("en-US");
/** Where each district's marks stand: inside it, clear of the bus roads. Not where anyone died. */
const DISTRICTS: Record<string, { lat: number; lng: number; per: number }> = {
  Thalang: { lat: 8.02, lng: 98.372, per: 5 },
  Kathu: { lat: 7.925, lng: 98.318, per: 1 },
  "Mueang Phuket": { lat: 7.845, lng: 98.352, per: 3 },
};
const listed = ROADS_2026.byNation.reduce((n, r) => n + r.injured, 0);
const riders = Math.round(RIDERS_PER_INJURY / 10) * 10;

function Island({ w, h, turned }: { w: number; h: number; turned: boolean }) {
  // South 37 km by 17 km across, coast to coast, with the sea around it.
  const k = turned ? Math.min(w / (SOUTH_KM + 6), h / 16.5) : Math.min(w / 21, h / (SOUTH_KM + 6));
  const view: View = turned
    ? { turned, k, ox: (w - SOUTH_KM * k) / 2, oy: h / 2 + 5.4 * k }
    : { turned, k, ox: w / 2 - 6 * k, oy: 3.4 * k };
  const m = matrixOf(view);
  const gap = turned ? 25 : 19;
  return (
    <svg className="sd rs-island" width={w} height={h} role="img"
      aria-label={`Phuket by district. ${ROADS_2026.phuket.districts.map((d) => `${d.name}: ${d.deaths} killed, ${n0(d.injured)} injured`).join(". ")}.`}>
      <Terrain matrix={m} land={LAND} />
      <g transform={m}>
        {[...ROADS].map(([id, d]) => <path key={id} d={d} className="sd-road is-casing" />)}
        {[...ROADS].map(([id, d]) => <path key={id} d={d} className={`sd-road ${id === "rawai-airport" ? "" : "is-other"}`} />)}
      </g>
      {ROADS_2026.phuket.districts.map((d) => {
        const at = DISTRICTS[d.name]!;
        const p = toPage(view, toKm(at.lat, at.lng));
        return (
          <g key={d.name}>
            {Array.from({ length: d.deaths }, (_, i) => (
              <circle key={i} className="rs-mark" r={turned ? 8.5 : 6.5} cx={p.x + ((i % at.per) - (at.per - 1) / 2) * gap} cy={p.y + Math.floor(i / at.per) * gap} />
            ))}
            <text className="rs-name" textAnchor="middle" x={p.x} y={p.y - (turned ? 48 : 40)}>{d.name}</text>
            <text textAnchor="middle" x={p.x} y={p.y - (turned ? 24 : 19)}>{d.deaths} killed, {n0(d.injured)} injured</text>
          </g>
        );
      })}
    </svg>
  );
}

function Page({ w, h, tall }: Room) {
  const [a, b, c] = ROADS_2026.byNation;
  return (
    <>
      {!tall && <Island w={w} h={Math.max(420, h - 58 - 222)} turned />}
      <div className="rs-words">
        <span className="sea__figure">{ROADS_2026.phuket.deaths}</span>
        <div>
          <h2 className="sea__h">foreigners killed on Phuket’s roads</h2>
          <p>1 January to 20 May 2026</p>
          <p className="is-quiet">Each mark is one person, placed in the district and not at the spot. <a href="https://www.thairsc.com">ThaiRSC</a></p>
        </div>
        <div>
          <h2 className="sea__h">{n0(ROADS_2026.phuket.injured)} injured</h2>
          <p>{Math.round(ROADS_2026.byVehicle.motorcyclePct / 10)} in 10 injuries involved a motorcycle.</p>
          <p className="is-quiet">Most came from {a!.nation} ({a!.injured}), {b!.nation} ({b!.injured}) and {c!.nation} ({c!.injured}).</p>
        </div>
        <div>
          <h2 className="sea__h">What a bus could change</h2>
          <p>About one injury fewer for every {n0(riders)} riders, by estimate.</p>
          <p className="is-quiet"><a href="#worked-out">How that is worked out</a></p>
        </div>
      </div>
      {tall && <Island w={w} h={Math.round((w / 21) * (SOUTH_KM + 6))} turned={false} />}
      <div className="sea__body">
        <section id="worked-out">
          <h2>How one injury in {n0(riders)} riders is worked out</h2>
          <ul className="rs-list">
            <li><b>{Math.round(MODAL_SHIFT_RATE * 100)} of 100 riders</b> would otherwise have driven a rented motorbike or car.</li>
            <li><b>1 trip in {n0(Math.round(1 / TOURIST_INJURY_RATE_PER_TRIP))}</b> by rented motorbike or car ends with someone hurt: about 6,000 injuries a year over 4.2 million trips.</li>
            <li>Riding the bus is counted as no risk at all, which is a little too kind to the bus.</li>
            <li className="is-quiet">These are this project’s own assumptions, not ThaiRSC’s. Nobody has asked the riders, and no bus counts them yet.</li>
          </ul>
        </section>
        <section>
          <h2>Injured, by nationality</h2>
          <table className="sea__table">
            <thead><tr><th scope="col">From</th><th scope="col" className="is-num">Injured</th><th scope="col" className="is-num">Killed</th></tr></thead>
            <tbody>
              {ROADS_2026.byNation.map((r) => <tr key={r.code}><th scope="row">{r.nation}</th><td className="is-num">{r.injured}</td><td className="is-num">{r.deaths}</td></tr>)}
            </tbody>
          </table>
          <p className="is-quiet rs-note">The list adds up to {n0(listed)} injured. ThaiRSC’s total of {n0(ROADS_2026.phuket.injured)} is higher and the source does not say why.</p>
        </section>
        <div className="sea__foot">
          <p>An independent prototype, not a government page. The figures were read from ThaiRSC’s dashboard on 20 May 2026 and stop there.</p>
          <a href={appPath("/plan")}>Buses to add</a>
        </div>
      </div>
    </>
  );
}

export function RoadSafety() {
  return (
    <SeaFrame place="plan" title="Road safety" className="rs-safe" controls={<PlanNav current="roads" className="sea__seg" />}>
      {(room) => <Page {...room} />}
    </SeaFrame>
  );
}
