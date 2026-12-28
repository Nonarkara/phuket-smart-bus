/**
 * /opsim/case: the case for electric buses that a funder can test.
 * The first screen puts a share of all landing passengers on straight buses to
 * Patong and the Old Town, and promises that the next bus is just 8 minutes
 * away. Under it: whether riders would come for that, four sizes side by side,
 * the cash that repays the loan and the gains to the country as two separate
 * sums, who could lend and who could own it, what the real buses already show,
 * what can go wrong, and every assumption.
 */
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { ADB_HURDLE_PCT, CARBON_USD, CASES, gainsOf, HIGHWAY_2024, HIGHWAY_KM, HOUR_BAHT, isNight, LAST_LEG_BAHT, LIFE_BAHT, LONGER_MIN, rowOf, shocksOf, taxiCost, type Row } from "../../engine/bankCase";
import { ARRIVALS, BACK_FULL, BAHT_PER_USD, BATTERY_USD_PER_KWH, batteryBaht, bonusRows, clockOf, concession, DAY, DEFAULT_CHOICES, DRIVER_DAYS, everyone, FIRST_BUS, FUNDERS, kerbOf, KINDS, LAST_BUS, likelyShare, LOADING_MIN, PAY_3_MONTHS, ROAD, SERVICE_ELASTICITY, shareToPay, TIME_ELASTICITY, TODAY, type Choices, type Everyone, type Funder, type Kind } from "../../engine/everyone";
import { RESALE, stepsOf, termRows, versus, type Side } from "../../engine/electric";
import { AOT_YEAR, CURVE, DEFAULTS, FLEET_TODAY, planOf } from "../../engine/fleetInvest";
import { ASSUMED } from "../../engine/tripCost";
import { TURNAROUND_MIN } from "../../engine/demandSupplyEngine";
import { AIRPORT_PUBLISHED } from "../../engine/publishedRunning";
import { appPath } from "../../lib/paths";
import { AnswerChart, chartSides, ElectricChart, EveryoneDay, EveryoneIsland, hhmm } from "./OpsimCaseDrawing";
import { SeaFrame, type Room } from "./SeaFrame";
import "@fontsource/kanit/thai-500.css";
import "./opsim.css";

const dateOf = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const about = (n: number) => n0(n >= 10_000 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10);
const m0 = (n: number) => (Math.abs(n) < 9.5e6 ? (Math.abs(n) / 1e6).toFixed(1) : n0(Math.abs(n) / 1e6));
const signed = (n: number) => `${n < 0 ? "−" : ""}${m0(n)}`;
const million = (n: number) => `${n < 0 ? "−" : ""}฿${m0(n)} million`;
const yearsTo = (d: Everyone) => (d.profit.month === null ? null : (d.profit.month / 12).toFixed(1));
/** Minutes end to end on today’s Smart Bus road, by the timetable. */
const RAWAI = AIRPORT_PUBLISHED;
const KIND_NAMES: Record<Kind, string> = { coach: "coaches", small: "small buses" };

function Lever({ id, label, shown, value, min, max, step, onChange }: { id: string; label: string; shown: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void }) {
  return (
    <label className="os-slider" htmlFor={id}>
      <span>{label} <b>{shown}</b></span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Page({ w, h, tall }: Room) {
  const [c, setC] = useState<Choices>(DEFAULT_CHOICES);
  const set = (change: Partial<Choices>) => setC((old) => ({ ...old, ...change }));
  const slow = useDeferredValue(c);
  const day = useMemo(() => everyone(slow), [slow]);
  const arriving = useMemo(() => ARRIVALS[slow.filled ? "filled" : "listed"].map((n) => n * slow.share), [slow]);
  const [picked, setPicked] = useState<number | null>(null);
  const minute = picked ?? day.peak.minute;
  const all = slow.share === 1;
  const gutter = tall ? 20 : 28;
  const side = w < 1200 ? 220 : 262;
  const bandH = Math.round(Math.max(300, Math.min(420, h * 0.42)));

  const start = (
    <section className="os-end" aria-label="The passengers">
      <span className="sea__figure">{about(day.riders)}</span>
      <p><b>{all ? "passengers land on an average day" : "of the passengers who land take the bus"}</b></p>
      <p className="is-quiet">{all ? "Here they all take a bus. The outer limit, not a forecast." : `${Math.round(slow.share * 100)}% of an average day’s landings, and ${slow.back === 1 ? "as many" : about(day.goingBack)} going back`}</p>
    </section>
  );
  const finish = (
    <section className="os-end" aria-label="The buses">
      <span className="sea__figure">{n0(day.fleet)}</span>
      <p><b>{KIND_NAMES[slow.kind]}, by estimate. “The next bus is just {slow.headway} minutes.”</b></p>
      <p className="is-quiet">A promise for a new service. Today’s line has one every {TODAY.headway}.</p>
    </section>
  );
  const island = (iw: number, ih: number, left: number, right: number) => <EveryoneIsland day={day} minute={minute} width={iw} height={ih} left={left} right={right} tall={tall} />;
  const chart = (cw: number, ch: number) => {
    const at = chartSides(cw);
    return (
      <div className="os-chart">
        <EveryoneDay day={day} arriving={arriving} minute={minute} width={cw} height={ch} onPick={setPicked} />
        <input className="oe-time" type="range" min={0} max={DAY - 5} step={5} value={minute} aria-label="Time of day" aria-valuetext={`${hhmm(clockOf(minute))}, ${day.busy[minute]} buses out`}
          style={{ margin: `0 -8px 0 ${at.left - 8}px`, width: at.right - at.left + 16 }} onChange={(e) => setPicked(Number(e.target.value))} />
        <p className="os-key">
          <span><i className="is-fares" />people coming out, each half hour</span>
          <span><i className="is-missed" />the same, when no Smart Bus runs</span>
          <span><i className="is-busy" />buses out at once</span>
        </p>
      </div>
    );
  };
  const levers = (
    <div className="oe-levers">
      <div className="os-choice">
        <span id="oe-case">Size</span>
        <div className="sea__seg" role="group" aria-labelledby="oe-case">
          {CASES.map((k) => <button key={k.id} type="button" aria-pressed={c.share === k.share} onClick={() => set({ share: k.share })}>{k.name}</button>)}
        </div>
      </div>
      <div className="os-choice">
        <span id="oe-kind">Carried by</span>
        <div className="sea__seg" role="group" aria-labelledby="oe-kind">
          {(["coach", "small"] as const).map((k) => <button key={k} type="button" aria-pressed={c.kind === k} onClick={() => set({ kind: k })}>{KINDS[k].seats} seats</button>)}
        </div>
      </div>
      <Lever id="oe-headway" label="A bus every" shown={`${c.headway} min`} value={c.headway} min={5} max={30} step={1} onChange={(headway) => set({ headway })} />
      <Lever id="oe-share" label="Take the bus" shown={`${Math.round(c.share * 100)}%`} value={Math.round(c.share * 100)} min={1} max={100} step={1} onChange={(v) => set({ share: v / 100 })} />
      <Lever id="oe-patong" label="Go to Patong" shown={`${Math.round(c.patong * 100)}%`} value={Math.round(c.patong * 100)} min={0} max={100} step={1} onChange={(v) => set({ patong: v / 100 })} />
      <Lever id="oe-fare" label="Fare" shown={`฿${c.fare}`} value={c.fare} min={40} max={300} step={5} onChange={(fare) => set({ fare })} />
      <Lever id="oe-back" label="Ride back, of those" shown={`${Math.round(c.back * 100)}%`} value={Math.round(c.back * 100)} min={0} max={100} step={5} onChange={(v) => set({ back: v / 100 })} />
    </div>
  );

  return (
    <>
      {tall ? (
        <div className="os-top is-tall">
          <div className="os-ends">{start}{finish}</div>
          <div className="os-road-of">{island(w, Math.round((w / 21) * 27.5) + 34, 0, 0)}</div>
          {chart(w - gutter * 2, 380)}
          {levers}
        </div>
      ) : (
        <div className="os-top">
          <div className="oe-band">
            {island(w, bandH, side + 60, side + 10)}
            {start}
            {finish}
          </div>
          <div className="oe-row">
            {chart(w - gutter * 2 - 380 - 48, Math.round(Math.max(290, Math.min(400, h - 58 - bandH - 100))))}
            {levers}
          </div>
        </div>
      )}
      <Facts day={day} />
      <div className="sea__body">
        <Answer c={slow} width={tall ? w - gutter * 2 : Math.min(760, Math.round((w - gutter * 2) * 0.56))} />
        <Electric c={slow} chosen={c.electric} fleet={day} set={set} width={tall ? w - gutter * 2 : Math.min(620, Math.round((w - gutter * 2) * 0.46))} />
        <FourSizes c={slow} />
        <Cash day={day} />
        <Terms c={slow} />
        <Grow c={slow} />
        <Bonus c={slow} chosen={c.bonus} day={day} set={set} />
        <TwoKinds c={slow} />
        <Funders c={slow} set={set} />
        <Owners day={day} />
        <Country day={day} />
        <RealBuses />
        <Wrong c={slow} />
        <Roads day={day} />
        <Unpriced />
        <Carbon day={day} />
        <Wanted />
        <Night day={day} />
        <Basis c={c} set={set} />
        <div className="sea__foot"><p>Everything here is by estimate, in today’s prices, and neither direct bus exists today.</p><a href={appPath("/opsim")}>Add a few buses to today’s line instead</a></div>
      </div>
    </>
  );
}

/** A figure against another, in percent: "+80%", "−29%". */
const against = (a: number, b: number) => { const p = Math.round((a / b - 1) * 100); return p === 0 ? "the same" : `${p > 0 ? "+" : "−"}${Math.abs(p)}%`; };
const inWords = (a: number, b: number) => `${Math.abs(Math.round((a / b - 1) * 100))}% ${a > b ? "more" : "less"}`;

function Facts({ day }: { day: Everyone }) {
  const year = day.money.years[0]!;
  const busiest = Math.max(...Array.from({ length: 24 }, (_, i) => day.trips.filter((t) => t.leaves >= i * 60 && t.leaves < i * 60 + 60).length));
  const v = useMemo(() => versus(day.choices), [day]);
  const facts: [string, string, string, boolean][] = [
    ["Buses leaving the airport", `${n0(day.trips.length)} a day`, `${busiest} in the busiest hour. The timetable has 30 a day`, false],
    ["To buy them", million(day.money.capital), "with the spares", false],
    ["Electric against diesel", `${inWords(v.electric.perKm, v.diesel.perKm)} a km`, `${inWords(v.electric.price, v.diesel.price)} to buy, ${inWords(v.electric.kg, v.diesel.kg)} CO₂. ${v.evenYears === null ? "Never ahead" : `Ahead after ${v.evenYears.toFixed(1)} years`}`, false],
    ["Fares a year", million(year.fares), `${million(year.running)} to run them${day.choices.bonus ? ", safety bonus included" : ""}, before the loan`, year.fares < year.running],
    ["In profit", day.profit.month === null ? "never" : `after ${yearsTo(day)} years`, `with a loan for ${FUNDERS[day.choices.funder].loanShare}% of the price at ${FUNDERS[day.choices.funder].loanPct}% a year`, day.profit.month === null],
  ];
  return (
    <dl className="os-facts oe-facts" aria-live="polite">
      {facts.map(([name, value, note, bad]) => <div key={name}><dt>{name}</dt><dd className={bad ? "is-warn" : undefined}>{value}</dd><dd className="is-quiet">{note}</dd></div>)}
    </dl>
  );
}

const CAAT = "https://www.caat.or.th/wp-content/uploads/2026/07/HKT_NAC_W26_Rev.02.pdf";

function Night({ day }: { day: Everyone }) {
  const from = ARRIVALS[day.choices.filled ? "filled" : "listed"];
  const between = (a: number, b: number) => from.reduce((sum, n, m) => sum + (clockOf(m) >= a && clockOf(m) < b ? n : 0), 0);
  const late = between(LAST_BUS + 1, DAY) + between(0, 180);
  const early = between(180, FIRST_BUS);
  const night = day.trips.filter((t) => isNight(t.leaves)).length;
  return (
    <section>
      <h2>Do planes land when no bus runs? Yes</h2>
      <p className="os-prose">About <b>{about(late)} people</b> come out after the last Smart Bus at {hhmm(LAST_BUS)}, most of them before 02:00. About <b>{about(early)}</b> more come out in the morning before the first one at {hhmm(FIRST_BUS)}. That is {Math.round(((late + early) / from.reduce((a, n) => a + n, 0)) * 100)} of every 100 who land.</p>
      <p className="os-prose">Between 02:00 and 05:00 the flight list has no landings. Here the bus also runs then: {night} of the {n0(day.trips.length)} departures are outside today’s hours.</p>
      <p className="os-prose is-quiet">The airport is open 24 hours and takes up to 12 landings an hour, but its runway closes from about 01:15 to 06:30 on listed nights this winter (<a href={CAAT}>Civil Aviation Authority, winter 2026</a>).</p>
    </section>
  );
}

const CAA = "https://www.caa.co.uk/media/b0lndna5/t06_2024.pdf";
const BRISTOL = "https://www.bristolairport.co.uk/media/kbjlosmq/bristol-airport-asas-2023-final.pdf";
const TDRI_BUS = "https://tdri.or.th/2026/09/electric-bus-local-transport/";
const ADB_GUIDE = "https://www.adb.org/sites/default/files/institutional-document/32256/economic-analysis-projects.pdf";
const DOH = "https://bhs.doh.go.th/wp-content/uploads/2026/05/report_accident_2567.pdf";
const TDRI = "https://www.prachachat.net/?p=21351";
const NEWS = "https://www.thephuketnews.com";

function FourSizes({ c }: { c: Choices }) {
  const rows = useMemo(() => CASES.map((k) => ({ ...k, ...rowOf({ ...c, share: k.share }) })), [c]);
  const line = (name: string, cell: (r: Row) => ReactNode) => <tr key={name}><th scope="row">{name}</th>{rows.map((r) => <td key={r.id} className="is-num">{cell(r)}</td>)}</tr>;
  const head = (words: string) => <tr key={words} className="oe-part"><th scope="rowgroup" colSpan={5}>{words}</th></tr>;
  const bad = (words: string) => <span className="is-warn">{words}</span>;
  const pct = (n: number | null, floor: number) => (n === null ? bad("none") : n < floor ? bad(`${n.toFixed(0)}%`) : `${n.toFixed(0)}%`);
  return (
    <section className="is-wide">
      <h2>The same buses at four sizes</h2>
      <p className="os-prose">Not everyone takes a bus. Low is what this site’s model says people choose today. Middle is Stansted, where 16 in 100 come by bus or coach (<a href={CAA}>2024</a>). High is Bristol, almost 20 in 100 (<a href={BRISTOL}>2019</a>). Everyone is the outer limit.</p>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="Four sizes side by side">
        <table className="sea__table oe-sizes">
          <thead><tr><th scope="col">By estimate</th>{rows.map((r) => <th key={r.id} scope="col" className="is-num">{r.name}, {Math.round(r.share * 100)}%</th>)}</tr></thead>
          <tbody>
            {head("The buses")}
            {line("Riders a day", (r) => about(r.day.riders))}
            {line("Buses to buy", (r) => n0(r.day.fleet))}
            {line("Price with chargers, ฿ million", (r) => m0(r.day.money.capital))}
            {head("Cash: what repays the loan")}
            {line("Fares a year, ฿ million", (r) => m0(r.day.money.years.at(-1)!.fares))}
            {line("Driving, repairs and battery a year, ฿ million", (r) => m0(r.day.money.years.at(-1)!.running))}
            {line("Lent, ฿ million", (r) => m0(r.day.money.loan))}
            {line("Interest the bank earns, ฿ million", (r) => (r.day.book.unpaid > 0 ? bad("not repaid") : m0(r.day.book.gain)))}
            {line(`Loan covered, times (${FUNDERS[c.funder].cover} asked)`, (r) => (r.day.money.cover! < FUNDERS[c.funder].cover ? bad(signedTimes(r.day.money.cover!)) : r.day.money.cover!.toFixed(1)))}
            {line("Financial return a year, before loan and tax", (r) => pct(r.day.money.projectReturn, 0))}
            {head("The country: worth something, but not cash")}
            {line("Economic return a year", (r) => pct(r.gains.returnPct, ADB_HURDLE_PCT))}
            {line("Taxi trips not made a day", (r) => about(r.day.taxiTrips))}
            {line("CO₂ a year, tonnes", (r) => (r.day.co2 >= 0 ? `${about(r.day.co2)} less` : bad(`${about(-r.day.co2)} more`)))}
            {line("People hurt on highways a year", (r) => (r.gains.injuries < 1 ? "under 1 fewer" : `${r.gains.injuries.toFixed(0)} fewer`))}
          </tbody>
        </table>
      </div>
      <p className="os-prose is-quiet">ADB asks for an economic return of at least {ADB_HURDLE_PCT}% a year, or 6% where the gains are mainly environmental (<a href={ADB_GUIDE}>ADB guidelines</a>). At Low the buses run nearly empty, so the fares do not even pay for driving them.</p>
    </section>
  );
}
const signedTimes = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`;

const KU = "https://kuojs.lib.ku.ac.th/index.php/jaems/article/download/4882/2543";
const GIZ = "https://changing-transport.org/wp-content/uploads/2022_Thailand-Clean-Mobility-Programme-TCMP_Thai.pdf";
const KING = "https://www.transit.dot.gov/sites/fta.dot.gov/files/docs/research-innovation/115086/zero-emission-bus-evaluation-results-king-county-metro-battery-electric-buses-fta-report-no-0118.pdf";
const GREENBUS = "https://today.line.me/th/v3/article/kE5aPo2";

function Electric({ c, chosen, fleet, set, width }: { c: Choices; chosen: number; fleet: Everyone; set: (change: Partial<Choices>) => void; width: number }) {
  const v = useMemo(() => versus(c), [c]);
  const tests = useMemo(() => ([["each bus drives half as far", { km: 0.5 }], ["diesel is 30% cheaper", { diesel: 0.7 }], ["electric buses cost 25% more", { price: 1.25 }]] as const).map(([words, change]) => ({ words, years: versus(c, change).evenYears })), [c]);
  const { electric: e, diesel: d } = v;
  const row = (name: string, of: (s: Side) => number, show: (n: number) => string) => (
    <tr key={name}><th scope="row">{name}</th><td className="is-num">{show(of(d))}</td><td className="is-num">{show(of(e))}</td><td className="is-num"><b>{against(of(e), of(d))}</b></td></tr>
  );
  const baht = (n: number) => n.toFixed(1);
  const cover = (n: number) => (n < FUNDERS[c.funder].cover ? <span className="is-warn">{signedTimes(n)}</span> : signedTimes(n));
  const part = (words: string) => <tr key={words} className="oe-part"><th scope="rowgroup" colSpan={4}>{words}</th></tr>;
  const kwhDay = (v.kmPerBusYear / 365) * DEFAULTS.kwhPerKm;
  const charges = Math.ceil(kwhDay / KINDS[c.kind].batteryKwh) - 1;
  return (
    <section className="is-wide oe-answer">
      <div>
        <h2>Electric costs {Math.round((e.price / d.price - 1) * 100)}% more to buy and {Math.round((1 - e.perKm / d.perKm) * 100)}% less to drive</h2>
        <p className="os-prose">{v.evenYears === null
          ? <>At this distance the savings <b className="is-warn">do not pay back</b> the higher price before the bus wears out.</>
          : <>The higher price is paid back after <b>{v.evenYears.toFixed(1)} years</b>, because each bus drives {n0(v.kmPerBusYear / 1000) + ",000"} km a year. Over ten years an electric bus costs <b>{million(d.life - e.life)} less</b> than the same bus on diesel.</>}</p>
        <div className="sea__scroll" tabIndex={0} role="region" aria-label="Electric against diesel">
          <table className="sea__table oe-gains oe-sizes">
            <thead><tr><th scope="col">The same trips and riders</th><th scope="col" className="is-num">Diesel</th><th scope="col" className="is-num">Electric</th><th scope="col" className="is-num">Difference</th></tr></thead>
            <tbody>
              {part("One bus")}
              {row("To buy, with its charger, ฿ million", (s) => s.price, m0)}
              {row("Energy, ฿ a km", (s) => s.energy, baht)}
              {row("Repairs and new battery, ฿ a km", (s) => s.repairs + s.battery, baht)}
              {row("Driver, safety bonus and insurance, ฿ a km", (s) => s.rest, baht)}
              {row("All driving, ฿ a km", (s) => s.perKm, baht)}
              {row("CO₂, grams a km", (s) => s.kg * 1000, n0)}
              {row("Ten years, less its sale, ฿ million", (s) => s.life, m0)}
              {part(`All ${e.day.fleet} buses, at the lender’s terms chosen`)}
              {row("Lent, ฿ million", (s) => s.day.money.loan, m0)}
              <tr><th scope="row">Loan covered, times</th><td className="is-num">{cover(d.day.money.cover!)}</td><td className="is-num">{cover(e.day.money.cover!)}</td><td className="is-num" /></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ width }}>
        <ElectricChart v={v} width={width} height={width < 560 ? 320 : 380} />
        <div className="oe-mix">
          <Lever id="oe-electric" label="Buses that are electric" shown={`${Math.round(chosen * 100)}%`} value={Math.round(chosen * 100)} min={0} max={100} step={10} onChange={(n) => set({ electric: n / 100 })} />
          <p className="os-prose is-quiet">{fleet.electric} electric and {fleet.fleet - fleet.electric} diesel: {million(fleet.money.capital)} to buy, {million(fleet.money.years[0]!.running)} a year to run. The whole page follows this.</p>
        </div>
      </div>
      <div className="oe-two oe-span">
        <p className="os-prose"><b>If one thing is different,</b> the electric bus is ahead {tests.map((t, i) => <span key={t.words}>{i ? (i === tests.length - 1 ? ", and " : ", ") : ""}{t.years === null ? "never" : `after ${t.years.toFixed(1)} years`} if {t.words}</span>)}. The distance matters most: a bus that stands still saves nothing. Each one here needs about {n0(kwhDay)} kWh a day and its battery holds {KINDS[c.kind].batteryKwh}{charges > 0 ? `, so it must also charge between trips, at least ${charges === 1 ? "once" : `${charges} times`} a day` : ""}.</p>
        <p className="os-prose"><b>Cleaner, but not zero.</b> Nothing comes out of an exhaust in Patong. Thailand’s power stations still give off {Math.round(DEFAULTS.kwhPerKm * 1000 * 0.475)} grams for each kilometre, which is counted here. It falls as the grid gets cleaner.</p>
        <p className="os-prose is-quiet"><b>Where it is from.</b> {c.kind === "coach" ? <>The diesel bus: <a href={GIZ}>฿4.9 million</a> in Bangkok (GIZ, 2022) and <a href={KU}>3.14 km a litre</a> (Kasetsart University). No Thai price for a new diesel coach was found; a dearer one would help electric.</> : <>The diesel bus: ฿4 million and {KINDS.small.diesel.kmPerLitre} km a litre, as on Add buses.</>} Diesel at ฿{DEFAULTS.dieselBaht}, electricity at ฿{DEFAULTS.kwhBaht} a unit.</p>
        <p className="os-prose is-quiet"><b>Repairs</b> are 28% lower without the battery, from the same Kasetsart study. In Seattle they were <a href={KING}>43% lower</a> on buses of the same age. After ten years a diesel bus is sold for {RESALE.diesel * 100}% of its price and an electric one for {RESALE.electric * 100}%, as in <a href="https://so03.tci-thaijo.org/index.php/trujournal/article/download/270027/180179/1084734">a study of Thai trucks</a>. Insurance is <span className="os-guess">assumed</span> equal and may be dearer for electric.</p>
      </div>
    </section>
  );
}

function Terms({ c }: { c: Choices }) {
  const rows = useMemo(() => termRows(c), [c]);
  const [first, both] = [rows[0]!, rows[3]!];
  const moved = first.pays !== null && both.pays !== null ? first.pays - both.pays : 0;
  return (
    <section className="is-wide">
      <h2>A softer loan cuts the monthly bill by {Math.round((1 - both.monthly / first.monthly) * 100)}%</h2>
      <p className="os-prose">What a bank could give in return for a bus that costs less to run and pollutes less. Each line changes the usual loan of a Thai bank.</p>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="What better loan terms change">
        <table className="sea__table oe-sizes">
          <thead><tr><th scope="col">With {Math.round(c.share * 100)}% riding</th><th scope="col">Rate and years</th><th scope="col" className="is-num">A month, ฿ million</th><th scope="col" className="is-num">Loan covered, times</th><th scope="col" className="is-num">Safe from</th><th scope="col" className="is-num">Bank earns, ฿ million</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.label}><th scope="row">{r.label}</th><td>{r.terms.loanPct!.toFixed(2)}%, {r.terms.loanYears} years</td>
              <td className="is-num">{m0(r.monthly)}</td>
              <td className="is-num">{r.day.money.cover! < DEFAULTS.cover ? <span className="is-warn">{signedTimes(r.day.money.cover!)}</span> : signedTimes(r.day.money.cover!)}</td>
              <td className="is-num">{r.pays === null ? <span className="is-warn">none</span> : `${r.pays}% riding`}</td>
              <td className="is-num">{r.day.book.unpaid > 0 ? <span className="is-warn">not repaid</span> : m0(r.day.book.gain)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="oe-two">
        <p className="os-prose">{both.day.book.unpaid > 0 ? <><b>No loan terms save this size.</b> With so few riders the fares do not repay a bank, however soft it is.</> : <><b>What it buys.</b> A thicker cushion for the lender: the fares cover the loan {signedTimes(both.day.money.cover!)} times and not {signedTimes(first.day.money.cover!)}. {moved > 1 ? `It also needs ${moved} fewer riders in every 100 passengers.` : "It hardly changes how many riders are needed, because driving the buses costs more than the loan does."} More years help the company more than a lower rate, and they earn the bank more interest.</>}</p>
        <p className="os-prose"><b>Has it been done?</b> The Nordic Investment Bank lent for <a href="https://www.nib.int/loan/tide-buss-as-82521/">ten years, for 105 electric buses</a> in Norway in May 2026. FirstGroup in Britain has <a href="https://transportandenergy.com/2024/01/29/firstgroup-secures-150m-from-lloyds/">a 12-year loan for bus batteries</a>, and an older one with <a href="https://www.edie.net/firstgroup-builds-on-sustainability-linked-loan-package-to-finance-electric-buses/?amp=true">a better rate if it meets its climate targets</a>.</p>
        <p className="os-prose is-quiet"><b>What to ask for.</b> A rate that falls when agreed targets are met, and rises when they are missed, as in <a href="https://lma.eu.com/application/files/6317/4298/0865/Sustainability-Linked_Loan_Principles_-_26_March_2025.pdf">the lenders’ own principles for such loans</a>. The 2 points and the 3 years are <span className="os-guess">assumed</span>. No Thai bank has offered them for this.</p>
        <p className="os-prose is-quiet">The loan stops at ten years because the buses do. A longer one would be a loan against worn-out buses.</p>
      </div>
    </section>
  );
}

function Grow({ c }: { c: Choices }) {
  const steps = useMemo(() => stepsOf(c), [c]);
  const first = steps[0]!;
  const last = steps.at(-1)!;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <section className="is-wide">
      <h2>{first.day && last.day ? `Start with ${first.day.fleet} buses, and earn the next ${last.day.fleet - first.day.fleet}` : "Start small, and earn the rest"}</h2>
      <p className="os-prose">The option to grow is written into the loan. The bank agrees to all of it now, and pays out each step only when the one before has proved itself.</p>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="Three steps of buying">
        <table className="sea__table oe-sizes">
          <thead><tr><th scope="col">Step</th><th scope="col" className="is-num">Buses to add</th><th scope="col" className="is-num">To lend, ฿ million</th><th scope="col" className="is-num">Safe from</th><th scope="col" className="is-num">Riders a day out</th><th scope="col" className="is-num">Forecast, first year to later</th></tr></thead>
          <tbody>{steps.map((s, i) => {
            const likely = likelyShare({ ...c, headway: s.headway });
            return <tr key={s.headway}><th scope="row">{i + 1}. A bus every {s.headway} minutes</th>
              {s.day ? <><td className="is-num">{i ? "+" : ""}{s.more}</td><td className="is-num">{i ? "+" : ""}{m0(s.lend)}</td><td className="is-num">{s.pays}% riding</td><td className="is-num">{about(s.day.riders)}</td></> : <><td className="is-num"><span className="is-warn">never pays</span></td><td /><td /><td /></>}
              <td className="is-num">{pct(likely.soon)} to {pct(likely.later)}</td></tr>;
          })}</tbody>
        </table>
      </div>
      <div className="oe-two">
        <p className="os-prose"><b>What opens the next step.</b> For twelve months in a row: riders at or above the “safe from” line, counted at the door; the loan covered at least {DEFAULTS.cover} times; and the promised gap kept, as the trackers record it.</p>
        <p className="os-prose"><b>What it costs.</b> In the first step the next bus is {first.headway} minutes away, not {last.headway}. The motto has to wait for the last step, and fewer riders come while it does. In return the bank risks {first.day ? million(first.lend) : "less"} at the start{last.day ? ` and not ${million(last.day.money.loan)}` : ""}.</p>
      </div>
    </section>
  );
}

const NCA = "https://www.transtimenews.co/7104/";
const NCA_PAY = "https://www.prachachat.net/hilight-prachachat/news-160562";
const TCRP = "https://www.cutr.usf.edu/wp-content/uploads/2012/08/TCRP-Synthesis-97-Final-Report.pdf";
const ISRAEL = "https://mdpi.com/2071-1050/13/6/3398";
const GAO = "https://www.gao.gov/products/gao-12-329";

function Bonus({ c, chosen, day, set }: { c: Choices; chosen: number; day: Everyone; set: (change: Partial<Choices>) => void }) {
  const rows = useMemo(() => bonusRows(c).map((r) => ({ ...r, gains: gainsOf(r.day) })), [c]);
  const none = rows[0]!;
  const here = rows.find((r) => r.bonus === c.bonus)!;
  const aRide = day.bonusPerYear / 365 / (day.riders + day.goingBack);
  const floor = FUNDERS[c.funder].cover;
  const safe = (r: typeof here) => (r.pays === null ? "no share up to 40%" : `${r.pays}%`);
  return (
    <section className="is-wide">
      <h2>{c.bonus ? `A bonus for three safe months takes about ฿${aRide < 1 ? aRide.toFixed(1) : aRide.toFixed(0)} of each ฿${c.fare} fare` : "No safety bonus for the drivers"}</h2>
      <p className="os-prose">Every driver who drives safely for three months is paid a bonus at once, not at the end of the year. This is a proposal: nobody has agreed to it. The sums take the dearest case, in which all <b>{n0(day.drivers)} drivers</b> earn it every time.</p>
      <div className="oe-mix oe-bonus">
        <Lever id="oe-bonus" label="Bonus for three safe months" shown={chosen ? `฿${n0(chosen)}` : "none"} value={chosen} min={0} max={30_000} step={1000} onChange={(bonus) => set({ bonus })} />
        <p className="os-prose is-quiet">{c.bonus ? `About ${Math.round((c.bonus / PAY_3_MONTHS) * 100)}% on top of three months’ pay, ${million(day.bonusPerYear)} a year in all. ` : ""}The whole page follows this.</p>
      </div>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="What the safety bonus changes">
        <table className="sea__table oe-sizes oe-bonuses">
          <thead><tr><th scope="col">Bonus</th><th scope="col" className="is-num">A year, ฿ million</th><th scope="col" className="is-num">Loan covered</th><th scope="col" className="is-num">Riders needed</th><th scope="col" className="is-num">Economic return</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.bonus} className={r.bonus === c.bonus ? "is-here" : undefined} aria-current={r.bonus === c.bonus || undefined}><th scope="row">{r.bonus ? `฿${n0(r.bonus)}` : "None"}</th>
              <td className="is-num">{r.bonus ? m0(r.day.bonusPerYear) : "0"}</td>
              <td className="is-num">{r.day.money.cover! < floor ? <span className="is-warn">{signedTimes(r.day.money.cover!)}</span> : signedTimes(r.day.money.cover!)}</td>
              <td className="is-num">{r.pays === null ? <span className="is-warn">none</span> : `${r.pays}%`}</td>
              <td className="is-num">{r.gains.returnPct === null || Number(r.gains.returnPct.toFixed(1)) < ADB_HURDLE_PCT ? <span className="is-warn">{r.gains.returnPct === null ? "none" : `${r.gains.returnPct.toFixed(1)}%`}</span> : `${r.gains.returnPct.toFixed(1)}%`}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="oe-two">
        <p className="os-prose"><b>What it changes.</b> {none.day.book.unpaid > 0 ? "With so few riders the fares do not repay the loan, with a bonus or without one. " : c.bonus ? <>With the bonus the fares cover the loan {signedTimes(here.day.money.cover!)} times and not {signedTimes(none.day.money.cover!)}. The riders needed {here.pays === none.pays ? `stay at ${safe(here)} of passengers` : `go from ${safe(none)} to ${safe(here)} of passengers`}. </> : "A larger bonus thins the loan’s cushion a little. "}The economic return falls faster, because the bonus is counted as a cost and no gain is set against it. ADB asks for {ADB_HURDLE_PCT}%.</p>
        <p className="os-prose"><b>Does it make driving safer?</b> It may, but that is not proven, so no crash avoided and no baht saved is counted here. An American review for public transport found that rewards helped in several studies of workplaces, but that studies showing it for transit safety <a href={TCRP}>“appear to be nonexistent”</a> (2012). In an Israeli bus company <a href={ISRAEL}>92 drivers sped less and drove better</a> while small rewards were paid, but the study was small.</p>
        <p className="os-prose"><b>Has it been done?</b> Yes, in Thailand. The coach company Nakhonchai Air has rewarded safe drivers since 1992. For the second half of 2019 it shared <a href={NCA}>฿9.26 million among 292 drivers</a>, about ฿32,000 each. That is some 13% of <a href={NCA_PAY}>their usual pay in 2018</a>.</p>
        <p className="os-prose"><b>How to pay it fairly.</b> The trackers already record where a bus is and how fast it goes, about once a minute. They cannot see hard braking or a phone in the hand. A driver who reports a mistake must not lose the bonus for reporting it: American experts warn that <a href={GAO}>rewards for few reports may hide accidents</a>.</p>
        <p className="os-prose is-quiet"><b>How many drivers.</b> One shift for every {ASSUMED.shiftKm} km at ฿{n0(ASSUMED.shiftBaht)}, and {DRIVER_DAYS} days of work a year, after the days off that Thai law requires.</p>
        <p className="os-prose is-quiet"><b>How large a bonus.</b> ฿{n0(DEFAULT_CHOICES.bonus)} is <span className="os-guess">assumed</span>: {Math.round((DEFAULT_CHOICES.bonus / PAY_3_MONTHS) * 100)}% of three months’ pay here, a little under Nakhonchai Air’s share.</p>
      </div>
    </section>
  );
}

function Cash({ day }: { day: Everyone }) {
  const { choices, book, money } = day;
  const pays = useMemo(() => shareToPay(choices), [choices]);
  const terms = FUNDERS[choices.funder];
  const small = useMemo(() => (pays === null ? null : everyone({ ...choices, share: pays / 100 })), [choices, pays]);
  return (
    <section>
      <h2>{pays === null ? "This fleet never pays for itself" : `The loan is safe from ${pays} in 100 passengers`}</h2>
      <p className="os-prose">{small === null
        ? `At ฿${choices.fare} no share of the passengers repays the loan and gives the owner ${DEFAULTS.ownerPct}% a year.`
        : <>At ฿{choices.fare} the fares cover the loan {terms.cover} times and give the owner {DEFAULTS.ownerPct}% a year once <b>{pays}% of landing passengers</b> ride. That takes {small.fleet} buses in all and {million(small.money.capital)}. Today’s model says {TODAY.share * 100}%, so the case depends on people changing their minds.</>}</p>
      <p className="os-prose">{book.unpaid > 0
        ? <>At the size chosen the bank lends {million(book.lent)} and <b className="is-warn">is not fully repaid</b>.</>
        : <>At the size chosen the bank lends {million(book.lent)} and gets back {million(book.received)}: <b>{million(book.gain)} in interest</b>. The buses cost {million(money.capital)} and are in profit {yearsTo(day) === null ? "never" : `after ${yearsTo(day)} years`}.</>}</p>
      <p className="os-prose">It has been done in Thailand. In December 2023 ADB, Japan’s JICA and Thailand’s EXIM Bank made a ฿3.9 billion loan to one company, for up to 1,200 electric buses in Bangkok (<a href="https://www.adb.org/news/adb-energy-absolute-sign-3-9-billion-thb-deal-ebus-purchase-enhancing-sustainable-transport-thailand">ADB</a>).</p>
      <p className="os-prose is-quiet">{terms.loanPct}% a year over {terms.loanYears} years{terms.graceYears ? `, the first ${terms.graceYears} interest only` : ""}, no grant. Not in the bill: a depot, kerb space, night pay, an airport fee.</p>
    </section>
  );
}

function Country({ day }: { day: Everyone }) {
  const g = useMemo(() => gainsOf(day), [day]);
  const plus: [string, number, string][] = [["Taxi driving not needed", g.taxis, "var(--bus)"], ["CO₂", g.carbon, "var(--line)"], ["Lives", g.lives, "var(--line)"]];
  const minus: [string, number, string][] = [["Slower trips", g.slower, "#c97d80"], ["Last stretch to the door", g.lastLeg, "#c97d80"], ["Running the buses", g.running, "#c97d80"]];
  const peak = Math.max(g.taxis, g.slower, g.lastLeg, g.running);
  const left = plus.reduce((a, r) => a + r[1], 0) - minus.reduce((a, r) => a + r[1], 0);
  const bar = ([name, baht, ink]: [string, number, string], sign: string) => (
    <li key={name}><span>{name}</span><span className="os-bar"><i style={{ width: `${Math.max(0, (baht / peak) * 100)}%`, background: ink }} /></span><span className="is-num">{baht < 0 ? "−" : sign}{m0(baht)}</span></li>
  );
  return (
    <section>
      <h2>What the country gains in a year</h2>
      <ul className="os-bars oe-bars" aria-label="Million baht a year, by estimate">
        {plus.map((r) => bar(r, "+"))}
        {minus.map((r) => bar(r, "−"))}
        <li className="is-strong"><span>Left over</span><span className="is-quiet">฿ million, to set against {m0(day.money.capital)} of buses</span><span className="is-num">{signed(left)}</span></li>
      </ul>
      <p className="os-prose is-quiet">{g.returnPct === null ? "The gains never repay the buses." : `That is a return of ${g.returnPct.toFixed(0)}% a year.`} Fares are not a gain here, because they only move from a rider to the company. For the same reason a taxi is counted at what the trip costs to drive, ฿{n0(taxiCost(ROAD.patong.km))} to Patong by the 2014 meter rate, and not at the ฿{DEFAULTS.taxiBaht} people pay.</p>
      <p className="os-prose is-quiet">The UN goals it answers to: public transport for all (11.2), cleaner city air (11.6), fewer road deaths (3.6) and climate action (13).</p>
    </section>
  );
}

function RealBuses() {
  const more = useMemo(() => planOf(DEFAULTS).cases.at(-1)!.ridersPerDay, []);
  const rows: [string, string, string][] = [
    ["Buses moving on a usual day", "43", "Measured"],
    ["Kilometres driven, 1 to 24 December", "148,900", "Measured"],
    ["Service minutes recorded on a usual day", "100%", "Measured"],
    ["Buses seen leaving the airport a day, and reaching it", `${CURVE.today.southbound} and ${CURVE.today.northbound}`, "Measured"],
    ["The same, by the timetable", `${CURVE.published.southbound} and ${CURVE.published.northbound}`, "Published"],
    ["Riders a day that more buses on today’s line could win", `about ${about(more)}`, "Modelled"],
    ["Riders carried", "unknown", "No counter"],
  ];
  return (
    <section>
      <h2>What the real buses already show</h2>
      <div className="sea__scroll"><table className="sea__table oe-gains"><tbody>{rows.map(([a, b, how]) => <tr key={a}><th scope="row">{a}</th><td className="is-num">{b}</td><td className={how === "Measured" || how === "Published" ? "is-quiet" : "os-guess"}>{how}</td></tr>)}</tbody></table></div>
      <p className="os-prose is-quiet">From the trackers of the operator’s own buses, on all its lines. The airport trips are a middling day of {CURVE.record.days} between {dateOf(CURVE.record.from!)} and {dateOf(CURVE.record.to!)}. A bus whose tracker is silent is not seen, so at least that many ran. <a href={appPath("/research/day")}>Every recorded trip</a></p>
    </section>
  );
}

function Wrong({ c }: { c: Choices }) {
  const rows = useMemo(() => shocksOf(c), [c]);
  return (
    <section>
      <h2>If one thing goes wrong</h2>
      <div className="sea__scroll">
        <table className="sea__table os-stress">
          <thead><tr><th scope="col">With {Math.round(c.share * 100)}% riding</th><th scope="col" className="is-num">Bank repaid</th><th scope="col" className="is-num">Loan covered, times</th><th scope="col" className="is-num">Economic return</th></tr></thead>
          <tbody>{rows.map(({ label, row: { day, gains } }) => (
            <tr key={label}><th scope="row">{label}</th>
              <td className="is-num">{day.book.unpaid > 0 ? <span className="is-warn">no</span> : day.book.lateMonths ? <span className="is-warn">late</span> : "on time"}</td>
              <td className="is-num">{day.money.cover! < FUNDERS[c.funder].cover ? <span className="is-warn">{signedTimes(day.money.cover!)}</span> : signedTimes(day.money.cover!)}</td>
              <td className="is-num">{gains.returnPct === null || gains.returnPct < ADB_HURDLE_PCT ? <span className="is-warn">{gains.returnPct === null ? "none" : `${gains.returnPct.toFixed(0)}%`}</span> : `${gains.returnPct.toFixed(0)}%`}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <p className="os-prose is-quiet">The cover is for the thinnest year. Two things can sink the loan: too few riders, and buying every bus before the riders come. Buying them in steps answers the second.</p>
    </section>
  );
}

function Roads({ day }: { day: Everyone }) {
  const g = useMemo(() => gainsOf(day), [day]);
  const fewer = (n: number) => (n < 0 ? "none" : n < 1 ? n.toFixed(2) : n.toFixed(1));
  return (
    <section>
      <h2>Fewer people hurt on the road</h2>
      <p className="os-prose">At the size chosen, <b>{about(Math.max(0, g.km) / 1e6)} million fewer kilometres</b> are driven a year. At the rate of Phuket’s highways that is about <b>{fewer(g.deaths)} deaths and {fewer(g.injuries)} injuries fewer a year</b>. In 2024 the rate was {HIGHWAY_2024.deathRate} killed and {HIGHWAY_2024.injuryRate} injured for every 100 million kilometres (<a href={DOH}>Department of Highways</a>).</p>
      <p className="os-prose">The larger gain has no figure. Phuket’s roads killed 122 people in 2025 to mid-December, and motorcycles were in more than 80% of the deaths (<a href={`${NEWS}/phuket-steps-up-road-safety-measures-ahead-of-new-year-2026-98666.php`}>The Phuket News</a>). Police caught 20,901 foreigners in rental and licence cases that year (<a href={`${NEWS}/phuket-traffic-crackdown-nets-20-000-foreigners-driving-without-a-licence-99104.php`}>The Phuket News</a>). A visitor who arrives by bus and never rents a motorbike is safer, but nobody has counted how many would.</p>
      <p className="os-prose is-quiet">Each death is valued at ฿{LIFE_BAHT / 1e6} million (<a href={TDRI}>TDRI, 2017</a>). Injuries are counted but not priced. The bus is given the same risk as a car, though in the United States 66 times as many people died in cars as in buses for the same distance (<a href="https://journalistsresource.org/economics/comparing-fatality-risks-united-states-transportation-across-modes-time/">2000 to 2009</a>).</p>
    </section>
  );
}

function Unpriced() {
  const all = useMemo(() => gainsOf(everyone({ ...DEFAULT_CHOICES, share: 1 })).km, []);
  return (
    <section>
      <h2>Real, but left without a price</h2>
      <p className="os-prose"><b>Traffic.</b> People drove {(HIGHWAY_KM / 1e9).toFixed(1)} billion kilometres on Phuket’s highways in 2024, worked out from the accident report. Carrying everyone would take off {n0(all / 1e6)} million, about {n0((all / HIGHWAY_KM) * 100)} in 100. Nobody has measured what that does to the speed of the rest.</p>
      <p className="os-prose"><b>Missed flights.</b> This month taxi drivers said evening trips from Patong to the airport take up to two hours, and some passengers missed check-in (<a href="https://thethaiger.com/news/phuket/phuket-traffic-delays-passengers-miss-flights">The Thaiger, December 2026</a>). There is no count.</p>
      <p className="os-prose"><b>Ambulances.</b> In April 2025 a taxi held up an ambulance on the Kamala to Patong road and the patient died (<a href="https://www.nationthailand.com/news/general/40049402">The Nation</a>). One case is not a rate.</p>
      <p className="os-prose is-quiet">Delay, late meetings and missed flights are one loss seen three ways. When it is measured it must be counted once.</p>
    </section>
  );
}

function Carbon({ day }: { day: Everyone }) {
  const t = Math.max(0, day.co2);
  return (
    <section>
      <h2>Carbon credits are a bonus, not the plan</h2>
      <p className="os-prose">At the size chosen the buses save <b>{about(t)} tonnes of CO₂ a year</b>. Sold as Thai voluntary credits at about <a href="https://www.mdpi.com/2305-6290/9/2/60">฿146 a tonne</a>, that is {million(t * 146)} a year. At the “more than US$30” that Bangkok’s e-bus company named for <a href="https://www.rfa.org/english/news/environment/sea-itmo-deal-01312024044730.html">its Swiss sale</a>, it is {million(t * 30 * BAHT_PER_USD)}. Neither is in the loan’s sums.</p>
      <p className="os-prose">The road is open: Thailand and Switzerland approved 49,717 credits from more than 2,000 Bangkok electric buses in <a href="https://www.klik.ch/en/news/news-article/new-itmo-issuances-for-ndc-use-from-bangkok-e-bus-programme">April 2026</a>. A new project needs its own approval, and proof that it would not happen without the credits.</p>
      <p className="os-prose is-quiet">To the country a tonne is worth more than its market price. The return above uses US${CARBON_USD.toFixed(0)}, rising 2% a year, as an <a href="https://www.adb.org/sites/default/files/linked-documents/57213-001-ea-02.pdf">ADB project in India</a> did.</p>
    </section>
  );
}

function Wanted() {
  return (
    <section>
      <h2>What would turn estimates into proof</h2>
      <ul className="oe-wanted">
        <li><b>Tickets sold,</b> by day and by stop, for one year. Riders decide everything here, and no bus counts them.</li>
        <li><b>The operator’s accounts:</b> what a bus, a driver, a battery and a kilometre really cost.</li>
        <li><b>A week of questions at the airport door:</b> where people are going, how, for how much, and whether they would take a direct bus.</li>
        <li><b>The airport’s flight record</b> for a year, in place of one captured day.</li>
        <li><b>Who signs for the loan,</b> and a lawyer’s answer on the licence and on the province’s share.</li>
        <li><b>A permit</b> for the two direct roads and for kerb space at the airport.</li>
      </ul>
    </section>
  );
}

function TwoKinds({ c }: { c: Choices }) {
  const [a, b] = useMemo(() => (["coach", "small"] as const).map((kind) => ({ day: everyone({ ...c, kind }), kerb: kerbOf({ ...c, kind }) })) as [Both, Both], [c]);
  const row = (name: string, cell: (d: Both) => ReactNode) => <tr key={name}><th scope="row">{name}</th><td className="is-num">{cell(a)}</td><td className="is-num">{cell(b)}</td></tr>;
  const left = ({ kerb }: Both) => Math.round((kerb.left / kerb.riders) * 100);
  const wait = ({ kerb }: Both) => (kerb.longestMin >= 90 ? `${(kerb.longestMin / 60).toFixed(kerb.longestMin >= 600 ? 0 : 1)} hours` : `${kerb.longestMin} min`);
  return (
    <section>
      <h2>Every {c.headway} minutes is a promise about seats too</h2>
      <p className="os-prose">Planes land together. If exactly one bus came every {c.headway} minutes, {left(b) > left(a) ? <><b>{left(b)} in 100 riders would find a {KINDS.small.seats}-seat bus full</b> on the worst weekday, against {left(a)} in 100 for a coach.</> : <>nearly everybody would get on the next one, in either size.</>} So here a bus also leaves as soon as it is full, and the fleet below is large enough for that.</p>
      <div className="sea__scroll">
        <table className="sea__table oe-gains">
          <thead><tr><th scope="col">For {Math.round(c.share * 100)}% of passengers</th><th scope="col" className="is-num">Coach</th><th scope="col" className="is-num">Small bus</th></tr></thead>
          <tbody>
            {row("Seats", ({ day }) => `${KINDS[day.choices.kind].seats}`)}
            {row(`Longest wait with only one every ${c.headway} min`, (d) => (d.kerb.longestMin > c.headway * 2 ? <span className="is-warn">{wait(d)}</span> : wait(d)))}
            {row("Most people left at the kerb", ({ kerb }) => n0(kerb.mostLeft))}
            {row("Buses to buy so that nobody is left", ({ day }) => n0(day.fleet))}
            {row("Price, ฿ million", ({ day }) => n0(day.money.capital / 1e6))}
            {row("In profit after", ({ day }) => (yearsTo(day) === null ? "never" : `${yearsTo(day)} years`))}
            {row("Big bags", ({ day }) => (day.choices.kind === "coach" ? "in the hold" : "inside, taking space"))}
          </tbody>
        </table>
      </div>
      <p className="os-prose is-quiet">Police keep buses of 30 seats or more off Patong Hill from 06:00 to 09:00 and 16:00 to 22:00 (<a href="https://www.thephuketnews.com/police-issue-reminder-of-peak-hours-ban-on-large-vehicles-on-patong-hill-88593.php">June 2023</a>). The road drawn here goes by Kamala, so a coach can use it at any hour.</p>
    </section>
  );
}
type Both = { day: Everyone; kerb: ReturnType<typeof kerbOf> };

const GAPS = [5, 6, 8, 10, 12, 15, 20, 30];
function Answer({ c, width }: { c: Choices; width: number }) {
  const { kind, patong, fare, back, filled, funder, electric, bonus } = c;
  const rows = useMemo(() => GAPS.map((headway) => {
    const at = { ...DEFAULT_CHOICES, kind, patong, fare, back, filled, funder, electric, bonus, headway };
    return { headway, ...likelyShare(at), pays: shareToPay(at, 40) };
  }), [kind, patong, fare, back, filled, funder, electric, bonus]);
  const here = likelyShare(c);
  const pays = useMemo(() => shareToPay(c, 40), [c]);
  const first = useMemo(() => everyone({ ...c, share: here.soon }).money.years[0]!, [c, here.soon]);
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const gap = first.operating - first.interest - first.repaid;
  return (
    <section className="is-wide oe-answer">
      <div>
        <h2>Would people come for a bus every {c.headway} minutes?</h2>
        <p className="os-prose">More of them would. From today’s {pct(TODAY.share)}, about <b>{pct(here.soon)} in the first year and {pct(here.later)} after some years</b>. {pays === null ? "No share up to 40% pays for this fleet." : <>The fleet pays for itself at <b>{pays}%</b>.</>}</p>
        <p className="os-prose">{pays !== null && here.soon * 100 < pays && here.later * 100 >= pays
          ? "So the buses have to come before the riders do, and the lender has to wait for them. That is why the loan needs years with interest only."
          : pays !== null && here.soon * 100 >= pays ? "So it pays from the first year, if the forecast holds."
          : "So even in the long run the riders are too few, if the forecast holds."} In the first year the fares {gap >= 0 ? `cover driving and the loan with ${million(gap)} to spare` : <>fall <b className="is-warn">{million(-gap)} short</b> of driving and the loan</>}.</p>
        <p className="os-prose is-quiet">The forecast: ten per cent more buses bring {(SERVICE_ELASTICITY.soon * 10).toFixed(0)}% more riders in a year and {(SERVICE_ELASTICITY.later * 10).toFixed(0)}% in the long run (<a href="https://eprints.whiterose.ac.uk/2429/1/ITS_Demand_for_local_bus_services_uploadable.pdf">local buses in England</a>). Going straight to Patong also cuts the ride from {TODAY.minutes} minutes to {Math.round(ROAD.patong.freeFlowMin * 1.25)}, with an effect of {TIME_ELASTICITY} (<a href="https://discovery-pp.ucl.ac.uk/1349/1/2004_42.pdf">British city buses</a>). Such a big change in one step is outside what those studies saw.</p>
        <p className="os-prose is-quiet">Leg room, bags in the hold and a quiet cabin, as on Korean, Japanese and Taiwanese coaches, should add riders. No source gives a number, so none is added.</p>
      </div>
      <AnswerChart rows={rows} headway={c.headway} share={c.share} width={width} height={width < 560 ? 330 : 400} />
    </section>
  );
}

const FUNDER_NAMES: Record<Funder, string> = { bank: "Development bank", aid: "Aid loan", partner: "Foreign partner", thai: "Thai bank" };
const FUNDER_IDS: Funder[] = ["bank", "aid", "partner", "thai"];
function Funders({ c, set }: { c: Choices; set: (change: Partial<Choices>) => void }) {
  const days = useMemo(() => FUNDER_IDS.map((funder) => everyone({ ...c, funder })), [c]);
  const lentUsd = days[0]!.money.loan / BAHT_PER_USD / 1e6;
  const row = (name: string, cell: (d: Everyone, f: Funder) => ReactNode) => <tr key={name}><th scope="row">{name}</th>{days.map((d, i) => <td key={FUNDER_IDS[i]}>{cell(d, FUNDER_IDS[i]!)}</td>)}</tr>;
  const words = (name: string, w: Record<Funder, ReactNode>) => row(name, (_, f) => w[f]);
  return (
    <section className="is-wide">
      <h2>Four places the money could come from</h2>
      <div className="os-choice oe-flights">
        <span id="oe-funder">Use the terms of</span>
        <div className="sea__seg" role="group" aria-labelledby="oe-funder">
          {FUNDER_IDS.map((f) => <button key={f} type="button" aria-pressed={c.funder === f} onClick={() => set({ funder: f })}>{FUNDER_NAMES[f]}</button>)}
        </div>
      </div>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="Four funders side by side">
        <table className="sea__table oe-funders">
          <thead><tr><th scope="col">Types of terms, not offers</th>{FUNDER_IDS.map((f) => <th key={f} scope="col">{FUNDER_NAMES[f]}</th>)}</tr></thead>
          <tbody>
            {words("For example", { bank: "ADB", aid: "Japan or Korea (ODA)", partner: "A Chinese bus maker, in a joint company", thai: "A large commercial bank" })}
            {words("Who signs for the loan", { bank: "The bus company", aid: "Thailand’s government, which lends it on", partner: "The joint company", thai: "The bus company" })}
            {row("Interest and years here", (_, f) => `${FUNDERS[f].loanPct}%, ${FUNDERS[f].loanYears} years${FUNDERS[f].graceYears ? `, ${FUNDERS[f].graceYears} interest only` : ""}`)}
            {row("Lent", (d) => million(d.money.loan))}
            {row("Owners put in", (d, f) => `${million(d.money.ownMoney)}${FUNDERS[f].partnerShare ? `, of it ${m0(d.money.ownMoney * FUNDERS[f].partnerShare)} from the partner` : ""}`)}
            {row("Interest the lender earns", (d) => (d.book.unpaid > 0 ? <span className="is-warn">not repaid</span> : million(d.book.gain)))}
            {row(`Loan covered, times (${FUNDERS.bank.cover} asked)`, (d) => (d.money.cover! < FUNDERS.bank.cover ? <span className="is-warn">{signedTimes(d.money.cover!)}</span> : d.money.cover!.toFixed(1)))}
            {row("Cash that leaves for the partner in ten years", (d, f) => (FUNDERS[f].partnerShare ? million(Math.max(0, d.money.years.reduce((a, y) => a + y.cash, 0)) * FUNDERS[f].partnerShare) : "none"))}
            {words("What it asks for", {
              bank: `A ${ADB_HURDLE_PCT}% economic return, and its rules on people and nature`,
              aid: "The government’s signature, and a loan in foreign money",
              partner: "Up to 49% of the company, and most likely its own buses",
              thai: "Security, and cash that covers the loan from the start",
            })}
          </tbody>
        </table>
      </div>
      <div className="oe-two">
        <p className="os-prose"><b>Size.</b> {lentUsd < 20 ? <>US${lentUsd.toFixed(0)} million is small for ADB, whose usual company loans start at <a href="https://events.development.asia/system/files/materials/2024/08/202408-overview-adb-private-sector-operations.pdf">US$20 million</a>. Its quicker route takes deals <a href="https://www.adb.org/sites/default/files/institutional-document/1185726/fast-annual-report-2025-redacted.pdf">up to US$30 million</a>. Another way is to join several towns, or both roads and today’s line, in one loan.</> : <>US${lentUsd.toFixed(0)} million is within ADB’s usual company loans, which start at <a href="https://events.development.asia/system/files/materials/2024/08/202408-overview-adb-private-sector-operations.pdf">US$20 million</a>.</>}</p>
        <p className="os-prose"><b>Aid.</b> Thailand is <a href="https://webfs.oecd.org/oda/DAClists/DAC%20List%20of%20Aid%20Recipients%20-%202025%20flows.pdf">on the OECD’s list</a> of countries that can receive it. <a href="https://www.jica.go.jp/english/activities/schemes/finance_co/standard/__icsFiles/afieldfile/2026/03/27/20260401_EN.pdf">Japan’s table for April 2026</a> has fixed rates near 3% over 20 to 30 years. The sums here stop at ten, because the buses do. The risk of the yen is not counted.</p>
        <p className="os-prose"><b>A partner from China.</b> At least 51% of a bus company <a href="https://osos.boi.go.th/EN/faq-group/70/Doing-business-in-land-transportation/">must be Thai</a>. China Eximbank once lent Thailand’s finance ministry US$400 million at <a href="https://china.aiddata.org/projects/35096/">3% over 15 years</a>, for up to 85% of contracts with Chinese companies.</p>
        <p className="os-prose is-quiet">The {FUNDERS.bank.loanPct}% of the development bank, the {FUNDERS.partner.loanPct}% of the partner’s loan and the shares lent are <span className="os-guess">assumed</span>. ADB priced its 2020 baht loan to a Thai company <a href="https://www.adb.org/sites/default/files/project-documents/54268/54268-001-xarr-en.pdf">1.8 points over its base rate</a>. The Thai bank’s are typical terms, as on <a href={appPath("/opsim")}>Add buses</a>.</p>
      </div>
    </section>
  );
}

function Owners({ day }: { day: Everyone }) {
  const { choices, money } = day;
  const years = useMemo(() => [5, 7, 10].map((n) => ({ n, ...concession(choices, n) })), [choices]);
  const row = (name: string, a: ReactNode, b: ReactNode) => <tr key={name}><th scope="row">{name}</th><td>{a}</td><td>{b}</td></tr>;
  return (
    <section className="is-wide">
      <h2>Two ways to own it</h2>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="Two ways to own the buses">
        <table className="sea__table oe-funders oe-owners">
          <thead><tr><th scope="col" /><th scope="col">Today’s operator borrows</th><th scope="col">A joint company, half and half</th></tr></thead>
          <tbody>
            {row("Owners", "PKCD", "PKCD and the province (PAO), equal shares until it makes a profit")}
            {row("Own money to find", million(money.ownMoney), `${million(money.ownMoney / 2)} each`)}
            {row("Signs for the loan", "PKCD", "The joint company, with both owners behind it")}
            {row("Runs the buses", "PKCD", "A separate operator chosen by open tender, paid by the kilometre")}
            {row("Pays if riders do not come", "PKCD, then the lender", "Both owners alike, then the lender. The operator is still paid")}
            {row("Pays if buses run late or dirty", "PKCD, through lost riders", "The operator, whose pay is cut")}
            {row("To settle first", "A licence as long as the loan", "Whether the province may hold exactly half")}
          </tbody>
        </table>
      </div>
      <div className="oe-two">
        <div>
          <div className="sea__scroll"><table className="sea__table oe-gains">
            <thead><tr><th scope="col">Right to run for</th><th scope="col" className="is-num">Loan covered, times</th><th scope="col" className="is-num">Owners earn a year</th></tr></thead>
            <tbody>{years.map((y) => <tr key={y.n}><th scope="row">{y.n} years</th><td className="is-num">{y.cover < FUNDERS[choices.funder].cover ? <span className="is-warn">{y.cover.toFixed(2)}</span> : y.cover.toFixed(2)}</td><td className="is-num">{y.ownerReturn === null ? <span className="is-warn">a loss</span> : `${y.ownerReturn.toFixed(0)}%`}</td></tr>)}</tbody>
          </table></div>
          <p className="os-prose is-quiet">With riders in place from the first day. The loan is squeezed to end with the right to run, and a bus is worth nothing after it.</p>
        </div>
        <p className="os-prose"><b>The licence.</b> The Department of Land Transport gives a fixed route for <a href="https://www.eria.org/uploads/media/RURB_2018_Chapter_9_Road_Passenger_Thailand.pdf">seven years, renewable</a>. So a longer right to run is not the province’s alone to give. The province does hold <a href={TDRI_BUS}>licences for three routes of its own</a> and already pays a private company to drive its 24 electric buses, about ฿1.65 million a bus each year.</p>
        <p className="os-prose"><b>The province as an owner.</b> The Supreme Administrative Court has accepted a <a href="https://so03.tci-thaijo.org/index.php/JPG/article/download/300451/194866/1414106">company set up by Rayong’s PAO</a>. An older law asked for <a href="https://cuir.car.chula.ac.th/bitstream/123456789/74033/6/Sombat_pr_ch5_p.pdf">more than half the shares and the Interior Minister’s approval</a> when private owners join. A lawyer has to say whether that still holds, because half and half would not meet it.</p>
        <p className="os-prose"><b>What the operator is paid for.</b> Four things that can be measured: the gap between buses kept to {choices.headway} minutes, trips run against trips promised, buses clean and charged at the start of the day, and riders counted at the door. The trackers already on the buses can measure the first two.</p>
      </div>
    </section>
  );
}

function Basis({ c, set }: { c: Choices; set: (change: Partial<Choices>) => void }) {
  const other = useMemo(() => everyone({ ...c, filled: !c.filled }), [c]);
  return (
    <section className="is-wide">
      <h2>What this rests on</h2>
      <div className="os-choice oe-flights">
        <span id="oe-flights">Flights</span>
        <div className="sea__seg" role="group" aria-labelledby="oe-flights">
          {([[false, "As listed"], [true, "Gaps filled"]] as const).map(([v, words]) => <button key={words} type="button" aria-pressed={c.filled === v} onClick={() => set({ filled: v })}>{words}</button>)}
        </div>
      </div>
      <ul className="os-notes">
        <li><b>The flights:</b> one captured list, averaged over the week and held to the airport’s {AOT_YEAR.year} average day. It has no landings from 14:00 to 18:00, which is a hole in the list and not a quiet spell. {c.filled ? "With the hole left open" : "With the hole filled from the hours beside it, for the same day’s total,"} the fleet is {other.fleet}. A day in high season is busier.</li>
        <li><b>Two direct buses that do not exist:</b> today’s Smart Bus reaches Patong by the beaches in 90 minutes, and the Old Town is served by another company’s bus, 8411. <span className="os-guess">Assumed.</span></li>
        <li><b>Who goes where:</b> of the places to stay this site lists in the two areas, 814 are in Patong and 411 in the Old Town, so two in three go to Patong. The two together are 39% of the {n0(3178)} places on the island. Everybody else would have to change there, and residents are counted like visitors. <span className="os-guess">Assumed.</span></li>
        <li><b>The road:</b> {ROAD.patong.km} km and {Math.round(ROAD.patong.freeFlowMin)} minutes to Patong when empty, {ROAD.oldtown.km} km and {Math.round(ROAD.oldtown.freeFlowMin)} minutes to the Old Town (streets from OpenStreetMap). A quarter more in traffic, 70% more from 16:00 to 19:00. <span className="os-guess">Assumed.</span></li>
        <li><b>When a bus leaves:</b> passengers reach the kerb 20 to 45 minutes after landing. A bus goes when it is full, and never more than {c.headway} minutes after the one before, from the day’s first passenger to its last. Loading takes {LOADING_MIN} minutes and turning round {TURNAROUND_MIN}. <span className="os-guess">Assumed.</span></li>
        <li><b>Riding back:</b> {c.back === 1 ? "as many go back as come out" : `${Math.round(c.back * 100)} go back for every 100 who come out`}, and at most {BACK_FULL * 100}% of the seats going back can sell. The shares at Stansted and Bristol are of people on their way to a plane. <span className="os-guess">Assumed.</span></li>
        <li><b>The same promise to Rawai:</b> one bus every {c.headway} minutes on today’s Smart Bus road would take {Math.ceil((RAWAI.fwd + RAWAI.rev + TURNAROUND_MIN) / c.headway)} buses at the timetable’s own running times. It has {FLEET_TODAY} on the road now.</li>
        <li><b>The coach:</b> ฿8.3 million, from Greenbus in Chiang Mai, which paid <a href="https://www.chiangmaicitylife.com/citynews/general/greenbus-launches-first-electric-fleet/">nearly ฿100 million for 12 electric buses</a> in November 2025, and ฿0.5 million for a share of a charger. That is on the safe side: one report says <a href={GREENBUS}>about ฿7 million a bus, with {KINDS.coach.seats} seats</a>, so the ฿100 million seems to hold the chargers too. The province paid about <a href={TDRI_BUS}>฿8.8 million</a> for each of its own, charging station included.</li>
        <li><b>The battery:</b> one new one in {DEFAULTS.busYears} years, saved up for year by year. {KINDS[c.kind].batteryKwh} kWh at <a href="https://about.bnef.com/insights/clean-transport/lithium-ion-battery-pack-prices-fall-to-108-per-kilowatt-hour-despite-rising-metal-prices-bloombergnef/">US${BATTERY_USD_PER_KWH}, the world average</a> in December 2025, is {million(batteryBaht(c.kind))} at ฿{BAHT_PER_USD} to the dollar.</li>
        <li><b>The slower trip:</b> {LONGER_MIN} minutes more from door to door, at ฿{HOUR_BAHT} an hour, and ฿{LAST_LEG_BAHT} for the last stretch from the stop. <span className="os-guess">Assumed.</span></li>
        <li><b>Who switches:</b> everybody here leaves a taxi with {DEFAULTS.perTaxi} people in it, and the taxi’s empty drive back is not counted. The taxi drivers’ lost work is not in the sums, and ADB will ask about it. <span className="os-guess">Assumed.</span></li>
        <li><b>Riders here are a choice, not a model:</b> the slider asks what it would take. The forecast says what might happen. Nobody has asked the passengers.</li>
      </ul>
    </section>
  );
}

export function OpsimCase() {
  return (
    <SeaFrame place="case" title="The case for electric buses" className="os">
      {(room) => <Page {...room} />}
    </SeaFrame>
  );
}
