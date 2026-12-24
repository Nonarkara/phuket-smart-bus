/**
 * /opsim/day — the planner, drawn. The airport road lies across the island and the
 * day runs down the page under it: the buses as lines, and at each end the
 * riders nobody carried, by the hour. Three answers sit under the drawing:
 *
 *   1. How many riders does the service as it stands miss, and where?
 *   2. How many buses should be added to the regular timetable?
 *   3. How many extra on-demand trips do the busy hours need?
 *
 * Supply is the record (the Airport line as the buses ran it, on every usable
 * recorded day of that weekday) or the published timetable. Riders are
 * MODELLED — the passenger counters read zero — so every rider figure is a
 * range (half to double the model's capture rates) and says so.
 */
import { PlanNav } from "./PlanNav";
import { useEffect, useMemo, useRef, useState } from "react";
import { setMeasuredAirportSupply } from "../../engine/fleetSimulator";
import { CAPTURE_SCALES, type Band } from "../../engine/planner";
import { about, earlyMorning, PlanWide, TallChart, TallIsland } from "./PlanDrawing";
import { MIN_DAYS, planOne, recordedDaysOf, summarise, type PlanSummary } from "../../engine/planBasis";
import { ASSUMED, ROUND_TRIP_BAHT } from "../../engine/tripCost";
import { BUS_CAPACITY, FARE_THB } from "../../engine/demandSupplyEngine";
import { appPath, researchPath } from "../../lib/paths";
import type { SlimDay } from "@shared/insights";
import { bangkokDate, bangkokDow } from "../../engine/liveOps";
import { flightGapNote } from "../../engine/nowReadout";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-600.css";
import "./plan.css";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const FULL_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const n0 = (n: number) => Math.round(n).toLocaleString("en-GB");
const range = (b: Band) => (b.low === b.high ? n0(b.central) : `${n0(b.low)}–${n0(b.high)}`);
const hh = (h: number) => String(h).padStart(2, "0");
const dateLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

type RecordState = { state: "loading" } | { state: "ready"; days: SlimDay[] } | { state: "unreachable" };
type Source = "as-ran" | "published";

const spreadText = (a: number, b: number) => (a === b ? `${n0(a)}` : `${n0(a)}–${n0(b)}`);
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function Plan() {
  const [dow, setDow] = useState(bangkokDow(Date.now()));
  const [want, setWant] = useState<Source>("as-ran");
  const [record, setRecord] = useState<RecordState>({ state: "loading" });

  useEffect(() => {
    let alive = true;
    fetch(researchPath("/api/research/period"))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { days?: SlimDay[] }) => alive && setRecord({ state: "ready", days: d.days ?? [] }))
      .catch(() => alive && setRecord({ state: "unreachable" }));
    return () => { alive = false; };
  }, []);

  const rows = useMemo(() => (record.state === "ready" ? recordedDaysOf(record.days, dow, bangkokDate(Date.now())) : []), [record, dow]);
  const usedDays = rows.filter((r) => r.used);
  const enough = usedDays.length >= MIN_DAYS;
  const source: Source = want === "as-ran" && enough ? "as-ran" : "published";

  const [summary, setSummary] = useState<PlanSummary | null>(null);
  const [progress, setProgress] = useState("");
  useEffect(() => {
    if (record.state === "loading") return;
    let alive = true;
    setSummary(null);
    (async () => {
      const targets = source === "as-ran" ? usedDays.map((r) => r.supply) : [null];
      const runs = [];
      for (let i = 0; i < targets.length; i++) {
        if (!alive) return;
        setProgress(targets.length > 1 ? `${i + 1} of ${targets.length} recorded days` : "");
        await new Promise((r) => setTimeout(r, 0)); // let the screen paint between days
        runs.push(planOne(dow, targets[i]!, ROUND_TRIP_BAHT, FARE_THB));
      }
      if (alive) setSummary(summarise(dow, runs));
    })();
    return () => {
      alive = false;
      setMeasuredAirportSupply({}); // hand the fleet simulator back to the timetable on the way out
    };
    // usedDays is derived from record+dow, which are already dependencies
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dow, source, record]);

  const left = rows.filter((r) => !r.used);
  const word = FULL_DAYS[dow];
  const basis =
    record.state === "loading"
      ? "Reading the record…"
      : source === "as-ran"
        ? `Typical of ${usedDays.length} recorded ${word}s, ${shortDate(usedDays.at(-1)!.date)} to ${shortDate(usedDays[0]!.date)}, each run on the buses as they ran that day.`
        : record.state === "unreachable"
          ? "The record could not be reached, so this plan runs on the published timetable."
          : want === "as-ran"
            ? `Only ${usedDays.length} usable recorded ${word}${usedDays.length === 1 ? "" : "s"} (at least ${MIN_DAYS} are needed), so this plan runs on the published timetable.`
            : "The published PKSB timetable.";
  const d = summary;

  // The page is drawn at 1600 design pixels at most and scaled up from there, so a wall screen sees the same page, larger.
  const shell = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: typeof window === "undefined" ? 1440 : window.innerWidth, h: typeof window === "undefined" ? 900 : window.innerHeight });
  useEffect(() => {
    const el = shell.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const zoom = Math.min(3, Math.max(1, box.w / 1600));
  const design = box.w / zoom;
  const vh = Math.max(780, box.h / zoom);
  const mode = design >= 1300 ? "wall" : design >= 900 ? "mid" : "tall";
  const gutter = mode === "tall" ? 20 : 40;
  const drawW = Math.floor(design - gutter * 2);
  const aria = `A typical ${word}: the airport road on the island, the day's buses as lines, and the riders missed at each end by the hour. Modelled.`;

  const brand = <a className="plan__brand" href={appPath("/ops")}>Phuket Smart Bus</a>;
  const nav = (
    <nav className="plan__nav" aria-label="Screens">
      <a href={appPath("/ops")}>Now</a>
      <a href={appPath("/fleet")}>Buses</a>
      <a href={appPath("/research")}>Trips</a>
      <a href={appPath("/opsim")} aria-current="page">Plan</a>
    </nav>
  );
  const pages = <PlanNav current="day" className="plan__seg plan__pages" />;
  const controls = (
    <div className="plan__controls">
      <div role="group" aria-label="Weekday" className="plan__seg">
        {DAYS.map((label, i) => (
          <button key={label} type="button" aria-pressed={dow === i} onClick={() => setDow(i)}>{label}</button>
        ))}
      </div>
      <div role="group" aria-label="Supply" className="plan__seg">
        <button type="button" aria-pressed={source === "as-ran"} disabled={!enough} onClick={() => setWant("as-ran")}>As ran</button>
        <button type="button" aria-pressed={source === "published"} onClick={() => setWant("published")}>Timetable</button>
      </div>
    </div>
  );
  const bar = (withControls: boolean) => (
    <header className="plan__bar">{brand}{nav}{mode !== "tall" && pages}{withControls && controls}</header>
  );
  const oneLine = d && (
    <p className="plan__basis">
      {basis} Buses are measured; riders are modelled from flights.
    </p>
  );

  return (
    <div className="plan" ref={shell}>
      <div className="plan__zoom" style={{ zoom, "--plan-gutter": `${gutter}px` } as React.CSSProperties}>
        <h1 className="plan__sr">Plan: demand and supply</h1>

        {!d ? (
          <>
            {bar(true)}
            <main className="plan__main"><p className="plan__state" role="status">{record.state === "loading" ? basis : `Working out ${word}${progress ? `: ${progress}` : ""}…`}</p></main>
          </>
        ) : mode === "wall" ? (
          <>
            {bar(false)}
            <div className="plan__top is-wall">
              {controls}
              <PlanWide d={d} width={Math.floor(design)} height={vh - 58} mode="wall" label={aria} />
            </div>
            <main className="plan__main">
              <Key wide />
              <Answers d={d} word={word} source={source} />
              {oneLine}
              <Details d={d} word={word} rows={rows} source={source} left={left.length} />
            </main>
          </>
        ) : mode === "mid" ? (
          <>
            {bar(true)}
            <main className="plan__main">
              <PlanWide d={d} width={drawW} height={vh} mode="mid" label={aria} />
              <Key wide />
              <Answers d={d} word={word} source={source} />
              {oneLine}
              <Details d={d} word={word} rows={rows} source={source} left={left.length} />
            </main>
          </>
        ) : (
          <>
            <div className="plan__top is-tall">
              {bar(false)}
              <TallIsland width={Math.floor(design)} label="The island and the airport road, Airport at the north end and Rawai at the south." />
            </div>
            <div className="plan__tall-controls">{pages}{controls}</div>
            <main className="plan__main">
              <TallChart d={d} width={drawW} label={aria} />
              <Key wide={false} />
              <Answers d={d} word={word} source={source} />
              {oneLine}
              <Details d={d} word={word} rows={rows} source={source} left={left.length} />
            </main>
          </>
        )}
      </div>
    </div>
  );
}

// ── the key ───────────────────────────────────────────────────────────────

function Key({ wide }: { wide: boolean }) {
  return (
    <p className="plan__key">
      <span className="plan__keyitem"><span className="plan__swatch plan__swatch--carried" />carried once the added buses run</span>
      <span className="plan__keyitem"><span className="plan__swatch plan__swatch--left" />still missed</span>
            {wide && <span className="plan__keyitem"><span className="plan__swatch plan__swatch--fwd" />bus to Rawai</span>}
      {wide && <span className="plan__keyitem"><span className="plan__swatch plan__swatch--rev" />bus to the airport</span>}
      {wide && <span className="plan__keyitem">thin: runs today · thick: added</span>}
      <span className="plan__keyitem">bars are the hour riders would set off</span>
    </p>
  );
}

// ── the three answers ─────────────────────────────────────────────────────

/** "10:00 to 15:00 and 19:00 to 22:00" from a list of clock hours. */
function spansOf(hours: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < hours.length; ) {
    let j = i;
    while (j + 1 < hours.length && hours[j + 1] === hours[j]! + 1) j++;
    out.push(`${hh(hours[i]!)}:00 to ${hh(hours[j]! + 1)}:00`);
    i = j + 1;
  }
  return out.length ? out.join(" and ") : "none";
}

function Answers({ d, word, source }: { d: PlanSummary; word: string; source: Source }) {
  const inn = d.endTotals.in;
  const out = d.endTotals.out;
  const early = earlyMorning(d);
  const trips = (end: "in" | "out", from = 0) => d.hours.filter((h) => h.hour >= from && h.end[end].onDemandTrips.central >= 1).map((h) => h.hour);
  const sum = (end: "in" | "out", from = 0) => d.hours.filter((h) => h.hour >= from).reduce((a, h) => a + h.end[end].onDemandTrips.central, 0);
  const carriedIn = Math.max(0, inn.missed.central - inn.residual.central);
  const before = d.ledger.before;
  const after = d.ledger.after;
  const vehicles = Math.max(0, after.busesRequired - before.busesRequired);
  /** No bus pays for itself at half the modelled riders, so none is added. */
  const none = d.busesLow !== null && carriedIn < 1 && after.fwd.departures === before.fwd.departures;
  const min = (v: number | null) => (v === null ? "unknown" : n0(v));
  const change = (a: number | null, b: number | null) => (min(a) === min(b) ? `stays ${min(a)} min` : `${min(a)} to ${min(b)} min`);
  const oneWay = BUS_CAPACITY * FARE_THB;
  void word;

  return (
    <section className="plan__answers" aria-label="The three answers">
      <div className="plan__answer">
        <h2 className="plan__q">What fixes it at the airport</h2>
        <p className="plan__note">
          {none ? "No added bus is sure to pay for itself, so this day adds none. It is on-demand work: about" : `The added buses carry about ${n0(about(carriedIn))} of them. The rest is on-demand work: about`} {n0(Math.round(sum("in")))} trips
          of {BUS_CAPACITY} seats, mostly {spansOf(trips("in"))}.
        </p>
      </div>
      <div className="plan__answer">
        <h2 className="plan__q">What the buses can do</h2>
        <p className="plan__note">
          {none
            ? `${source === "published" ? "The timetable" : "A typical recorded day"} needs ${n0(before.busesRequired)} buses for its ${n0(before.fwd.departures)} departures from the airport and ${n0(before.rev.departures)} from Rawai. If only half the modelled riders came, one more bus would lose money. “Add buses” shows what pays if they all come. `
            : d.busesLow
            ? `${vehicles > 0 ? `+${vehicles} bus${vehicles === 1 ? "" : "es"}` : "No extra bus"} (${n0(before.busesRequired)} to ${n0(after.busesRequired)}) ${vehicles === 1 ? "runs" : "run"} ${n0(after.fwd.departures)} departures from the airport and ${n0(after.rev.departures)} from Rawai, not ${n0(before.fwd.departures)} and ${n0(before.rev.departures)}. `
            : "The data cannot settle how many buses to add: even at half the modelled riders every bus the timetable has room for would still pay. "}
          {none ? `Average wait ${min(before.fwd.averageWaitMin)} min, longest gap ${min(before.fwd.longestGapMin)} min.` : `Average wait ${change(before.fwd.averageWaitMin, after.fwd.averageWaitMin)}, longest gap ${change(before.fwd.longestGapMin, after.fwd.longestGapMin)}.`}
          {oneWay < ROUND_TRIP_BAHT ? ` A full bus one way earns ฿${n0(oneWay)} and the round trip costs about ฿${n0(ROUND_TRIP_BAHT)}, so a bus that comes back empty does not pay.` : ""}
          {none ? "" : " This counts the driving only. “Add buses” counts buying them too."}
          {source === "published" ? " On the published timetable, not on recorded days." : ""}
        </p>
      </div>
      <div className="plan__answer">
        <h2 className="plan__q">What fixes it at Rawai</h2>
        <p className="plan__note">
          {early.missed >= 25
            ? `About ${n0(about(early.missed))} set off before ${hh(early.cut)}:00 and no bus lands at the airport before about ${early.arrival}${none ? "" : `, so the added buses carry ${early.carried < 10 ? "none" : `only about ${n0(about(early.carried))}`}`}. `
            : `The first bus lands at the airport at about ${early.arrival}. `}
          The rest is about {n0(Math.round(sum("out", early.cut)))} on-demand trips, mostly {spansOf(trips("out", early.cut))}.
        </p>
      </div>
    </section>
  );
}

// ── the working ───────────────────────────────────────────────────────────

function Details({ d, word, rows, source, left }: { d: PlanSummary; word: string; rows: ReturnType<typeof recordedDaysOf>; source: Source; left: number }) {
  return (
    <div className="plan__lower">
      <section className="plan__ledger" aria-label="What the timetable gives a rider">
        <h2 className="plan__h">The timetable, before and after</h2>
        <table>
          <thead>
            <tr><th scope="col"><span className="plan__sr">Measure</span></th><th scope="col">Now</th><th scope="col">With the added trips</th></tr>
          </thead>
          <tbody>
            <Row label="Airport → Rawai departures" a={d.ledger.before.fwd.departures} b={d.ledger.after.fwd.departures} />
            <Row label="Rawai → Airport departures" a={d.ledger.before.rev.departures} b={d.ledger.after.rev.departures} />
            <Row label="Average wait, airport side" a={d.ledger.before.fwd.averageWaitMin} b={d.ledger.after.fwd.averageWaitMin} unit=" min" />
            <Row label="Average wait, Rawai side" a={d.ledger.before.rev.averageWaitMin} b={d.ledger.after.rev.averageWaitMin} unit=" min" />
            <Row label="Longest gap, airport side" a={d.ledger.before.fwd.longestGapMin} b={d.ledger.after.fwd.longestGapMin} unit=" min" />
            <Row label="Buses the timetable needs" a={d.ledger.before.busesRequired} b={d.ledger.after.busesRequired} />
          </tbody>
        </table>
        <p className="plan__note">Typical of the days used, from the departure list alone, no demand model. Average wait is for a rider who turns up at a random minute.</p>

        <details className="plan__table">
          <summary>Hour-by-hour figures (modelled)</summary>
          <div className="plan__scroll">
            <table>
              <thead>
                <tr><th scope="col">Hour</th><th scope="col">Airport missed</th><th scope="col">Left</th><th scope="col">Trips</th><th scope="col">Rawai missed</th><th scope="col">Left</th><th scope="col">Trips</th></tr>
              </thead>
              <tbody>
                {d.hours.map((h) => (
                  <tr key={h.hour}>
                    <th scope="row">{hh(h.hour)}:00</th>
                    <td>{range(h.end.in.missed)}</td><td>{n0(h.end.in.residual.central)}</td><td>{n0(h.end.in.onDemandTrips.central)}</td>
                    <td>{range(h.end.out.missed)}</td><td>{n0(h.end.out.residual.central)}</td><td>{n0(h.end.out.onDemandTrips.central)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="plan__note">“Left” is what is still missed after the added buses. “Trips” are whole on-demand buses of {BUS_CAPACITY} seats at that end. The Rawai side is booked at the hour a rider would have to set off by road to make the check-in. At the airport side, hour 23 also holds riders still queued when the last bus has gone.</p>
        </details>

        {source === "as-ran" && (
          <details className="plan__table">
            <summary>The {rows.length} recorded {word}s</summary>
            <table>
              <thead>
                <tr><th scope="col">Date</th><th scope="col">Trips, down and up</th><th scope="col">Counted</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.date}>
                    <th scope="row">{shortDate(r.date)}</th>
                    <td>{r.southbound} and {r.northbound}</td>
                    <td className="plan__why">{r.used ? "yes" : `no: ${r.why}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </section>

      <section className="plan__assume" aria-label="Assumptions behind the modelled figures">
        <h2 className="plan__h">Modelled: what it assumes</h2>
        {(source === "as-ran" || d.busesLow) && (
          <p className="plan__note plan__note--lead">
            {source === "as-ran" ? "Only trips recorded in full count, so a lost trip shows as missed riders." : ""}{source === "as-ran" && left > 0 ? ` ${left} recorded ${word}${left === 1 ? " is" : "s are"} left out (see the list under the timetable).` : ""}
            {d.busesLow ? ` A bus is added only if half the modelled riders would still pay ฿${n0(ROUND_TRIP_BAHT)} for each round trip it drives: ${d.n > 1 ? `usually ${n0(d.busesLow.typical)} added shift${n0(d.busesLow.typical) === "1" ? "" : "s"}, between ${d.busesLow.min} and ${d.busesLow.max} across the recorded days` : `${d.recommendedBuses} added shift${d.recommendedBuses === 1 ? "" : "s"}`}.` : ""}
          </p>
        )}
        <p className="plan__note plan__note--lead">
          The passenger counters read zero, so riders are modelled from flights and capture rates. The range runs from
          ×{CAPTURE_SCALES.low} to ×{CAPTURE_SCALES.high} of those rates. A bus is judged by whether its extra riders pay for the round trips it drives.
        </p>
        <dl>
          <dt>Capture rate</dt><dd>3–7% of arriving and departing passengers, by where they fly from.</dd>
          <dt>Fare</dt><dd>฿{FARE_THB} each way.</dd>
          <dt>Bus</dt><dd>{BUS_CAPACITY} seats.</dd>
          <dt>Cost of a round trip</dt><dd>฿{n0(ROUND_TRIP_BAHT)} by estimate, for diesel, driver, repairs and insurance, as on <a href={appPath("/roi")}>What a trip earns</a>. Buying the bus, about ฿{(ASSUMED.busBaht / 1e6).toFixed(1)} million, is not in it.</dd>
          <dt>Flights</dt><dd>{flightGapNote()}</dd>
          <dt>Added buses</dt><dd>Start where the queue is worst, make as many round trips as their riders pay for, and leave only inside the hours the published timetable runs.</dd>
          <dt>Rawai riders</dt><dd>A rider needs to be at the airport an hour before the flight, and takes the latest bus that gets there in time and not more than three hours early.</dd>
        </dl>
      </section>
    </div>
  );
}

function Row({ label, a, b, unit = "" }: { label: string; a: number | null; b: number | null; unit?: string }) {
  const f = (v: number | null) => (v === null ? "—" : `${n0(v)}${unit}`);
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{f(a)}</td>
      <td>{f(b)}</td>
    </tr>
  );
}
