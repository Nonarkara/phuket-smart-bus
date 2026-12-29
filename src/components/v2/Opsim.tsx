/**
 * /opsim: add buses to the airport line, and lend the money for them. Laid out
 * like Now: the island above, the graph under it, the words at each end. The
 * graph is each added bus on its own, what it costs beside what it brings back,
 * and under it how the computer chose its hours. Then the reader sits in one of
 * three lenders' chairs and sees whether the deal holds.
 * Under that: the ten years added up, one bus's costs, the three lenders side by side, the
 * years of cash, what can go wrong, the case for the island, and every
 * assumption with its source, open to change. All money is by estimate.
 */
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AOT_YEAR, bestDeal, co2Saved, CURVE, dealOf, DEFAULTS, demandScale, fareNeeded, FLEET_TODAY, KG_PER_KWH, KG_PER_LITRE, KM_PER_BUS_DAY, LENDERS, loanBook, MAX_ADDED, oneMore, pays, planOf, profitOf, riderGain, ridersToPay, runningCost, scoreOf, SEATS_OF, stopAt, stressed, supportNeeded,
  type Case, type Deal, type Inputs, type LenderId, type LoanBook, type OneMore, type Plan, type Profit,
} from "../../engine/fleetInvest";
import { DEMAND_SCALE } from "../../engine/demandSupplyEngine";
import { DIESEL } from "../../engine/tripCost";
import { AIRPORT_PUBLISHED } from "../../engine/publishedRunning";
import { hhmm } from "@shared/insights";
import { appPath } from "../../lib/paths";
import { BusColumns, RoadBand } from "./OpsimDrawing";
import { gain, leftOf, MoneyPairs, SearchDay, searchTo, tenth } from "./OpsimEach";
import { ROUND_TRIPS_PER_BUS } from "../../engine/fleetCurve";
import { COST_INK, COST_NAMES, MoneyChart } from "./OpsimMoney";
import { SeaFrame, type Room } from "./SeaFrame";
import "@fontsource/kanit/thai-500.css";
import "./opsim.css";

const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const about = (n: number) => n0(n >= 10_000 ? Math.round(n / 1000) * 1000 : n >= 1000 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10);
const signed = (n: number, text: string) => (n < 0 ? `−${text}` : text);
const million = (n: number) => signed(Math.round(n / 1e5), `฿${(Math.round(Math.abs(n) / 1e5) / 10).toFixed(1)} million`);
const m1 = (n: number) => signed(Math.round(n / 1e4), (Math.abs(n) / 1e6).toFixed(2));
const buses = (n: number) => `${n} ${n === 1 ? "bus" : "buses"}`;
const dateOf = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const pct = (n: number | null) => (n === null ? "none" : `${n.toFixed(1)}%`);

type Set = (change: Partial<Inputs>) => void;

function Slider({ id, label, shown, value, min, max, step, onChange }: { id: string; label: string; shown: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void }) {
  return (
    <label className="os-slider" htmlFor={id}>
      <span>{label} <b>{shown}</b></span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="os-choice">
      <span id={`os-${label}`}>{label}</span>
      <div className="sea__seg" role="group" aria-labelledby={`os-${label}`}>
        {options.map(([v, words]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{words}</button>)}
      </div>
    </div>
  );
}

const service = (i: Inputs) => (i.service === "recorded" ? CURVE.today : CURVE.published);
const ridersWord = (d: number) => (d === 1 ? "as modelled" : `${d}× the model`);

/** The answer at half and at double the riders, because riders are the least certain thing here. */
function Range({ i }: { i: Inputs }) {
  const [half, double, filled] = useMemo(() => [planOf({ ...i, demand: 0.5 }), planOf({ ...i, demand: 2 }), planOf({ ...i, flights: i.flights === "listed" ? "filled" : "listed" })].map((p) => (p.best ? FLEET_TODAY + p.best : "no added bus")), [i]);
  return <p className="os-range is-quiet">Riders are modelled. Sweet spot with half of them: {half}. With double: {double}. With {i.flights === "listed" ? "the missing flight hours filled" : "the flights as listed"}: {filled}.</p>;
}

/** One sentence: does this fleet pay, and if not, what would make it. */
function Verdict({ plan, added, chosen }: { plan: Plan; added: number; chosen: Case }) {
  const i = plan.inputs;
  const need = useMemo(() => fareNeeded(i, added), [i, added]);
  if (!added) return <p>Move the slider to add a bus. {plan.best ? <><b>Up to {plan.best} more</b> would pay for themselves.</> : <>At ฿{i.fare} no added bus pays for itself.</>}</p>;
  if (pays(i, chosen)) {
    return <p><b>{chosen.value < 0 ? `The loan is covered. The owner earns ${pct(chosen.ownerReturn)}, just under the ${i.ownerPct}% asked.` : added === 1 ? "This bus pays its loan and its owner." : "These buses pay their loan and their owner."}</b> {added < plan.best ? `So would up to ${FLEET_TODAY + plan.best}.` : added > plan.best ? `The last ${added - plan.best === 1 ? "one is" : `${added - plan.best} are`} carried by the ones before.` : chosen.value < 0 ? "" : "The next one would not pay for itself."}{plan.bankLimit > Math.max(added, plan.best) ? ` The loan stays covered up to ${FLEET_TODAY + plan.bankLimit} buses.` : ""}</p>;
  }
  if (chosen.cover !== null && chosen.cover >= i.cover) return <p><b className="is-warn">At ฿{i.fare} {added === 1 ? "this bus repays" : "these buses repay"} the loan but not the owner’s {i.ownerPct}% a year.</b> {need ? <>At <b>฿{need}</b> they would.</> : "No fare up to ฿300 would."}</p>;
  return <p><b className="is-warn">Fares at ฿{i.fare} do not pay for {added === 1 ? "this bus" : "these buses"}.</b> {need ? <>At <b>฿{need}</b> they would.</> : "No fare up to ฿300 would."}</p>;
}

/** A slider with a button for one more and one less, for a number that is counted one by one. */
function BusPicker({ added, onChange }: { added: number; onChange: (n: number) => void }) {
  return (
    <div className="os-picker">
      <div>
        <label htmlFor="os-buses">Buses to add <b>{added}</b></label>
        <button type="button" aria-label="One bus fewer" disabled={added === 0} onClick={() => onChange(added - 1)}>−</button>
        <button type="button" aria-label="One bus more" disabled={added === MAX_ADDED} onClick={() => onChange(added + 1)}>+</button>
      </div>
      <input id="os-buses" type="range" min={0} max={MAX_ADDED} step={1} value={added} aria-valuetext={`${added}`} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function Facts({ chosen, i }: { chosen: Case; i: Inputs }) {
  const none = chosen.added === 0;
  const thin = chosen.cover !== null && chosen.cover < i.cover;
  const year = chosen.years[0]!;
  const facts: [string, string, string, boolean][] = [
    ["Loan covered", none || chosen.cover === null ? "no loan" : `${signed(chosen.cover, Math.abs(chosen.cover).toFixed(2))} times`, `in its thinnest year. This lender asks for ${i.cover}`, thin],
    ["Cash left, year 1", none ? "none" : million(year.cash), "after running costs, loan and tax", year.cash < 0],
    ["Owner’s return", none ? "none" : pct(chosen.ownerReturn), `a year. This page asks for ${i.ownerPct}%`, !none && !pays(i, chosen) && (chosen.ownerReturn ?? -1) < i.ownerPct],
    ["Owner’s money back", none ? "none" : chosen.paybackYears === null ? "never" : `in ${chosen.paybackYears.toFixed(1)} years`, `of the ${i.busYears} a bus lasts`, !none && chosen.paybackYears === null],
  ];
  return (
    <dl className="os-facts" aria-live="polite">
      {facts.map(([name, value, note, bad]) => <div key={name}><dt>{name}</dt><dd className={bad ? "is-warn" : undefined}>{value}</dd><dd className="is-quiet">{note}</dd></div>)}
    </dl>
  );
}

// ── the lender's chair ────────────────────────────────────────────────────

const LENDER_NAMES: [LenderId, string][] = [["small", "Small bank"], ["big", "Big bank"], ["development", "Development bank"]];
const LENDER_AIM: Record<LenderId, string> = {
  small: "Short loans at a high rate. It wants its money back in four years.",
  big: "Longer loans at a company rate. It earns more by waiting.",
  development: "Cheap, patient money, and a grant for part of the price. It counts riders’ savings and CO₂, not only interest.",
};

const dealWords = (deal: Deal, i: Inputs, c: Case, book: LoanBook): [string, string] => {
  switch (deal) {
    case "none": return ["No deal yet.", "Add a bus and lend some of its price."];
    case "unpaid": return ["No deal.", `The fares leave ${million(book.unpaid)} of the loan and its interest unpaid.`];
    case "late": return ["No deal.", `The company would pay late in ${book.lateMonths} months.`];
    case "thin": return ["No deal.", `The fares cover the payments ${c.cover!.toFixed(2)} times in the thinnest year. This lender asks for ${i.cover}.`];
    case "owner": return ["No deal.", "The bank is repaid, but the owner never sees its own money again."];
    case "yes": return ["Deal.", (c.ownerReturn ?? 0) < i.ownerPct * 0.95 ? `But the owner earns only ${pct(c.ownerReturn)} a year.` : ""];
  }
};

function Chair({ narrow, seat, sit, i, set, chosen, plan, setAdded }: { narrow: boolean; seat: LenderId; sit: (id: LenderId) => void; i: Inputs; set: Set; chosen: Case; plan: Plan; setAdded: (n: number) => void }) {
  const now = plan.inputs;
  const book = useMemo(() => loanBook(now, chosen), [now, chosen]);
  const best = useMemo(() => bestDeal(seat, now, plan.cases.map((c) => c.ridersPerDay)), [seat, now, plan]);
  const deal = dealOf(now, chosen, book);
  const score = scoreOf(seat, now, chosen, book);
  const [head, why] = dealWords(deal, now, chosen, book);
  const kind = seat === "development";
  const top = best !== null && deal === "yes" && score >= best.score * 0.995;
  return (
    <section className={`os-chair ${narrow ? "is-narrow" : ""}`} aria-label="The lender">
      <div>
        <div className="os-choice">
          <span id="os-seat">You are the</span>
          <div className="sea__seg" role="group" aria-labelledby="os-seat">
            {LENDER_NAMES.map(([id, words]) => <button key={id} type="button" aria-pressed={id === seat} onClick={() => sit(id)}>{words}</button>)}
          </div>
        </div>
        <p className="is-quiet">{LENDER_AIM[seat]} <a href="#os-lenders">Typical terms, not an offer</a></p>
      </div>
      <div className="os-levers">
        <Slider id="os-share" label="You lend" shown={`${i.loanShare}%`} value={i.loanShare} min={0} max={90} step={5} onChange={(loanShare) => set({ loanShare })} />
        <Slider id="os-rate" label="Interest" shown={`${i.loanPct}%`} value={i.loanPct} min={0.5} max={15} step={0.05} onChange={(v) => set({ loanPct: Math.round(v * 100) / 100 })} />
        <Slider id="os-years" label="Paid back in" shown={`${i.loanYears} years`} value={i.loanYears} min={2} max={i.busYears} step={1} onChange={(loanYears) => set({ loanYears })} />
      </div>
      <div className="os-deal" aria-live="polite">
        <p><b className={deal === "yes" ? "is-good" : deal === "none" ? undefined : "is-warn"}>{head}</b> {why}
          {deal !== "none" && <> You lend {million(book.lent)} and get back {book.received < 1 ? "nothing" : million(book.received)}{book.gain >= 0 ? <>, <b>{million(book.gain)} more</b></> : <>, <b className="is-warn">{million(-book.gain)} less</b></>}.</>}
        </p>
        {kind && deal !== "none" && <p>Your share of the good done in {now.busYears} years: <b>{million(score)}</b> in riders’ savings and CO₂.</p>}
        <p className="os-under">
          {best === null
            ? <span className="is-quiet">No number of buses makes a deal at these terms.</span>
            : top ? <span>This is the best deal at these terms.</span>
            : <button type="button" className="sea__link" onClick={() => { setAdded(best.added); set({ loanShare: best.loanShare }); }}>Show the best deal at these terms</button>}
        </p>
      </div>
    </section>
  );
}

function Page({ w, h, tall }: Room) {
  const [i, setI] = useState<Inputs>(DEFAULTS);
  const set: Set = (change) => setI((old) => ({ ...old, ...change }));
  const [seat, setSeat] = useState<LenderId>("big");
  const sit = (id: LenderId) => { setSeat(id); set(LENDERS[id]); };
  const slow = useDeferredValue(i);
  const plan = useMemo(() => planOf(slow), [slow]);
  const [added, setAdded] = useState(() => Math.max(1, planOf(DEFAULTS).best));
  const chosen = plan.cases[added]!;
  const profit = useMemo(() => profitOf(slow, chosen), [slow, chosen]);
  const rows = useMemo(() => oneMore(slow, plan.cases), [slow, plan]);
  const stop = stopAt(rows);
  const { playing, play, halt } = useAdding(stop, setAdded);
  const pick = (n: number) => { halt(); setAdded(n); };
  const steps = useMemo(() => searchTo(Math.min(CURVE.scales.at(-1)!, demandScale(slow)), added), [slow, added]);
  const gutter = tall ? 20 : 28;
  const inner = w - gutter * 2;
  const side = w < 1200 ? 236 : 262;
  const bandH = Math.round(Math.max(230, Math.min(330, h * 0.29)));

  // The road shows the buses as close as this many departures can put them, over the hours the line runs.
  const trips = service(slow).southbound + 2 * added;
  const everyMin = (15.25 * 60) / Math.max(1, trips - 1);
  const road = (rw: number, rh: number, left: number, right: number, top: number) => (
    <RoadBand width={rw} height={rh} left={left} right={right} top={top} gapShare={everyMin / AIRPORT_PUBLISHED.fwd} label={`The airport road with a bus every ${Math.round(everyMin)} minutes each way, evenly spaced.`} />
  );
  const from = plan.fromAirport[added]!;
  const riders = (n: number, where: string) => (
    <div className="os-riders">
      <p><b>{added ? about(n) : "0"} more riders a day</b></p>
      <p>{where}</p>
      <p className="is-quiet">by estimate</p>
    </div>
  );
  const picker = <BusPicker added={added} onChange={pick} />;
  const find = <button type="button" className="os-play" onClick={playing ? halt : play}>{playing ? "Stop" : "Find the right number"}</button>;
  const start = (
    <section className="os-end" aria-label="The buses">
      <span className="sea__figure">{FLEET_TODAY + added}</span>
      <p><b>buses on the airport line</b></p>
      <p className="is-quiet">{added ? `${added} more than today’s ${FLEET_TODAY}` : "what today’s timetable needs"}</p>
      {!tall && picker}
      {added > 0 && <p><b>{million(chosen.capital)}</b> to buy them</p>}
      {added > 0 && <p className="is-quiet">loan {million(chosen.loan)}, own money {million(chosen.ownMoney)}{chosen.grant > 0 && `, grant ${million(chosen.grant)} never paid back`}</p>}
      {!tall && find}
    </section>
  );
  const finish = (
    <section className="os-end" aria-label="What comes back">
      <Return rows={rows.slice(0, added)} profit={profit} i={slow} />
      {added > 0 && <ReturnRange i={slow} added={added} />}
      <div className="os-levers">
        <Slider id="os-fare" label="Fare" shown={`฿${i.fare}`} value={i.fare} min={60} max={200} step={5} onChange={(fare) => { halt(); set({ fare }); }} />
        <Slider id="os-riders" label="Riders" shown={ridersWord(i.demand)} value={i.demand} min={0.5} max={2} step={0.1} onChange={(d) => { halt(); set({ demand: Math.round(d * 10) / 10 }); }} />
      </div>
    </section>
  );
  const money = (cw: number, pairs: number) => (
    <div className="os-each">
      <Sum rows={rows} added={added} stop={stop} i={slow} playing={playing} />
      <MoneyPairs rows={rows} added={added} years={slow.busYears} width={cw} height={pairs} onPick={pick} />
      <p className="os-key">
        <span className="is-quiet">Over {slow.busYears} years, ฿ million, by estimate:</span>
        <span><i style={{ background: COST_INK.purchase }} />buying it</span>
        <span><i style={{ background: COST_INK.repairs }} />running, interest, tax</span>
        <span><i />fares</span>
      </p>
    </div>
  );
  const hours = (cw: number, day: number) => (
    <div className="os-each">
      <h2 className="os-how">How the computer picks its hours</h2>
      <p>{tries(steps, slow.power)}</p>
      <SearchDay steps={steps} width={cw} height={day} />
      <p className="os-key"><span><i className="is-missed" />people at the airport no bus carries, by the hour, on a modelled Thursday</span><span><i className="is-was" />before any bus is added</span></p>
    </div>
  );
  const chair = <Chair narrow={w < 1300} seat={seat} sit={sit} i={i} set={set} chosen={chosen} plan={plan} setAdded={pick} />;

  return (
    <>
      {tall ? (
        <div className="os-top is-tall">
          {money(inner, 220)}
          <section className="os-end" aria-label="How many buses">{picker}{find}</section>
          {finish}
          {start}
          {hours(inner, 150)}
          {chair}
          <div className="os-road-of">{road(w, 170, 48, 48, 12)}</div>
          <div className="os-pair">{riders(from, "from the airport")}{riders(chosen.ridersPerDay - from, "to the airport")}</div>
        </div>
      ) : (
        <div className="os-top">
          <div className="os-band">
            {road(w, bandH, side + 10, side + 10, 6)}
            {riders(from, "from the airport")}
            {riders(chosen.ridersPerDay - from, "to the airport")}
          </div>
          <div className="os-row" style={{ gridTemplateColumns: `${side - 28}px minmax(0, 1fr) ${side - 28}px`, columnGap: 36 }}>
            {start}
            <div className="os-mid">{money(w - gutter * 2 - (side - 28) * 2 - 72, Math.round(Math.max(170, Math.min(300, h - 58 - bandH - 416))))}{hours(w - gutter * 2 - (side - 28) * 2 - 72, 138)}</div>
            {finish}
          </div>
          {chair}
        </div>
      )}
      <Facts chosen={chosen} i={slow} />
      <div className="sea__body">
        <TenYears plan={plan} added={added} chosen={chosen} profit={profit} width={inner} />
        <OneBus i={slow} chosen={chosen} plan={plan} />
        <Lenders i={slow} plan={plan} />
        <EachBus plan={plan} added={added} width={inner} onPick={pick} />
        <BankPage plan={plan} chosen={chosen} />
        <Stress i={slow} added={added} chosen={chosen} best={plan.best} />
        <Beyond plan={plan} added={added} chosen={chosen} />
        <Assumptions i={i} set={set} reset={() => { setSeat("big"); setI(DEFAULTS); }} />
        <Riders i={slow} />
        <div className="sea__foot"><p>Everything here is by estimate, in today’s prices. The operator’s own accounts and a week of counted riders would replace the assumptions.</p><a href={appPath("/opsim/day")}>Which hours need a bus</a></div>
      </div>
    </>
  );
}

const STEP_MS = 1700;
/** Adds buses one at a time, tries the one that would lose money, and steps back. Straight to the answer for a reader who asked for less motion. */
function useAdding(stop: number, setAdded: (n: number) => void) {
  const [at, setAt] = useState<number | null>(null);
  const halt = () => setAt(null);
  const play = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setAdded(stop);
    setAdded(0);
    setAt(0);
  };
  useEffect(() => {
    if (at === null) return;
    const wait = Math.min(STEP_MS, 15_000 / (stop + 2));
    const t = setTimeout(() => {
      const over = at > stop || at === MAX_ADDED;
      setAdded(over ? stop : at + 1);
      setAt(over ? null : at + 1);
    }, at > stop ? 2 * STEP_MS : at === 0 ? wait / 2 : wait);
    return () => clearTimeout(t);
  }, [at, stop, setAdded]);
  return { playing: at !== null, play, halt };
}

const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** The sum for the last bus added, and what the next one would do. */
function Sum({ rows, added, stop, i, playing }: { rows: OneMore[]; added: number; stop: number; i: Inputs; playing: boolean }) {
  const now = rows[Math.max(0, added - 1)]!;
  const next = rows[added];
  const left = leftOf(now);
  // The first buses are often alike. Say why, or the equal columns look like a mistake.
  const alike = rows.findIndex((r) => Math.abs(r.riders - rows[0]!.riders) > 0.5);
  const full = rows[0]!.riders / SEATS_OF[i.power];
  const whole = alike > 1 && added > 1 && added <= alike && Math.abs(full - Math.round(full)) < 0.03 && full >= 1;
  return (
    <div className="os-sum" aria-live={playing ? "off" : "polite"}>
      <h2>Over {i.busYears} years, the {now.n === 1 ? "first" : nth(now.n)} added bus {added ? "costs" : "would cost"} <b>{million(now.spent)}</b> and {added ? "brings" : "bring"} back <b className="is-money">{now.back < 5e4 ? "nothing" : million(now.back)}</b>.</h2>
      <p>
        {i.rampMonths === 0 && <>About {Math.round(now.riders)} more riders a day × ฿{i.fare} × {i.daysPerYear} days × {i.busYears} years. </>}
        {added > 0 && (left === 0 ? <b>It just breaks even. </b> : <b className={left < 0 ? "is-warn" : undefined}>{million(Math.abs(left))} {left < 0 ? "lost" : "left over"}. </b>)}
        {added > 0 && next && added === stop && leftOf(next) < 0 && <>The next would lose {million(-leftOf(next))}.</>}
        {whole && <> The first {alike} come out alike because each would fill {Math.round(full)} of its {2 * ROUND_TRIPS_PER_BUS} trips a day.</>}
        {added > stop && <>{stop ? `The ${stop === 1 ? "first" : nth(stop)} was the last to pay its way.` : "Not even the first pays its way."}</>}
      </p>
    </div>
  );
}

/** What the search did for the last bus, in one sentence. */
function tries(steps: ReturnType<typeof searchTo>, power: Inputs["power"]): string {
  const now = steps.at(-1)!;
  if (!now.bus) return "Add a bus and it tries every quarter of an hour of the day.";
  if (!now.own.length) return "No free time is left for another bus.";
  const most = Math.max(...now.tried.map((t) => t.gain));
  const [first, second] = now.own.map(hhmm);
  // The search fills 25-seat buses. The bus on this page may hold fewer.
  const seats = SEATS_OF[power] / SEATS_OF.diesel;
  const one = Math.round(most * seats);
  const both = Math.round((now.riders - steps.at(-2)!.riders) * seats);
  return `Bus ${now.bus}: ${now.tried.length} times of day tried. Leaving at ${first} picks up the most, about ${one} people there and back.${second ? both - one < 1 ? ` For a second trip nobody is left.` : ` A second trip at ${second} adds about ${both - one}.` : ""}`;
}

/** The same buses at half and at double the modelled riders, because riders are the least certain thing here. */
function ReturnRange({ i, added }: { i: Inputs; added: number }) {
  const [half, double] = useMemo(() => [0.5, 2].map((demand) => {
    const at = { ...i, demand };
    const end = profitOf(at, planOf(at).cases[added]!).sofar.at(-1)!;
    return tenth(end.fares - end.total);
  }), [i, added]);
  const words = (n: number) => (n === 0 ? "it breaks even" : <b className={n < 0 ? "is-warn" : undefined}>{million(Math.abs(n))} {n < 0 ? "lost" : "left"}</b>);
  return <p className="os-if">With half the modelled riders: {words(half)}. With twice as many: {words(double)}.</p>;
}

/** The figure at the far end: what all the added buses leave, once everything is paid. */
function Return({ rows, profit, i }: { rows: OneMore[]; profit: Profit; i: Inputs }) {
  if (!rows.length) return <><strong className="sea__figure is-word">No bus</strong><p>added, so nothing spent and nothing back</p></>;
  const end = profit.sofar.at(-1)!;
  const left = leftOf({ back: end.fares, spent: end.total });
  const text = Math.abs(left) >= 1e7 ? `${left < 0 ? "−" : "+"}${n0(Math.abs(left) / 1e6)}` : gain(left);
  return (
    <>
      <strong className={`sea__figure ${left < 0 ? "is-warn" : ""} ${text.length > 4 ? "is-long" : ""}`}>{text}</strong>
      <p><b>million baht {left < 0 ? "lost" : "left"} after {i.busYears} years,</b> by estimate</p>
      <p className="is-quiet">{million(end.total)} spent on {rows.length === 1 ? "it" : `all ${rows.length}`}, {million(end.fares)} back. {profit.month === null ? "Never in profit." : `In profit after ${(profit.month / 12).toFixed(1)} years.`}</p>
    </>
  );
}

/** Everything spent and everything earned by all the added buses, year by year. */
function TenYears({ plan, added, chosen, profit, width }: { plan: Plan; added: number; chosen: Case; profit: Profit; width: number }) {
  if (!added) return null;
  const i = plan.inputs;
  return (
    <section className="is-wide">
      <h2>{added === 1 ? "The added bus" : `All ${added} added buses`}, year by year</h2>
      <div className="os-say"><Verdict plan={plan} added={added} chosen={chosen} /></div>
      <div className="os-chart"><MoneyChart profit={profit} energyName={i.power === "electric" ? "Electricity" : "Diesel"} loanYears={chosen.loan ? Math.min(i.loanYears, i.busYears) : null} width={width} height={380} /></div>
      {profit.month !== null && <p className="is-quiet">In profit from month {profit.month}, after {about(profit.roundTrips!)} round trips.</p>}
    </section>
  );
}

// ── one bus, the lenders, each bus ────────────────────────────────────────

function OneBus({ i, chosen, plan }: { i: Inputs; chosen: Case; plan: Plan }) {
  if (!chosen.added) return null;
  const run = runningCost(i);
  const n = chosen.added * i.busYears;
  const sum = (key: "interest" | "tax" | "fares") => chosen.years.reduce((a, y) => a + y[key], 0) / n;
  const costs = ([["purchase", (chosen.capital - chosen.grant) / n], ["energy", run.energy], ["driver", run.driver], ["repairs", run.repairs], ["insurance", run.insurance], ["interest", sum("interest")], ["tax", sum("tax")]] as const).map(([id, baht]) => ({ id, baht: baht / 12 }));
  const total = costs.reduce((a, c) => a + c.baht, 0);
  const fares = sum("fares") / 12;
  const peak = Math.max(total, fares);
  const last = plan.buses[chosen.added - 1]!;
  const bar = (key: string, name: string, baht: number, start: number, ink: string, strong = false) => (
    <li key={key} className={strong ? "is-strong" : undefined}>
      <span>{name}</span>
      <span className="os-bar"><i style={{ marginLeft: `${(start / peak) * 100}%`, width: `${(baht / peak) * 100}%`, background: ink }} /></span>
      <span className="is-num">฿{n0(baht)}</span>
    </li>
  );
  let start = 0;
  return (
    <section>
      <h2>One added bus, in a usual month</h2>
      <ul className="os-bars">
        {bar("fares", "Fares", fares, 0, "var(--bus)", true)}
        {costs.map((c) => { const at = start; start += c.baht; return bar(c.id, c.id === "energy" ? (i.power === "electric" ? "Electricity" : "Diesel") : COST_NAMES[c.id], c.baht, at, COST_INK[c.id]); })}
        {bar("all", "All costs", total, 0, "var(--paper)", true)}
      </ul>
      <p className="os-prose is-quiet">The purchase, interest and tax are spread over the {i.busYears} years a bus lasts. This is the average of the {buses(chosen.added)} added. The last one brings ฿{n0((last.fares) / 12)} a month in fares.</p>
    </section>
  );
}

function Lenders({ i, plan }: { i: Inputs; plan: Plan }) {
  const rows = useMemo(() => {
    const riders = plan.cases.map((c) => c.ridersPerDay);
    return LENDER_NAMES.map(([id, name]) => {
      const mine = { ...i, ...LENDERS[id] };
      const best = bestDeal(id, mine, riders);
      const at = best && { ...mine, loanShare: best.loanShare };
      const c = at && planOf(at).cases[best.added]!;
      return { id, name, terms: LENDERS[id], best, c, book: c && loanBook(at, c), month: c && profitOf(at, c).month, tonnes: c && co2Saved(at, c.added, c.ridersPerYear) * i.busYears };
    });
  }, [i, plan]);
  const line = (name: string, cell: (r: (typeof rows)[number]) => ReactNode) => <tr key={name}><th scope="row">{name}</th>{rows.map((r) => <td key={r.id} className="is-num">{cell(r)}</td>)}</tr>;
  const none = <span className="is-warn">no deal</span>;
  return (
    <section id="os-lenders">
      <h2>What each lender would do</h2>
      <div className="sea__scroll" tabIndex={0} role="region" aria-label="The three lenders">
        <table className="sea__table os-lenders">
          <thead><tr><th scope="col">Best deal at its usual terms</th>{rows.map((r) => <th key={r.id} scope="col" className="is-num">{r.name}</th>)}</tr></thead>
          <tbody>
            {line("Interest a year", (r) => `${r.terms.loanPct}%`)}
            {line("Paid back in", (r) => `${r.terms.loanYears} years`)}
            {line("Grant towards the price", (r) => (r.terms.grantShare ? `${r.terms.grantShare}%` : "none"))}
            {line("Buses it pays for", (r) => (r.best ? <b>{r.best.added} more</b> : none))}
            {line("It lends, ฿ million", (r) => (r.book ? (r.book.lent / 1e6).toFixed(1) : none))}
            {line("It earns, ฿ million", (r) => (r.book ? (r.book.gain / 1e6).toFixed(1) : none))}
            {line("Left for the owner a year", (r) => (r.c ? pct(r.c.ownerReturn) : none))}
            {line("Buses in profit from", (r) => (!r.c ? none : r.month ? `month ${r.month}` : "never"))}
            {line("Riders added a year", (r) => (r.c ? about(r.c.ridersPerYear) : none))}
            {line(`CO₂ over ${i.busYears} years`, (r) => (r.tonnes == null ? none : r.tonnes >= 0 ? `${about(r.tonnes)} t less` : <span className="is-warn">{about(-r.tonnes)} t more</span>))}
          </tbody>
        </table>
      </div>
      <p className="os-prose is-quiet">
        Three types of lender, not offers from any bank. A deal means every payment is made on time, with the cover the lender asks for, and the owner gets at least its own money back. The company pays only from the added buses’ fares. Small bank: 4 points over Krungsri’s <a href={MLR}>retail rate of 6.67%</a>, as its <a href="https://www.krungsri.com/getmedia/2d7e195d-38db-48a8-94af-e6c62a62540d/interest-rates-loans-04032026-en">March 2026 list</a> does. Four years is assumed.
        Big bank: <a href="https://wri-india.org/sites/default/files/WP_Ebus%20Financing%2010th%20Sep%20V2%201.pdf">5 to 7 years</a> is usual for electric buses in India. Development bank: ADB lent Kyrgyzstan’s government <a href="https://www.adb.org/sites/default/files/project-documents/54123/54123-001-rrp-en.pdf">at 1 to 1.5% over 32 years</a> for 120 electric buses and <a href="https://www.adb.org/news/adb-approves-51-million-battery-electric-bus-project-kyrgyz-republic">gave as much again as a grant</a>. A company would get less: 3%, ten years, two of them interest only, and a 25% grant are assumed.
      </p>
    </section>
  );
}

function EachBus({ plan, added, width, onPick }: { plan: Plan; added: number; width: number; onPick: (n: number) => void }) {
  const show = Math.max(20, added);
  const seen = useMemo(() => ({ ...plan, buses: plan.buses.slice(0, show) }), [plan, show]);
  return (
    <section className="is-wide">
      <h2>What each bus is worth to its riders and the island</h2>
      <div className="os-chart"><BusColumns plan={seen} added={added} fleetToday={FLEET_TODAY} width={width} height={320} onPick={onPick} /></div>
      <p className="os-key">
        <span className="is-quiet">A year, by estimate:</span>
        <span><i className="is-fares" />fares its riders pay</span>
        <span><i className="is-gain" />what riders save on taxis, and the CO₂</span>
        <span><i className="is-cost" />what one bus must earn with this lender, ฿{(plan.yearlyCost / 1e6).toFixed(1)} million, the owner’s {plan.inputs.ownerPct}% included</span>
      </p>
      <Range i={plan.inputs} />
    </section>
  );
}

// ── what the bank sees ────────────────────────────────────────────────────

function BankPage({ plan, chosen }: { plan: Plan; chosen: Case }) {
  const i = plan.inputs;
  const [copied, setCopied] = useState("");
  const y = chosen.years;
  const rows: [string, number, number[], boolean?][] = [
    ["Fares", 0, y.map((v) => v.fares)],
    ...((["energy", "driver", "repairs", "insurance"] as const).map((p): [string, number, number[]] => [p === "energy" ? (i.power === "electric" ? "Electricity" : "Diesel") : COST_NAMES[p], 0, y.map(() => -chosen.added * runningCost(i)[p])])),
    ["Left from running the buses", 0, y.map((v) => v.operating), true],
    ["Loan interest", 0, y.map((v) => -v.interest)],
    ["Loan repaid", 0, y.map((v) => -v.repaid)],
    ["Income tax", 0, y.map((v) => -v.tax)],
    ["Buying the buses", -chosen.capital, y.map(() => 0)],
    ["Loan and grant", chosen.loan + chosen.grant, y.map(() => 0)],
    ["Cash to the owner", -chosen.ownMoney, y.map((v) => v.cash), true],
    ["Still owed to the bank", chosen.loan, y.map((v) => v.owed)],
  ];
  const copy = async () => {
    const head = ["Baht", "Start", ...y.map((v) => `Year ${v.year}`)];
    const text = [head, ...rows.map(([name, start, years]) => [name, start, ...years].map((v) => (typeof v === "number" ? Math.round(v) || 0 : v)))].map((r) => r.join("\t")).join("\n");
    try { await navigator.clipboard.writeText(text); setCopied("Copied. Paste it into a spreadsheet."); }
    catch { setCopied("This browser did not allow the copy."); }
  };
  return (
    <section className="is-wide">
      <h2>{i.busYears} years of cash for {chosen.added === 1 ? "the added bus" : chosen.added ? `the ${buses(chosen.added)} added` : "no added bus"}</h2>
      {chosen.added > 0 && (
        <>
          <div className="sea__scroll" tabIndex={0} role="region" aria-label="Cash by year">
            <table className="sea__table os-cash">
              <thead><tr><th scope="col">Million baht</th><th scope="col" className="is-num">Start</th>{y.map((v) => <th key={v.year} scope="col" className="is-num">Year {v.year}</th>)}</tr></thead>
              <tbody>
                {rows.map(([name, start, years, strong]) => (
                  <tr key={name} className={strong ? "is-strong" : undefined}><th scope="row">{name}</th>{[start, ...years].map((v, k) => <td key={k} className="is-num">{Math.abs(v) < 1 ? <span className="is-quiet">0</span> : m1(v)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="os-under">
            <button type="button" className="sea__link" onClick={copy}>Copy the table for a spreadsheet</button>
            <span role="status">{copied}</span>
          </p>
          <p className="os-prose">
            Only riders the added buses bring are counted: about {about(chosen.ridersPerDay)} a day. The whole purchase returns {pct(chosen.projectReturn)} a year before tax and loan, and is worth {million(chosen.value)} to its owner after a {i.ownerPct}% return.
            One bus must bring {Math.round(ridersToPay(i))} riders a day to pay for itself, on {n0(KM_PER_BUS_DAY)} km of driving. Within 2% of that counts as paying, because riders are known far less closely.
          </p>
        </>
      )}
    </section>
  );
}

function Stress({ i, added, chosen, best }: { i: Inputs; added: number; chosen: Case; best: number }) {
  const rows = useMemo(() => (added ? stressed(i, added) : []), [i, added]);
  if (!added) return null;
  const line = (label: string, c: Case, count: number) => {
    const ok = c.cover === null || c.cover >= i.cover;
    return (
      <tr key={label}><th scope="row">{label}</th><td className="is-num">{c.cover === null ? "no loan" : <span className={ok ? undefined : "is-warn"}>{signed(c.cover, Math.abs(c.cover).toFixed(2))}{ok ? "" : ", short"}</span>}</td><td className="is-num">{m1(c.years[0]!.cash)}</td><td className="is-num">{count}</td></tr>
    );
  };
  return (
    <section>
      <h2>If one thing goes wrong</h2>
      <div className="sea__scroll">
        <table className="sea__table os-stress">
          <thead><tr><th scope="col">With {buses(added)} added</th><th scope="col" className="is-num">Loan covered, times</th><th scope="col" className="is-num">Year 1 cash, ฿ million</th><th scope="col" className="is-num">Buses that would pay</th></tr></thead>
          <tbody>{line("As set above", chosen, best)}{rows.map((r) => line(r.label, r.result, r.best))}</tbody>
        </table>
      </div>
      <p className="os-prose is-quiet">The first to watch is riders. They are modelled, and no bus counts them yet.</p>
    </section>
  );
}

// ── past the bank's number ────────────────────────────────────────────────

function Beyond({ plan, added, chosen }: { plan: Plan; added: number; chosen: Case }) {
  const i = plan.inputs;
  const more = plan.islandLimit;
  const at = plan.cases[more]!;
  const help = supportNeeded(plan, more);
  const tonnes = (c: Case, power: Inputs["power"]) => {
    const t = Math.round(co2Saved({ ...i, power }, c.added, c.ridersPerYear, power));
    return t >= 0 ? `${n0(t)} t less` : <span className="is-warn">{n0(-t)} t more</span>;
  };
  const row = (goal: string, what: string, a: ReactNode, b: ReactNode) => <tr key={what}><th scope="row"><b>{goal}</b> {what}</th><td className="is-num">{a}</td><td className="is-num">{b}</td></tr>;
  return (
    <section>
      <h2>{more > plan.best ? `The case for ${FLEET_TODAY + more} buses` : "The island asks for no more than the bank"}</h2>
      <p className="os-prose">
        {more > plan.best && <>The {buses(more - plan.best)} past the sweet spot bring in less than they cost: someone has to add about <b>{million(help.perYear)} a year</b>, ฿{n0(help.perRider)} for each extra rider. </>}
        An extra rider saves about ฿{n0(Math.max(0, i.taxiBaht / i.perTaxi - i.fare))} against a shared taxi. Half of that is counted, because some would barely have switched.
      </p>
      <div className="sea__scroll">
        <table className="sea__table os-goals">
          <thead><tr><th scope="col">A year, against today</th><th scope="col" className="is-num">Chosen: {FLEET_TODAY + added}</th><th scope="col" className="is-num">Island: {FLEET_TODAY + more}</th></tr></thead>
          <tbody>
            {row("SDG 11.2", "riders added", about(chosen.ridersPerYear), about(at.ridersPerYear))}
            {row("SDG 11.2", "usual wait at the airport", `${Math.round(plan.waitMin[added]!)} min`, `${Math.round(plan.waitMin[more]!)} min`)}
            {row("SDG 11.6", "taxi trips not made", about(chosen.ridersPerYear / i.perTaxi), about(at.ridersPerYear / i.perTaxi))}
            {row("SDG 13", "CO₂ with electric buses", tonnes(chosen, "electric"), tonnes(at, "electric"))}
            {row("SDG 13", "CO₂ with diesel buses", tonnes(chosen, "diesel"), tonnes(at, "diesel"))}
            {row("Social", "riders’ savings counted", million(chosen.ridersPerYear * riderGain(i)), million(at.ridersPerYear * riderGain(i)))}
          </tbody>
        </table>
      </div>
      <p className="os-prose is-quiet">
        For a green or sustainability-linked loan the proof already exists for one half: every trip is recorded from the buses’ own trackers, on <a href={appPath("/research")}>Research</a>. Riders carried still need counters. Taxi drivers lose the fares that riders save, and this page does not weigh that.
      </p>
    </section>
  );
}

// ── every assumption ──────────────────────────────────────────────────────

type Field = { label: string; key: keyof Inputs; unit: string; step: number; min: number; max: number; from: ReactNode; assumed?: boolean };
const THAIGER = "https://thethaiger.com/news/phuket-smart-bus-launch-start-2018";
const EVBUS = "https://thethaiger.com/news/phuket/phuket-replaces-iconic-pink-buses-with-new-electric-fleet";
const MLR = "https://en.thairath.co.th/money/personal_finance/financial_planning/2916697";
const FIELDS: [string, Field[]][] = [
  ["Buying the buses", [
    { label: "Diesel bus", key: "busBaht", unit: "฿", step: 100_000, min: 0, max: 20_000_000, from: <>The first ten Smart Buses: <a href={THAIGER}>฿40 million, November 2017</a></> },
    { label: "Electric bus", key: "busBaht", unit: "฿", step: 100_000, min: 0, max: 20_000_000, from: <>Phuket’s 24 city buses, 23 seats: <a href={EVBUS}>“over 5 million” each, 2025</a></> },
    { label: "Charger, for each electric bus", key: "chargerBaht", unit: "฿", step: 50_000, min: 0, max: 5_000_000, from: "A share of a depot charger", assumed: true },
    { label: "Given as a grant", key: "grantShare", unit: "%", step: 5, min: 0, max: 80, from: "Nothing from the two banks, 25% from the development bank", assumed: true },
    { label: "Years a bus lasts", key: "busYears", unit: "years", step: 1, min: 3, max: 20, from: "Nothing is counted for selling it afterwards", assumed: true },
  ]],
  ["The loan and the owner", [
    { label: "Paid by the loan", key: "loanShare", unit: "%", step: 5, min: 0, max: 95, from: <>Of the price after any grant. World Bank: lenders may stop at <a href="https://ppp.worldbank.org/financing/issues-in-project-financed-transactions">60 to 65%</a> where riders are uncertain</> },
    { label: "Loan interest", key: "loanPct", unit: "% a year", step: 0.05, min: 0, max: 25, from: <>Big bank: Bangkok Bank’s best company rate, <a href={MLR}>6.35% since 26 February 2026</a>, plus 1 point assumed</> },
    { label: "Loan length", key: "loanYears", unit: "years", step: 1, min: 1, max: 15, from: <>Set by the lender. <a href="#os-lenders">Where the terms come from</a></> },
    { label: "Only interest is paid for", key: "graceYears", unit: "years", step: 1, min: 0, max: 5, from: "The first years of a development bank’s loan", assumed: true },
    { label: "Loan must be covered", key: "cover", unit: "times", step: 0.05, min: 1, max: 3, from: <>Road projects are asked for <a href="https://www.fhwa.dot.gov/ipd/p3/toolkit/publications/other_guides/financing_of_highway_p3_projects/ch_3.aspx">1.2 with guaranteed income, 2.0 without</a>. 1.3 is assumed</>, assumed: true },
    { label: "Owner’s return", key: "ownerPct", unit: "% a year", step: 1, min: 0, max: 30, from: "What the owner’s money could earn elsewhere", assumed: true },
    { label: "Income tax", key: "taxPct", unit: "%", step: 1, min: 0, max: 40, from: <><a href="https://taxsummaries.pwc.com/thailand/corporate/taxes-on-corporate-income">Thailand’s company rate</a>, August 2026. The bus is written off over 5 years</> },
  ]],
  ["Running the buses", [
    { label: "Days a year", key: "daysPerYear", unit: "days", step: 5, min: 200, max: 365, from: "Two weeks off the road for repairs", assumed: true },
    { label: "Months until all riders come", key: "rampMonths", unit: "months", step: 1, min: 0, max: 36, from: "0 means the added riders come from the first day, which is kind to the buses", assumed: true },
    { label: "Diesel, a litre", key: "dieselBaht", unit: "฿", step: 0.1, min: 10, max: 100, from: <>PTT, <a href={DIESEL.source}>from {DIESEL.on}</a>, before local tax</> },
    { label: "Kilometres on a litre", key: "kmPerLitre", unit: "km", step: 0.1, min: 1, max: 10, from: "A 25-seat bus on hills", assumed: true },
    { label: "Electricity, a kilometre", key: "kwhPerKm", unit: "kWh", step: 0.05, min: 0.2, max: 3, from: <><a href="https://www.sustainable-bus.com/news/electric-bus-consumption-energy-report-viriciti/">Measured on 12-metre buses</a> in the Netherlands, 2020. A smaller bus should use less</> },
    { label: "Electricity, a unit", key: "kwhBaht", unit: "฿", step: 0.05, min: 1, max: 15, from: <>Average tariff, <a href="https://www.nationthailand.com/news/general/40068945">September to December 2026</a></> },
    { label: "Driver, for 150 km", key: "shiftBaht", unit: "฿", step: 50, min: 300, max: 5000, from: "One shift’s pay", assumed: true },
    { label: "Repairs, a kilometre", key: "repairsPerKm", unit: "฿", step: 0.1, min: 0, max: 30, from: "The same for both kinds of bus", assumed: true },
    { label: "Insurance and office, a kilometre", key: "insurancePerKm", unit: "฿", step: 0.1, min: 0, max: 30, from: "Any fee to the airport is not in it", assumed: true },
  ]],
  ["Riders and the island", [
    { label: "Riders lost when the fare rises", key: "elasticity", unit: "% for each 1%", step: 0.05, min: 0, max: 1.5, from: <>UK leisure trips in the first years, <a href="https://assets.publishing.service.gov.uk/government/uploads/system/uploads/attachment_data/file/719278/bus-fare-journey-time-elasticities.pdf">0.40 to 0.55</a></> },
    { label: "Taxi, a car", key: "taxiBaht", unit: "฿", step: 50, min: 100, max: 3000, from: <>Airport counter to Patong, <a href="https://www.patong-thailand.com/2026/11/phuket-airport-complete-guide-terminals.html">checked November 2026</a></> },
    { label: "People in a taxi", key: "perTaxi", unit: "people", step: 0.1, min: 1, max: 6, from: "Couples and families share", assumed: true },
    { label: "Taxi trip", key: "carKm", unit: "km", step: 1, min: 5, max: 60, from: "This project’s average. The empty drive back is not counted", assumed: true },
    { label: "Car’s CO₂, a kilometre", key: "carKgPerKm", unit: "kg", step: 0.01, min: 0, max: 0.5, from: <>Average petrol car, <a href="https://greencalculus.com/factors/passenger-vehicle-emission-factors/">UK government factors 2026</a></> },
    { label: "Price of CO₂, a tonne", key: "carbonBaht", unit: "฿", step: 50, min: 0, max: 5000, from: <>Top of the <a href="https://carbon-pulse.com/525025/">Thai market’s ฿50 to ฿200</a>, June 2026</> },
  ]],
];

function Assumptions({ i, set, reset }: { i: Inputs; set: Set; reset: () => void }) {
  return (
    <section className="is-wide">
      <h2>Change any assumption</h2>
      <p className="os-prose">Each figure says where it came from. <span className="os-guess">Assumed</span> marks the ones nobody has published for this line.</p>
      <p className="os-under"><button type="button" className="sea__link" onClick={reset}>Put them all back</button></p>
      <div className="os-levers">
        <Choice label="Buses run on" value={i.power} options={[["electric", "Electricity"], ["diesel", "Diesel"]]} onChange={(power) => set({ power })} />
        <Choice label="Flights" value={i.flights} options={[["listed", "As listed"], ["filled", "Gaps filled"]]} onChange={(flights) => set({ flights })} />
        <Choice label="Service today" value={i.service} options={[["timetable", "Timetable"], ["recorded", "As recorded"]]} onChange={(s) => set({ service: s })} />
      </div>
      <div className="os-fields">
        {FIELDS.map(([group, fields]) => (
          <fieldset key={group}>
            <legend>{group}</legend>
            {fields.map((f) => {
              const kind = f.label === "Diesel bus" ? "diesel" : f.label === "Electric bus" ? "electric" : null;
              const value = kind ? i.busBaht[kind] : (i[f.key] as number);
              return <NumberField key={f.label} f={f} value={value} onChange={(v) => set(kind ? { busBaht: { ...i.busBaht, [kind]: v } } : { [f.key]: v })} />;
            })}
          </fieldset>
        ))}
      </div>
      <p className="os-prose is-quiet">Fixed, because they are published: {KG_PER_LITRE} kg of CO₂ a litre of diesel (Thailand Greenhouse Gas Management Organization, April 2022) and {KG_PER_KWH} kg a unit of electricity (the same office, 2026).</p>
    </section>
  );
}

function NumberField({ f, value, onChange }: { f: Field; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const id = `os-${f.label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <div className="os-field">
      <label htmlFor={id}>{f.label}</label>
      <span className="os-entry">
        {f.unit === "฿" && <span>฿</span>}
        <input id={id} type="number" inputMode="decimal" step={f.step} min={f.min} max={f.max} value={text ?? String(value)}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value !== "" && v >= f.min && v <= f.max) onChange(v);
          }}
          onBlur={() => setText(null)} />
        {f.unit !== "฿" && <span>{f.unit}</span>}
      </span>
      <span className="is-quiet">{f.assumed && <span className="os-guess">Assumed. </span>}{f.from}</span>
    </div>
  );
}

function Riders({ i }: { i: Inputs }) {
  const r = CURVE.record;
  return (
    <section className="is-wide">
      <h2>Where the riders come from</h2>
      <ul className="os-notes">
        <li><b>Modelled:</b> no bus counts its riders. Riders are estimated from the flights at the airport and the share of passengers who would take a bus, by where they fly from. The slider runs from half of that to double. The share is fixed however short the wait, which is one reason riders stop growing. <a href={appPath("/opsim/case")}>The case</a> counts what a bus every few minutes may add.</li>
        <li><b>An average day:</b> the one captured flight list carries {n0(CURVE.modelPassengersPerDay)} passengers a day. The airport’s {AOT_YEAR.year} total, {n0(AOT_YEAR.passengers)}, is {n0(AOT_YEAR.passengers / 365)} a day, so riders are cut to {n0(DEMAND_SCALE * 100)}% of what the list gives. A late-December day is probably busier.</li>
        <li><b>Hours with no flight data:</b> the one flight list there is has no arrivals from 14:00 to 18:00, and no departures from 10:00 to 14:00 or from 18:00 to 19:00. The airport does not stop then, so the list’s hours are wrong, not the year’s total. “Gaps filled” gives those hours the average of the hours beside them and keeps the same yearly total. It is a test, not flight data.</li>
        <li><b>Today’s {FLEET_TODAY} buses:</b> what the timetable needs on the road at once. The trackers agree: on a middling day they saw at most {CURVE.today.atOnce} driving or turning round together.</li>
        <li><b>Buses that swap in:</b> over a whole day the trackers saw {CURVE.today.buses} different buses. The page does not count the other {CURVE.today.buses - FLEET_TODAY} as spare, because nobody has said they are. If they are free, fewer need buying.</li>
        <li><b>Today’s service, two ways:</b> the published timetable has {CURVE.published.southbound} buses a day from the airport. The trackers saw a middling {CURVE.today.southbound} leave, on {r.days} days from {dateOf(r.from)} to {dateOf(r.to)}. A bus whose tracker is silent as it leaves is not seen, so at least that many ran.</li>
        <li><b>What an added bus does:</b> two round trips a day, about ten hours, each leaving the airport when most people are left waiting, inside the timetable’s hours. An electric bus has {SEATS_OF[i.power === "diesel" ? "electric" : i.power]} seats, a diesel one {SEATS_OF.diesel}.</li>
        <li><b>Left out:</b> advertising, passes and discounts, price rises, and riders between places along the road who are not flying.</li>
      </ul>
    </section>
  );
}

export function Opsim() {
  return (
    <SeaFrame place="fleet" title="Add buses and see the money" className="os">
      {(room) => <Page {...room} />}
    </SeaFrame>
  );
}
