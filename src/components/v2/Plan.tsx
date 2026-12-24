/**
 * /plan — the planner, drawn. The airport road lies across the island and the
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
import { useEffect, useMemo, useRef, useState } from "react";
import { setMeasuredAirportSupply } from "../../engine/fleetSimulator";
import { CAPTURE_SCALES, type Band } from "../../engine/planner";
import { about, earlyMorning, PlanDrawing } from "./PlanDrawing";
import { MIN_DAYS, planOne, recordedDaysOf, summarise, type PlanSummary } from "../../engine/planBasis";
import { DAILY_OPEX_PER_BUS_THB } from "../../engine/v2OpsPanel";
import { BUS_CAPACITY, FARE_THB } from "../../engine/demandSupplyEngine";
import { appPath, researchPath } from "../../lib/paths";
import type { SlimDay } from "@shared/insights";
import { bangkokDate, bangkokDow } from "../../engine/liveOps";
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
        runs.push(planOne(dow, targets[i]!, DAILY_OPEX_PER_BUS_THB, FARE_THB));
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
  const [px, setPx] = useState(typeof window === "undefined" ? 1440 : window.innerWidth);
  useEffect(() => {
    const el = shell.current;
    if (!el) return;
    const read = () => setPx(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const zoom = Math.min(3, Math.max(1, px / 1600));
  const design = px / zoom;
  const gutter = design < 900 ? 20 : 40;
  const drawW = Math.floor(design - gutter * 2);

  return (
    <div className="plan" ref={shell}>
      <div className="plan__zoom" style={{ zoom, "--plan-gutter": `${gutter}px` } as React.CSSProperties}>
        <h1 className="plan__sr">Plan: demand and supply</h1>
        <header className="plan__bar">
          <a className="plan__brand" href={appPath("/ops")}>Phuket Smart Bus</a>
          <nav className="plan__nav" aria-label="Screens">
            <a href={appPath("/ops")}>Now</a>
            <a href={appPath("/fleet")}>Buses</a>
            <a href={appPath("/research")}>Trips</a>
            <a href={appPath("/plan")} aria-current="page">Plan</a>
          </nav>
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
        </header>

        <main className="plan__main">
          <p className="plan__basis">
            {basis}
            {source === "as-ran" && left.length > 0 && ` ${left.length} left out (see the list below).`}
            {source === "as-ran" && " Only trips recorded in full count, so a lost trip shows as missed riders."}
            {" "}Every rider figure is modelled: the passenger counters read zero.
          </p>

          {!d ? (
            <p className="plan__state" role="status">Working out {word}{progress ? `: ${progress}` : ""}…</p>
          ) : (
            <>
              <PlanDrawing d={d} width={drawW} label={`A typical ${word}: the airport road on the island, the day's buses as lines, and the riders missed at each end by the hour. Modelled.`} />
              <Key wide={drawW >= 900} />
              <Answers d={d} word={word} source={source} />
              <Details d={d} word={word} rows={rows} source={source} />
            </>
          )}
        </main>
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
      <span className="plan__keyitem"><span className="plan__swatch plan__swatch--range" />half to double</span>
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
  const carriedOut = Math.max(0, out.missed.central - out.residual.central);
  const before = d.ledger.before;
  const after = d.ledger.after;
  const buses = d.recommendedBuses;
  const low = d.busesLow;
  const daytime = early.cut;

  return (
    <section className="plan__answers" aria-label="The three answers">
      <div className="plan__answer">
        <h2 className="plan__q">At the airport</h2>
        <p className="plan__big">
          {n0(about(inn.residual.central))}
          <span className="plan__unit"> still missed after the added buses</span>
        </p>
        <p className="plan__note">
          The added buses carry about {n0(about(carriedIn))} of the {n0(about(inn.missed.central))}. What is left is about {n0(Math.round(sum("in")))} on-demand trips
          of {BUS_CAPACITY} seats at the curb, mostly {spansOf(trips("in"))}.
        </p>
        <p className="plan__note">Average wait for a bus to Rawai: {before.fwd.averageWaitMin !== null ? `${n0(before.fwd.averageWaitMin)} min` : "unknown"} now, {after.fwd.averageWaitMin !== null ? `${n0(after.fwd.averageWaitMin)} min` : "unknown"} after.
          {before.fwd.longestGapMin !== null && after.fwd.longestGapMin !== null && ` Longest gap between buses: ${n0(before.fwd.longestGapMin)} min now, ${n0(after.fwd.longestGapMin)} after.`}</p>
      </div>

      <div className="plan__answer plan__answer--middle">
        {low ? (
          <>
            <span className="plan__figure">+{Math.max(0, after.busesRequired - before.busesRequired)}</span>
            <h2 className="plan__q">buses, from {n0(before.busesRequired)} to {n0(after.busesRequired)}</h2>
            <p className="plan__note">
              That runs {n0(after.fwd.departures)} trips a day to Rawai, not {n0(before.fwd.departures)}, and {n0(after.rev.departures)} back, not {n0(before.rev.departures)}.
            </p>
            <p className="plan__note">
              The model adds round trips one at a time and stops at the last one that still pays its ฿{n0(DAILY_OPEX_PER_BUS_THB)} day if only half the modelled riders come (modelled).
              {d.n > 1 ? ` That was +${Math.round(low.typical)} trips, between ${low.min} and ${low.max}, found on ${low.settledDays} of ${d.n} recorded ${word}s.` : ` That was +${buses} trips.`}
            </p>
          </>
        ) : (
          <>
            <span className="plan__figure">No number</span>
            <h2 className="plan__q">buses to add</h2>
            <p className="plan__note">
              The data cannot settle it. Even if only half the modelled riders turn up, every bus the timetable has room for
              ({spreadText(d.scheduleFullAt.min, d.scheduleFullAt.max)}) would still cover its cost.
            </p>
          </>
        )}
        {source === "published" && <p className="plan__note">This runs on the published timetable, not on days as recorded.</p>}
      </div>

      <div className="plan__answer">
        <h2 className="plan__q">At Rawai</h2>
        <p className="plan__big">
          {n0(about(out.residual.central))}
          <span className="plan__unit"> still cannot reach the airport</span>
        </p>
        <p className="plan__note">
          {early.missed >= 25
            ? `About ${n0(about(early.missed))} of them set off before ${hh(daytime)}:00 for an early flight. ${early.carried < 10 ? "The added buses carry none of them" : `The added buses carry about ${n0(about(early.carried))}`}: the first bus reaches the airport at about ${early.arrival}. A bus that got there earlier would start to.`
            : `The first bus reaches the airport at about ${early.arrival}.`}
          {" "}For the rest, about {n0(Math.round(sum("out", daytime)))} on-demand trips of {BUS_CAPACITY} seats, mostly {spansOf(trips("out", daytime))}
          {carriedOut - early.carried >= 25 ? `; the added buses carry about ${n0(about(carriedOut - early.carried))} of the others` : ""}.
        </p>
        <p className="plan__note">Average wait for a bus to the airport: {before.rev.averageWaitMin !== null ? `${n0(before.rev.averageWaitMin)} min` : "unknown"} now, {after.rev.averageWaitMin !== null ? `${n0(after.rev.averageWaitMin)} min` : "unknown"} after.</p>
      </div>
    </section>
  );
}

// ── the working ───────────────────────────────────────────────────────────

function Details({ d, word, rows, source }: { d: PlanSummary; word: string; rows: ReturnType<typeof recordedDaysOf>; source: Source }) {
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
        <p className="plan__note plan__note--lead">
          The passenger counters read zero, so riders are modelled from flights and capture rates. The range runs from
          ×{CAPTURE_SCALES.low} to ×{CAPTURE_SCALES.high} of those rates. A bus is judged by whether its extra riders pay its day's cost.
        </p>
        <dl>
          <dt>Capture rate</dt><dd>3–7% of arriving and departing passengers, by where they fly from.</dd>
          <dt>Fare</dt><dd>฿{FARE_THB} each way.</dd>
          <dt>Bus</dt><dd>{BUS_CAPACITY} seats.</dd>
          <dt>Cost of a bus-day</dt><dd>฿{n0(DAILY_OPEX_PER_BUS_THB)}.</dd>
          <dt>Flights</dt><dd>A typical day for this weekday, not today's board.</dd>
          <dt>Added buses</dt><dd>Start where the queue is worst, run the same duty cycle, and leave only inside the hours the published timetable runs.</dd>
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
