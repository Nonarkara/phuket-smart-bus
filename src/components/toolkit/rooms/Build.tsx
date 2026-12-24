/** Build and finance: what a new bus has to earn, how a pilot would test it, and who signs what. */
import { useState } from "react";
import { ASSUMED, loanPayment, SEATS, tripCost, TRIP_BAHT } from "../../../engine/tripCost";
import { baht, BUS, Choose, Sheet, type Source } from "../ticket/parts";

/** What a lender usually asks a project to earn for every baht it repays. */
const COVER = 1.3;
const REPORT: Source = ["The toolkit document", "#toolkit-document", "Pages 15 to 18"];
const GUIDE: Source = ["World Bank guide to public-private partnerships", "https://ppp.worldbank.org/sites/default/files/2024-08/PPP%20Reference%20Guide%20Version%203.pdf", "Version 3, 2024"];

/* ── The loan ─────────────────────────────────────────────────────────── */

function Loan() {
  const [riders, setRiders] = useState(18);
  const [trips, setTrips] = useState(4);
  const [pct, setPct] = useState(ASSUMED.loanPct);
  const month = trips * ASSUMED.daysPerMonth;
  const pay = loanPayment(ASSUMED.busBaht, pct, ASSUMED.loanYears);
  const run = tripCost({ riders }).breakEven;
  const repay = Math.ceil((TRIP_BAHT + pay / month) / 100);
  const safe = Math.ceil((TRIP_BAHT + (pay * COVER) / month) / 100);
  const left = (riders * 100 - TRIP_BAHT) * month - pay;
  const title = riders >= safe ? `With ${riders} riders on every trip, a new bus repays its loan and a bank would be at ease.`
    : riders >= repay ? `With ${riders} riders on every trip, a new bus repays its loan with little to spare.`
    : riders >= run ? `With ${riders} riders on every trip, a new bus pays its way but not its loan.`
    : `With ${riders} riders on every trip, a new bus cannot pay for its own fuel and driver.`;
  const use = (i: number) => (i < run ? "run" : i < repay ? "loan" : i < safe ? "cover" : "left");
  return (
    <Sheet first id="finance" title={title} from={[
      ["Diesel at PTT stations, 12 December 2026", "https://www.nationthailand.com/news/general/40074534"],
      ["Everything else is assumed", null, `A bus at ${baht(ASSUMED.busBaht)}, a ${ASSUMED.loanYears}-year loan, ${ASSUMED.kmPerLitre} km a litre and a ${baht(ASSUMED.shiftBaht)} driver’s shift. The operator has not published its costs.`],
    ]} stub={<>
      <h3>By estimate, each month</h3>
      <dl>
        <div><dt>{left >= 0 ? "Left after the loan" : "Short after the loan"}</dt><dd>{baht(Math.abs(left))}</dd></div>
        <div><dt>Loan payment</dt><dd>{baht(pay)}</dd></div>
        <div><dt>One trip costs</dt><dd>{baht(TRIP_BAHT)}</dd></div>
      </dl>
    </>}>
      <div className="tkt-bus" role="img" aria-label={`A bus with ${SEATS} seats. ${riders} are taken. ${run} pay for the trip, ${repay} for the trip and the loan.`}>
        {Array.from({ length: SEATS }, (_, i) => <i key={i} className={`is-${use(i)}${i < riders ? "" : " is-empty"}`}>{i + 1}</i>)}
      </div>
      <ul className="tkt-keys">
        <li><i className="is-run" />Pays for the trip</li>
        <li><i className="is-loan" />Pays the loan</li>
        <li><i className="is-cover" />The margin a bank asks for</li>
        {safe < SEATS && <li><i className="is-left" />Left over</li>}
        <li><i className="is-empty" />Empty seat</li>
      </ul>
      <div className="tkt-dials">
        <Dial label="Riders on every trip" says={String(riders)} min={0} max={SEATS} value={riders} set={setRiders} />
        <Dial label="Trips a day for this bus" says={String(trips)} min={2} max={6} value={trips} set={setTrips} />
        <Dial label="Interest a year" says={`${pct}%`} min={3} max={9} step={0.5} value={pct} set={setPct} />
      </div>
    </Sheet>
  );
}
const Dial = ({ label, says, value, set, min, max, step = 1 }: { label: string; says: string; value: number; set: (n: number) => void; min: number; max: number; step?: number }) => (
  <label className="tkt-field"><span>{label}</span><b className="tkt-field__says" aria-hidden="true">{says}</b>
    <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={says} onChange={(e) => set(Number(e.target.value))} /></label>
);

/* ── The pilot ────────────────────────────────────────────────────────── */

const GATES: [when: string, what: string, detail: string, gate: string][] = [
  ["Days 1 to 30", "Count", "Fit rider counters. Record what every trip costs and who is turned away.", "The counts agree with the tickets"],
  ["Days 31 to 90", "Try", "Add departures in the busiest hours with rented buses. Compare days that are alike.", "More people carried, not the same people moved"],
  ["Month 4", "Ask the bank", "An outside reviewer checks the record. Suppliers quote real prices.", "Fares cover the loan 1.3 times"],
  ["Months 5 to 12", "Buy a few", "The first buses arrive. Their punctuality is published every month.", "They still cover it"],
  ["Year 2", "Buy more, or stop", "The next money is released only if the first buses did what was promised.", "A small loss is better than a large one"],
];
const Pilot = () => (
  <Sheet id="feasibility" title="Rent first, count for 90 days, and only then borrow." from={[
    ["Krungthai loan for green projects", "https://sme.krungthai.com/sme/productListAction.action?cateId=14&cateMenu=PRODUCT&command=getDetail&itemId=438", "From 4%, up to 10 years"],
    ["Bank of Thailand", "https://www.bot.or.th/content/dam/bot/documents/en/our-roles/monetary-policy/mpc-publication/monetary-policy-report/MPR_2026_Q1.pdf", "Average lending rate 7.07%, April 2026"],
    ["OTP funding study, 2017", "https://www.otp.go.th/uploads/tiny_uploads/ProjectOTP/2560/Project17/4-DevelopmentofaFundingMechanism.pdf", "An electric bus at ฿12 million"],
  ]} stub={<><h3>A discussion draft</h3><p>No bank has been asked and no bank has agreed. This is the order in which money would move.</p></>}>
    <ol className="tkt-gates">
      {GATES.map(([when, what, detail, gate]) => <li key={what}><span>{when}</span><h3>{what}</h3><p>{detail}</p><p className="is-gate"><b>To go on</b>{gate}</p></li>)}
    </ol>
    <p className="tkt-lead">The record of departures is already running. <a href={`${BUS}research`}>Open the recorded trips</a> or <a href={`${BUS}plan`}>plan a day with more buses</a>.</p>
  </Sheet>
);

/* ── Known, guessed, still to measure ─────────────────────────────────── */

const KNOW: [string, string, string[]][] = [
  ["Recorded or published", "is-known", ["Where each bus is, about once a minute", "When buses left and arrived", "The timetable and the ฿100 fare", "25 seats on a bus", "The road each line follows"]],
  ["Guessed by a model", "is-guess", ["How many travellers choose the bus", "20 to 45 minutes to clear the airport", "An hour’s patience at the kerb", "Which beach each rider goes to", "What a trip costs"]],
  ["Still to be measured", "is-blank", ["Riders on each bus", "People left behind", "Time from door to door", "What riders would have used instead", "The operator’s real costs"]],
];
const Method = () => (
  <Sheet id="method" title="We know where the buses are. We are guessing who wants them." from={[
    ["The code and the record", "https://github.com/Nonarkara/phuket-smart-bus", "Every rule and assumption is public"],
  ]} stub={<><h3>The feed that would change most</h3><p>One week of boarding counts. It would replace eight guesses, one for each region that visitors fly in from.</p></>}>
    <div className="tkt-know">{KNOW.map(([name, how, items]) => <div key={name} className={how}><h3>{name}</h3><ul>{items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}</div>
  </Sheet>
);

/* ── Where the trip hurts ─────────────────────────────────────────────── */

const HURTS: { stage: string; pain: number; what: string; watch: string; fix: string }[] = [
  { stage: "Land", pain: 2, what: "The plane has stopped. Bags and passport come first.", watch: "When people really reach the kerb", fix: "Expect the crowd at the kerb, not at touchdown" },
  { stage: "Find", pain: 5, what: "Which exit, which side of the road, which bus?", watch: "Wrong turns and questions asked", fix: "One marker nobody can miss, and a map of the kerb" },
  { stage: "Trust", pain: 5, what: "The timetable says 10:00 and the road is empty.", watch: "Promised times against real ones", fix: "A countdown that follows the real bus" },
  { stage: "Fit", pain: 4, what: "The bus comes, with 25 seats and no room for more.", watch: "Who boards and who is left", fix: "Show how full it is, and send another in the busy hours" },
  { stage: "Choose", pain: 3, what: "Cheap does not win when the taxi feels certain.", watch: "Bus or taxi, and the reason given", fix: "Show time and price side by side" },
  { stage: "Recover", pain: 4, what: "Rain or a missed connection breaks the plan.", watch: "Delays and missed ferries", fix: "Say so early, and name the next way there" },
];
function Hurts() {
  const [at, set] = useState("Find");
  const now = HURTS.find((h) => h.stage === at)!;
  return (
    <Sheet id="pain-map" title="The bus is lost before anyone sits down in it." from={[
      ["The team’s own judgement", null, "Priorities for research, scored from one to five. They are not survey results."],
    ]} stub={<><h3>{now.stage}</h3><p>{now.what}</p><dl><div><dt>Watch</dt><dd>{now.watch}</dd></div><div><dt>Try</dt><dd>{now.fix}</dd></div></dl></>}>
      <div className="tkt-bars is-hurts" role="group" aria-label="Six moments of the trip, by how much goes wrong">
        {HURTS.map((h) => (
          <button key={h.stage} type="button" aria-pressed={h.stage === at} className={h.pain >= 5 ? "is-strong" : undefined} aria-label={`${h.stage}: ${h.pain} of 5`} onClick={() => set(h.stage)}>
            <span className="tkt-bars__room"><i style={{ height: `${h.pain * 18}%` }}><b>{h.pain}</b></i></span>{h.stage}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/* ── Eight kinds of traveller ─────────────────────────────────────────── */

const PEOPLE: [rides: boolean, who: string, locals: string, wants: string][] = [
  [true, "Students and workers on low incomes", "All residents", "Clear words from the driver, stops nearer to where they are going"],
  [true, "Freelancers who like the bus", "About 37% residents", "Professional drivers, a shorter wait"],
  [true, "Young men on an adventure", "About 2% residents", "Professional drivers, a shorter wait"],
  [true, "Visitors with high incomes, open to a bus", "All visitors", "Professional drivers, information on board and at stops"],
  [false, "Young visitors and workers on motorcycles", "48% residents", "A clean bus, and one that shows up in an app"],
  [false, "Freelancers with a motorcycle, a car or Grab", "58% residents", "An app, nearer stops, professional drivers"],
  [false, "Residents with their own car", "About 92% residents", "Clear words from the driver, better service on board, an app"],
  [false, "Visitors with high incomes who live by apps", "About 5% residents", "A clean, punctual bus, and an app"],
];
const Riders = () => (
  <Sheet id="riders" title="People who never ride travel the same road as those who do." from={[REPORT]}
    stub={<><h3>So the route is not the problem</h3><p>Riders and non-riders both cluster between Phuket Town, Kathu and Patong. What keeps people off the bus is the wait, the driver and not knowing.</p></>}>
    <table className="tkt-table">
      <thead><tr><th scope="col">Kind of traveller</th><th scope="col">Who they are</th><th scope="col">What they need</th></tr></thead>
      {[true, false].map((r) => <tbody key={String(r)}>
        <tr className="is-group"><th scope="rowgroup" colSpan={3}>{r ? "Ride today" : "Do not ride, and could"}</th></tr>
        {PEOPLE.filter(([rides]) => rides === r).map(([, who, locals, wants]) => <tr key={who}><th scope="row">{who}</th><td>{locals}</td><td data-as="Needs">{wants}</td></tr>)}
      </tbody>)}
    </table>
  </Sheet>
);

/* ── Fifteen things to do ─────────────────────────────────────────────── */

/** Effort and impact as read off Figure 6 of the toolkit document, with the two lines the workshop drew. */
const DO: [n: number, what: string, effort: number, impact: number][] = [
  [4, "Set standards for safe driving", 5.3, 8.7], [10, "Train drivers in service", 7.0, 8.3], [6, "Put the bus in the apps people use", 6.7, 8.2],
  [13, "Connect the first and last mile", 9.2, 9.7], [8, "Adjust the routes", 9.2, 9.5], [2, "Run more often", 9.5, 9.2], [12, "Cover more places", 9.0, 9.2], [11, "Strengthen the agencies that plan", 8.8, 9.2], [1, "Improve where people get on and off", 7.8, 9.0], [14, "Improve how people see the bus", 9.2, 8.7],
  [15, "Offer free trial rides", 6.5, 7.8], [3, "Publish accurate times", 4.8, 7.3], [7, "Improve service on board", 6.7, 6.3], [5, "Show the next stop on board", 6.7, 5.7],
  [9, "Buy low-floor buses", 8.5, 6.3],
];
const EASY = 7.72;
const WORTH = 8.18;
const GROUPS: [string, (e: number, i: number) => boolean][] = [
  ["Start now", (e, i) => e < EASY && i > WORTH],
  ["Worth the long effort", (e, i) => e >= EASY && i > WORTH],
  ["Easy, with less effect", (e, i) => e < EASY && i <= WORTH],
  ["Leave for later", (e, i) => e >= EASY && i <= WORTH],
];
function Actions() {
  const [on, set] = useState(4);
  const X = (e: number) => 40 + ((e - 4) / 6) * 640;
  const Y = (i: number) => 20 + ((10 - i) / 5) * 460;
  return (
    <Sheet id="actions" title="Three things can start now: safer driving, better service and a place in the apps." from={[["The toolkit document", "#toolkit-document", "Figure 6, page 17: scores from a workshop of regulators, operators and hotels in Phuket"]]}>
      <div className="tkt-plot">
        <svg viewBox="0 0 700 530" role="img" aria-label="Fifteen actions by effort and effect">
          <rect className="is-now" x="40" y="20" width={X(EASY) - 40} height={Y(WORTH) - 20} />
          <path d={`M40 20V480H680 M${X(EASY)} 20V480 M40 ${Y(WORTH)}H680`} />
          <text x="40" y="512">Less effort</text><text x="680" y="512" textAnchor="end">More effort</text>
          <text x="52" y="46" className="is-strong">Start now</text><text x="24" y="480" transform="rotate(-90 24 480)">Less effect</text><text x="24" y="20" textAnchor="end" transform="rotate(-90 24 20)">More effect</text>
          {[...DO].sort((a, b) => Number(a[0] === on) - Number(b[0] === on)).map(([n, , e, i]) => (
            <g key={n} className={n === on ? "is-on" : undefined} onMouseEnter={() => set(n)} onClick={() => set(n)}><circle cx={X(e)} cy={Y(i)} r={n === on ? 19 : 14} /><text x={X(e)} y={Y(i) + 6} textAnchor="middle">{n}</text></g>
          ))}
        </svg>
        <div>
          {GROUPS.map(([name, holds]) => <div key={name}><h3>{name}</h3><ul>
            {DO.filter(([, , e, i]) => holds(e, i)).map(([n, what]) => <li key={n}><button type="button" aria-pressed={n === on} onClick={() => set(n)} onMouseEnter={() => set(n)}><b>{n}</b>{what}</button></li>)}
          </ul></div>)}
        </div>
      </div>
    </Sheet>
  );
}

/* ── ABCDEF ───────────────────────────────────────────────────────────── */

const LETTERS: [string, string, string][] = [
  ["A", "Accessibility", "Can someone on their first day find it, understand it and get on?"],
  ["B", "Budget", "Is it worth it beside a taxi or a rented car, with every cost counted?"],
  ["C", "Comfort", "Is it cool and clean, with room for a suitcase?"],
  ["D", "Duration", "Is the time known? A sure 100 minutes can beat an unsure 60."],
  ["E", "Experience", "Is the ride part of the holiday?"],
  ["F", "Freedom", "Is it a relief not to drive, park or fill up?"],
  ["G", "Green", "Is it cleaner? This counts once the other six are met."],
  ["H", "Hip", "Would you be happy to be seen on it?"],
];
const Letters = () => (
  <Sheet id="abcdef" title="Six questions a passenger asks before choosing the bus." from={[
    ["Tourists’ choice of transport", "https://www.sciencedirect.com/science/article/pii/S0965856422002543", "Bursa, Mailer and Axhausen, 2022"],
    ["Comfort and reliability", "https://nap.nationalacademies.org/catalog/22401/characteristics-of-premium-transit-services-that-affect-choice-of-mode", "TCRP Report 166, 2013"],
    ["The theory of choice", "https://www.nobelprize.org/prizes/economic-sciences/2000/mcfadden/lecture/", "McFadden, Nobel lecture, 2000"],
  ]} stub={<><h3>Our own checklist</h3><p>The letters are the project’s, made for a workshop. G and H rest on the thinnest evidence and cannot rescue a bus that fails the first six.</p></>}>
    <dl className="tkt-letters">{LETTERS.map(([l, name, q]) => <div key={l} className={l > "F" ? "is-extra" : undefined}><dt><b>{l}</b>{name}</dt><dd>{q}</dd></div>)}</dl>
  </Sheet>
);

/* ── What if ──────────────────────────────────────────────────────────── */

const IFS: Record<string, { tab: string; happens: string; move: string; measure: string }> = {
  wave: { tab: "Several big planes land together", happens: "The queue grows faster than the next two buses can empty it.", move: "Have a spare bus and driver ready before the wave, not after the complaint.", measure: "Minutes waited, people left behind" },
  half: { tab: "Half the riders come", happens: "The new buses run emptier than the bank was told.", move: "Rent for 90 days first. Buy no more until the seats fill.", measure: "Fares earned by each bus in a day" },
  rain: { tab: "Rain adds 20 minutes", happens: "Riders lose trust before any bus breaks down.", move: "Build spare minutes into the wet months, and tell people before they give up.", measure: "Promised time against real time, wet days against dry" },
  charger: { tab: "A charger fails", happens: "An electric bus is on the books and not on the road.", move: "Keep one charging slot free and one bus in reserve.", measure: "Trips missed, buses ready each morning" },
  contract: { tab: "The city pays nothing", happens: "Good for the island can still fail a bank’s test.", move: "Start smaller, put in more of your own money, or sell the city a result it can check.", measure: "Whether fares alone cover the loan" },
};
function WhatIf() {
  const [at, set] = useState("wave");
  const now = IFS[at]!;
  return (
    <Sheet id="what-if" title={now.happens} from={[["The team’s own cases", null, "Five ways the plan could fail, with what each would need"]]}>
      <Choose legend="What if" value={at} set={set} options={Object.entries(IFS).map(([id, i]) => [id, i.tab] as const)} />
      <dl className="tkt-two"><div><dt>Then do this</dt><dd>{now.move}</dd></div><div><dt>And watch this</dt><dd>{now.measure}</dd></div></dl>
    </Sheet>
  );
}

/* ── Why not something else ───────────────────────────────────────────── */

const INSTEAD: [string, string][] = [
  ["Build a railway or monorail", "Las Vegas spent US$650 million on 3.9 miles, and it went bankrupt twice. The airport road here is 54 km long, and the bus can use it tomorrow."],
  ["Help people pay for Grab", "It moves one party at a time, and the city pays again every year. The day the money stops, nothing is left behind."],
  ["Leave it to the market", "The market already offers rented motorcycles. Of every 100 people killed on Thailand’s roads, 84 were on one."],
  ["Use electric tuk-tuks", "They suit short hops in town. With a few seats each, a full bus would take a line of them, each with a driver."],
  ["Have the province run the buses", "It builds stops and shelters now. It has no route licence, no fleet and no drivers, so it would have to buy all three."],
  ["Wait for better numbers", "The numbers come from running buses and counting riders. Waiting does not produce them."],
];
const Instead = () => (
  <Sheet id="alternatives" title="Why not something else?" from={[
    ["Las Vegas transit plan", "https://files.lasvegasnevada.gov/planning/Transit-Element.pdf"],
    ["WHO Thailand", "https://www.who.int/thailand/our-work/road-safety"],
  ]} stub={<><h3>Raised in the workshops</h3><p>These came up in Jakarta, Los Angeles, Phuket and Boston. Each is a fair question.</p></>}>
    <dl className="tkt-instead">{INSTEAD.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
  </Sheet>
);

/* ── Contracts ────────────────────────────────────────────────────────── */

const DEALS: Record<string, { tab: string; pays: string; good: string; bad: string; fit: string; risks: Record<string, "City" | "Operator" | "Both"> }> = {
  concession: { tab: "Concession", pays: "The operator raises the money, runs the buses for a fixed number of years and then hands them over.", good: "Private money is at stake, so there is a strong reason to perform.", bad: "Hard to write, and it needs steady rules.", fit: "This is the one the study recommends, bought in stages.", risks: { "Too few riders": "Both", "Buses break down": "Operator", "No route licence": "City", "Fares do not cover the loan": "Both" } },
  gross: { tab: "Fee for each trip", pays: "The city pays the operator a fixed fee for each trip or kilometre and keeps the fares.", good: "Simple to budget, and quiet hours stay covered.", bad: "The operator earns nothing by filling seats.", fit: "Suits a line whose riders nobody has counted yet.", risks: { "Too few riders": "City", "Buses break down": "Operator", "No route licence": "City", "Fares do not cover the loan": "City" } },
  net: { tab: "Operator keeps the fares", pays: "The operator keeps the fares, and the city may top them up below a floor.", good: "The operator gains from every extra rider.", bad: "Quiet hours and repairs are the first to be cut.", fit: "Suits a line with a proven crowd.", risks: { "Too few riders": "Operator", "Buses break down": "Operator", "No route licence": "City", "Fares do not cover the loan": "Operator" } },
  manage: { tab: "City owns, operator manages", pays: "The city owns the buses and pays a company a fee and a bonus to run them.", good: "The city can change the company without losing the buses.", bad: "The weakest reason to win riders.", fit: "Suits a city that means to run buses itself one day.", risks: { "Too few riders": "City", "Buses break down": "City", "No route licence": "City", "Fares do not cover the loan": "City" } },
};
function Contract() {
  const [at, set] = useState("concession");
  const now = DEALS[at]!;
  return (
    <Sheet id="legal" title="The contract decides who loses when the seats are empty." from={[GUIDE,
      ["Thailand’s partnership law", "https://www.pppthailand.go.th/", "Act of 2019 (B.E. 2562)"],
      ["Paying for results", "https://www.adb.org/documents/piloting-results-based-lending-programs-working-paper", "Asian Development Bank pilot, 2013 to 2019"],
    ]} stub={<><h3>Not legal advice</h3><p>A Thai transport lawyer has to check the licence, the partnership law and the duty to tender before anyone signs.</p></>}>
      <Choose legend="Kind of contract" value={at} set={set} options={Object.entries(DEALS).map(([id, d]) => [id, d.tab] as const)} />
      <p className="tkt-lead">{now.pays} <b>{now.fit}</b></p>
      <table className="tkt-table is-who">
        <thead><tr><th scope="col">If this goes wrong</th><th scope="col">City pays</th><th scope="col">Operator pays</th></tr></thead>
        <tbody>{Object.entries(now.risks).map(([risk, who]) => <tr key={risk}><th scope="row">{risk}</th><td data-as="City pays" className={who !== "Operator" ? "is-yes" : undefined}>{who !== "Operator" ? "Yes" : "No"}</td><td data-as="Operator pays" className={who !== "City" ? "is-yes" : undefined}>{who !== "City" ? "Yes" : "No"}</td></tr>)}</tbody>
      </table>
      <dl className="tkt-two"><div><dt>In its favour</dt><dd>{now.good}</dd></div><div><dt>Against it</dt><dd>{now.bad}</dd></div></dl>
    </Sheet>
  );
}

const STEPS: [who: string, does: string, when: string][] = [
  ["Governor of Phuket", "Calls the regulators, the operator and the hotels into one room", "Before any money"],
  ["Department of Land Transport", "Grants or extends the route licence", "Before any money"],
  ["Office of Transport Policy", "Backs the way it is paid for", "Before any money"],
  ["Land traffic commission", "Settles whether a bus may stop at a hotel door", "While the pilot is planned"],
  ["Province and municipalities", "Build stops with a roof, a map and the times", "While the pilot is planned"],
  ["Hotel associations", "Tell every guest that the bus exists", "While the pilot is planned"],
  ["Lender", "Agrees to release money in stages", "After the pilot"],
  ["Government", "Agrees to pay for results it can check, up to a limit", "After the pilot"],
];
const Steps = () => (
  <Sheet id="steps" title="Eight signatures, and the first costs nothing." from={[["The study’s proposal", null, "The order is ours. None of these offices has agreed to it."], ["Route licences", "https://www.dlt.go.th/", "Department of Land Transport"]]}>
    <ol className="tkt-steps">{STEPS.map(([who, does, when], i) => <li key={who}>{(i === 0 || STEPS[i - 1]![2] !== when) && <h3>{when}</h3>}<b>{who}</b><p>{does}</p></li>)}</ol>
  </Sheet>
);

export function Build() {
  return <><Loan /><Pilot /><Method /><Hurts /><Riders /><Actions /><Letters /><WhatIf /><Instead /><Contract /><Steps /></>;
}
