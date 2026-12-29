/** Phuket: what a visitor pays, who runs what, who has to agree, and the island they all share. */
import { useState } from "react";
import { rideMinutes } from "../ticket/trip";
import { BUS, LAND, Choose, Sheet, useWidth, type Source } from "../ticket/parts";
import { ROADS, Terrain } from "../../passenger/IslandMap";
import { matrixOf, toKm, toPage, type View } from "../../passenger/view";
import { LINES } from "../../v2/fleetRows";
import { WalkLand } from "../../v2/WalkDrawing";
import { oneIn, shareWithin, WALK, WALKS, without, type Minutes } from "../../../engine/walk";

const PATONG = 9;
const RIDES: { id: string; name: string; note: string; low: number; high: number }[] = [
  { id: "bus", name: "Airport bus", note: "Each person pays", low: 100, high: 100 },
  { id: "bolt", name: "Bolt", note: "Cannot pick up inside the terminal", low: 360, high: 480 },
  { id: "grab", name: "Grab", note: "May pick up inside the terminal", low: 450, high: 600 },
  { id: "counter", name: "Airport taxi counter", note: "A fixed price", low: 650, high: 650 },
  { id: "tout", name: "Drivers waiting outside", note: "Whatever you agree", low: 800, high: 1200 },
];
const TOP = 1200;
const FARES: Source[] = [
  ["Fares from the airport to Patong", "https://phuketexpatguide.com/blog/phuket-grab-taxi-guide/", "Phuket Expat Guide, prices tried in May 2026"],
  ["The bus timetable", "https://phuketsmartbus.com/timetable", "Phuket Smart Bus"],
];

function Fares() {
  const [n, setN] = useState(2);
  const grab = RIDES.find((r) => r.id === "grab")!;
  const ride = rideMinutes(PATONG);
  const who = ["One person saves", "Two people save", "Three people save", "Four people save"][n - 1];
  return (
    <Sheet first id="fares" title={`${who} ฿${grab.low - 100 * n} to ฿${grab.high - 100 * n} by taking the bus to Patong.`} from={FARES}
      stub={<>
        <h3>What the bus costs instead</h3>
        <p>Time. The ride to Patong takes {Math.floor(ride / 60)} h {ride % 60} min by the timetable, because it calls at every beach on the way. A car drives straight there.</p>
      </>}>
      <Choose legend="People travelling together" value={n} set={setN} options={[[1, "1"], [2, "2"], [3, "3"], [4, "4"]]} />
      <ul className="tkt-fares">
        {RIDES.map((r) => {
          const by = r.id === "bus" ? n : 1;
          const [low, high] = [r.low * by, r.high * by];
          return (
            <li key={r.id} className={r.id === "bus" ? "is-bus" : undefined}>
              <span><b>{r.name}</b>{r.note}</span>
              <span className="tkt-fares__bar" aria-hidden="true">
                <i style={{ width: `${(low / TOP) * 100}%` }} />
                {high > low && <i className="is-up-to" style={{ width: `${((high - low) / TOP) * 100}%` }} />}
              </span>
              <strong>{low === high ? `฿${low}` : `฿${low} to ฿${high.toLocaleString("en")}`}</strong>
            </li>
          );
        })}
      </ul>
      <p className="tkt-key">The solid part is the lowest price and the outline runs to the highest. Phuket has no metered taxis.</p>
    </Sheet>
  );
}

/* ── Who runs the buses ───────────────────────────────────────────────── */

const RUNNERS: { id: string; road?: string; name: string; where: string; fare: string; airport: boolean; beaches: boolean; note: string }[] = [
  { id: "airport", road: "rawai-airport", name: "Airport line", where: "Airport, west coast beaches, Rawai", fare: "฿100", airport: true, beaches: true, note: "The only bus that goes from the airport to the beaches. Phuket Smart Bus runs it, and it is the line this research is about." },
  { id: "patong", road: "patong-old-bus-station", name: "Patong line", where: "Patong to Phuket Old Town", fare: "฿50", airport: false, beaches: true, note: "Phuket Smart Bus runs it over the hill between the biggest beach and the town. It opened in October 2024." },
  { id: "dragon", road: "dragon-line", name: "Dragon line", where: "A loop through Phuket Old Town", fare: "Free", airport: false, beaches: false, note: "Small electric buses round the old town, every 30 minutes from 07:00 to 19:00. The province counted about 230 riders a day in 2024." },
  { id: "orange", name: "Orange line, 8411", where: "Airport to Phuket Town", fare: "฿85 to ฿100", airport: true, beaches: false, note: "A government service every 60 to 90 minutes from 08:00 to 21:00. It takes 80 minutes and does not go to Patong, Kata, Karon or Rawai." },
  { id: "mahanakorn", name: "Phuket Mahanakorn", where: "Phuket Town", fare: "฿15 to ฿30", airport: false, beaches: false, note: "The older town buses, mostly used by residents. They do not reach the airport." },
  { id: "songthaew", name: "Songthaew", where: "Town to each beach", fare: "฿30 to ฿50", airport: false, beaches: true, note: "Open trucks with benches. Cheap, with no airport service, no fixed timetable and little information in English." },
];
const SPAN = LINES.flatMap((l) => l.poly.map((p) => toKm(p[0]!, p[1]!)));
const [X0, X1, Y0, Y1] = [Math.min(...SPAN.map((p) => p.x)), Math.max(...SPAN.map((p) => p.x)), Math.min(...SPAN.map((p) => p.y)), Math.max(...SPAN.map((p) => p.y))];
const PLACES: [string, number, number, "start" | "middle" | "end", number, number][] = [
  ["Airport", 8.1, 98.3065, "start", 0, 34], ["Patong", 7.8965, 98.296, "middle", 0, 38], ["Old Town", 7.884, 98.3975, "end", -18, 4], ["Rawai", 7.7805, 98.328, "end", 0, 38],
];

function Runners() {
  const [pick, setPick] = useState("airport");
  const [el, w] = useWidth<HTMLDivElement>();
  const on = RUNNERS.find((r) => r.id === pick)!;
  const pad = w < 700 ? 24 : 40;
  const k = (w - pad * 2) / (X1 - X0);
  const view: View = { turned: true, k, ox: pad - X0 * k, oy: 24 - Y0 * k };
  const h = Math.round((Y1 - Y0) * k + 74);
  return (
    <Sheet id="bus-systems" title="One bus goes from the airport to the beaches." from={[
      ["Phuket Smart Bus timetable", "https://phuketsmartbus.com/timetable"],
      ["Phuket Highlights 2024", "https://www.phuket.go.th/webpk/file_data/hilight/hilight2567.pdf", "Province of Phuket, in Thai: the Dragon line’s riders"],
      ["Orange line reporting", "https://thethaiger.com/", "The Thaiger: route, fare and hours"],
    ]} stub={<><h3>{on.name}</h3><p>{on.note}</p></>}>
      <div className="tkt-island is-still" ref={el} style={{ height: w ? h : undefined }}>
        {w > 0 && <svg width={w} height={h} role="img" aria-label="Phuket with north on the left and the three Phuket Smart Bus lines">
          <Terrain matrix={matrixOf(view)} land={LAND} />
          <g transform={matrixOf(view)}>
            {LINES.map((l) => <path key={l.routeId} d={ROADS.get(l.routeId)} className={`tkt-island__road ${l.routeId === on.road ? "is-ride" : "is-other"}`} />)}
          </g>
          {PLACES.map(([name, lat, lng, anchor, dx, dy]) => {
            const p = toPage(view, toKm(lat, lng));
            return <text key={name} x={p.x + dx} y={p.y + dy} textAnchor={anchor}>{name}</text>;
          })}
        </svg>}
      </div>
      <table className="tkt-table is-pick">
        <thead><tr><th scope="col">Service</th><th scope="col">Runs between</th><th scope="col">Fare</th><th scope="col">Airport</th><th scope="col">Beaches</th></tr></thead>
        <tbody>
          {RUNNERS.map((r) => (
            <tr key={r.id} className={r.id === pick ? "is-on" : undefined} onClick={() => setPick(r.id)}>
              <th scope="row"><button type="button" aria-pressed={r.id === pick} onClick={() => setPick(r.id)}>{r.name}</button></th>
              <td>{r.where}</td><td>{r.fare}</td><td data-as="Airport">{r.airport ? "Yes" : "No"}</td><td data-as="Beaches">{r.beaches ? "Yes" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Sheet>
  );
}

/* ── The walk to a stop ───────────────────────────────────────────────── */

const EAST_KM = -14.9;
const WEST_KM = 0.9;
const NAMES: [name: string, lat: number, lng: number, beside: number][] = [["Airport", 8.1085, 98.3067, 14], ["Rawai", 7.7747, 98.3215, 26], ["Old Town", 7.8835, 98.3905, -34]];
/** City Hub's walking map, taken at every stop: the same drawing as /study/walk on the bus site. */
function WalkToStop() {
  const [minutes, setMinutes] = useState<Minutes>(10);
  const [picked, pick] = useState("bangla-patong");
  const [el, w] = useWidth<HTMLDivElement>();
  const tall = w > 0 && w < 700;
  const k = tall ? w / (WEST_KM - EAST_KM) : w / 39.6;
  const view: View = tall ? { turned: false, k, ox: w + EAST_KM * k, oy: 1.4 * k } : { turned: true, k, ox: 1.2 * k, oy: -EAST_KM * k };
  const h = Math.round(tall ? 39.6 * k : (WEST_KM - EAST_KM) * k);
  const share = shareWithin(WALK, minutes), none = without(minutes);
  const says = oneIn(share);
  return (
    <Sheet id="walk" title={`${says[0]!.toUpperCase()}${says.slice(1)} on Phuket is within ${minutes} minutes’ walk of a Smart Bus stop.`} from={[
      ["City Hub", "https://hub.nonarkara.org", "The measuring: 80 metres a minute along the streets from each stop"],
      [`Overture Maps, ${WALK.release}`, "https://overturemaps.org", `Streets and buildings, with © OpenStreetMap contributors. ${WALK.tracedPct}% of the outlines were traced by a machine from satellite images`],
      ["The operator’s stop map", "https://phuketsmartbus.com", `${WALK.stops.length} places on three lines. Other buses have no stop list to measure`],
    ]} stub={<>
      <h3>What it leaves out</h3>
      <p>Hills, waiting to cross, and paths nobody has mapped. A building is a roof and not a rider, so this does not say how many people would come.</p>
      <p><a className="tkt-link" href={`${BUS}study/walk`}>See the ground round each stop</a></p>
    </>}>
      <Choose legend="Length of the walk, in minutes" value={minutes} set={setMinutes} options={WALKS.map((m) => [m, String(m)] as const)} />
      <div className="tkt-island is-still" ref={el} style={{ height: w ? h : undefined }}>
        {w > 0 && <WalkLand view={view} w={w} h={h} minutes={minutes} picked={picked} onPick={pick} land={LAND}>
          {NAMES.map(([name, lat, lng, dx]) => { const p = toPage(view, toKm(lat, lng)); return <text key={name} x={p.x + (tall ? dx : 0)} y={p.y + (tall ? 6 : 30)} textAnchor={!tall ? "middle" : dx < 0 ? "end" : "start"}>{name}</text>; })}
        </WalkLand>}
      </div>
      <p className="tkt-key">Every building on the island. Yellow is near a stop, white is farther away. {tall ? "North is up." : "North is on the left."}</p>
      {none.length > 0 && <p className="tkt-lead">{none.map((d) => d.name).join(", ")}: {none.reduce((s, d) => s + d.buildings, 0).toLocaleString("en")} buildings, and not one is that near.</p>}
    </Sheet>
  );
}

/* ── Who has to agree ─────────────────────────────────────────────────── */

const SAY: [who: string, can: string, cannot: string][] = [
  ["Department of Land Transport", "License a route and the company that runs it", "Move quickly: a new route can take months and has to show a public need"],
  ["Office of Transport Policy and Planning", "Set national policy and support a way to pay for clean buses", "Pay for them: its 2017 study is advice, not a budget"],
  ["Land traffic commission", "Bring agencies together over traffic and stopping places", "Issue a route licence"],
  ["Governor of Phuket", "Call everyone into one room", "Overrule a national route licence"],
  ["Provincial Administration Organization", "Build stops and shelters", "Approve a route or a fare"],
  ["Hotel associations", "Tell guests that the bus exists, and argue for a stop at the door", "Put one there: buses may not stop directly at major hotels"],
];
const Permission = () => (
  <Sheet id="permission" title="Everyone can help, and only Bangkok can license a route." from={[
    ["Department of Land Transport", "https://www.dlt.go.th/", "Route and operator licences"],
    ["OTP funding study", "https://www.otp.go.th/uploads/tiny_uploads/ProjectOTP/2560/Project17/4-DevelopmentofaFundingMechanism.pdf", "2017, in Thai"],
    ["The toolkit document", "#toolkit-document", "Hotel stops, page 4"],
  ]}>
    <table className="tkt-table">
      <thead><tr><th scope="col">Who</th><th scope="col">Can</th><th scope="col">Cannot</th></tr></thead>
      <tbody>{SAY.map(([who, can, cannot]) => <tr key={who}><th scope="row">{who}</th><td data-as="Can">{can}</td><td data-as="Cannot">{cannot}</td></tr>)}</tbody>
    </table>
  </Sheet>
);

/* ── Years and months ─────────────────────────────────────────────────── */

type Bar = { key: string; name: string; value: number; says: string; strong?: boolean };
/** Upright bars, one of which is always read out. A bar is a button, so it works by touch and by keyboard. */
function Bars({ bars, pick, set, line, label }: { bars: Bar[]; pick: string; set: (k: string) => void; line?: { at: number; says: string; left?: string }; label: string }) {
  const top = Math.max(...bars.map((b) => b.value)) * 1.08;
  return (
    <div className="tkt-bars" role="group" aria-label={label}>
      {line && <p className="tkt-bars__line" style={{ bottom: `calc(34px + (100% - 34px) * ${line.at / top})` }}><span style={{ left: line.left }}>{line.says}</span></p>}
      {bars.map((b) => (
        <button key={b.key} type="button" className={b.strong ? "is-strong" : undefined} aria-pressed={b.key === pick} aria-label={`${b.key}: ${b.says}`} onClick={() => set(b.key)} onMouseEnter={() => set(b.key)}>
          <span className="tkt-bars__room"><i style={{ height: `${(b.value / top) * 100}%` }}><b>{b.key === pick ? b.says : ""}</b></i></span>
          {b.name}
        </button>
      ))}
    </div>
  );
}

const PASSENGERS: [number, number][] = [[2015, 12.9], [2016, 15.1], [2017, 16.9], [2018, 18.2], [2019, 18.1], [2020, 5.4], [2021, 1.8], [2022, 7.8], [2023, 14.0], [2024, 17.2], [2025, 17.5]];
const BUILT_FOR = 12.5;

function Airport() {
  const [pick, set] = useState("2025");
  const m = PASSENGERS.find(([y]) => String(y) === pick)![1];
  const over = Math.round((m / BUILT_FOR - 1) * 100);
  return (
    <Sheet id="airport" title={over > 0 ? `In ${pick} the airport handled ${over}% more passengers than it was built for.` : `In ${pick} the airport had room to spare.`} from={[
      ["Airports of Thailand, Air Traffic Report 2025", "https://www.airportthai.co.th/", "17,474,051 passengers, 106,585 flights"],
      ["Earlier years", "https://en.wikipedia.org/wiki/Phuket_International_Airport", "Collected from the airport’s annual figures"],
    ]} stub={<><h3>Why it matters here</h3><p>Of 2025’s passengers, 10.8 million were on international flights. Arriving and leaving passengers are both counted, so about half of any year’s figure walks out to the kerb.</p></>}>
      <Bars label="Passengers a year" pick={pick} set={set} line={{ at: BUILT_FOR, says: "Built for 12.5 million", left: "47%" }}
        bars={PASSENGERS.map(([y, v]) => ({ key: String(y), name: String(y).slice(2).replace(/^/, "’"), value: v, says: `${v.toFixed(1)} million`, strong: v > BUILT_FOR }))} />
    </Sheet>
  );
}

const RAIN: [string, string, number][] = [["January", "Jan", 35], ["February", "Feb", 30], ["March", "Mar", 60], ["April", "Apr", 120], ["May", "May", 237], ["June", "Jun", 249], ["July", "Jul", 240], ["August", "Aug", 309], ["September", "Sep", 350], ["October", "Oct", 336], ["November", "Nov", 175], ["December", "Dec", 60]];

function Rain() {
  const [pick, set] = useState("September");
  return (
    <Sheet id="rain" title="From May to October, a stop without a roof is a reason not to ride." from={[
      ["Phuket’s monthly rain", "https://www.thephuketnews.com/phuket-rainfall-hits-records-98341.php", "Thirty-year averages, Thai Meteorological Department, reported by The Phuket News"],
      ["The June 2024 flood", "https://www.thaiwater.net/uploads/contents/current/2024/summary.html", "ThaiWater, in Thai"],
    ]} stub={<><h3>One night in June 2024</h3><p>320 mm fell at Bang Niew Dam in four hours. That is more than an average June. Kathu and Thalang were declared disaster areas.</p></>}>
      <Bars label="Average rain by month" pick={pick} set={set} bars={RAIN.map(([key, name, v]) => ({ key, name, value: v, says: `${v} mm`, strong: v > 200 }))} />
    </Sheet>
  );
}

const Roads = () => (
  <Sheet id="roads" title="Of every 100 people killed on Thailand’s roads, 84 were on a motorcycle." from={[
    ["WHO Thailand, road safety", "https://www.who.int/thailand/our-work/road-safety", "83.8% of deaths; 25.4 deaths for every 100,000 people in 2021"],
    ["Phuket’s own year", "https://thethaiger.com/news/phuket/phuket-records-four-road-deaths-new-year-seven-days-of-danger", "114 deaths and 27,502 injuries in 2025"],
  ]} stub={<><h3>What this means for a visitor</h3><p>Where no bus is on the map, a rented motorcycle is the cheapest way to move. In 2025, 114 people died on Phuket’s roads.</p></>}>
    <div className="tkt-hundred" role="img" aria-label="One hundred figures, 84 of them on motorcycles">
      {Array.from({ length: 100 }, (_, i) => <svg key={i} viewBox="0 0 40 34" className={i < 84 ? "is-moto" : undefined}>
        {i < 84
          ? <><circle cx="8" cy="26" r="6" /><circle cx="32" cy="26" r="6" /><path d="M8 26l8-10h10l6 10M16 16l-2-4M26 16l3-6h4" /><circle className="is-head" cx="19" cy="4.5" r="4" /><path d="M19 9l-2 8 6 3" /></>
          : <><circle className="is-head" cx="20" cy="5.5" r="4.5" /><path d="M20 11v11M13 15l7-3 7 3M14 33l6-11 6 11" /></>}
      </svg>)}
    </div>
  </Sheet>
);

const THEN: [string, string][] = [
  ["1785", "Thalang holds off a Burmese siege. The two sisters who led the defence still stand on the roundabout south of the airport."],
  ["1827", "Phuket Town grows around tin. Its narrow shophouse streets are the ones the Dragon line now loops through."],
  ["1967", "Sarasin Bridge gives the island its first road to the mainland."],
  ["2004", "The tsunami kills 279 people in Phuket and leaves 620 missing. The west coast is rebuilt for visitors."],
  ["2024", "The Patong bus begins in October, months after floods close roads in Kathu and Thalang."],
];
const Then = () => (
  <Sheet id="island-history" title="The roads were laid for tin, and the visitors came later." from={[
    ["History of Phuket", "https://web.archive.org/web/20260713162030/https://www.visitphuket.org/about-phuket/history/", "Province of Phuket, saved copy of July 2026"],
    ["Tsunami count", "https://old.un.or.th/pdf/ddpm_tsunami.pdf", "Thailand’s disaster department, March 2005"],
    ["The toolkit document", "#toolkit-document", "The Patong bus, page 20"],
  ]}>
    <ol className="tkt-then">{THEN.map(([y, what]) => <li key={y}><b>{y}</b><p>{what}</p></li>)}</ol>
  </Sheet>
);

export function Phuket() {
  return <><Fares /><Runners /><WalkToStop /><Permission /><Airport /><Rain /><Roads /><Then /></>;
}
