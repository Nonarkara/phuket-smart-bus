/**
 * /plan — the planner. Three questions, hour by hour, for one weekday:
 *
 *   1. How many riders does the service as it stands miss?
 *   2. How many buses should be added to the regular timetable?
 *   3. How many extra on-demand trips do the unusually busy hours need?
 *
 * Supply is the record (the Airport line as the buses ran it on the latest
 * recorded day of that weekday) or the published timetable. Riders are
 * MODELLED — the passenger counters read zero — so every rider figure is a
 * range (half to double the model's capture rates) and says so.
 */
import { useEffect, useMemo, useState } from "react";
import { setMeasuredAirportSupply } from "../../engine/fleetSimulator";
import { CAPTURE_SCALES, type Band } from "../../engine/planner";
import { MIN_DAYS, planOne, recordedDaysOf, summarise, type PlanSummary } from "../../engine/planBasis";
import { DAILY_OPEX_PER_BUS_THB } from "../../engine/v2OpsPanel";
import { BUS_CAPACITY, FARE_THB } from "../../engine/demandSupplyEngine";
import { appPath, researchPath } from "../../lib/paths";
import type { SlimDay } from "@shared/insights";
import { bangkokDate, bangkokDow } from "../../engine/liveOps";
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
  const peak = d ? Math.max(1, ...d.hours.map((h) => h.missed.high)) : 1;

  return (
    <div className="plan">
      <h1 className="plan__sr">Plan: demand and supply</h1>
      <header className="plan__bar">
        <a className="plan__brand" href={appPath("/ops")}>Phuket Smart Bus</a>
        <nav className="plan__nav" aria-label="Screens">
          <a href={appPath("/ops")}>Now</a>
          <a href={appPath("/fleet")}>Buses</a>
          <a href={appPath("/research")}>Trips</a>
          <a href={appPath("/plan")} aria-current="page">Plan</a>
        </nav>
      </header>

      <main className="plan__main">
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
        <p className="plan__basis">
          {basis}
          {source === "as-ran" && left.length > 0 && ` ${left.length} left out (see the list below).`}
          {source === "as-ran" && " Only trips recorded in full count, so a lost trip shows as missed riders."}
        </p>

        {!d ? (
          <p className="plan__state" role="status">Working out {word}{progress ? `: ${progress}` : ""}…</p>
        ) : (
          <>
            <section className="plan__answers" aria-label="The three answers">
              <div className="plan__answer">
                <span className="plan__figure plan__figure--plain">{range(d.missedTotal)}</span>
                <h2 className="plan__q">riders missed on a {word}</h2>
                <p className="plan__note">
                  Modelled: half to double the model's rates. About {n0(d.missedTotal.central)} at its own rates
                  {d.n > 1 ? `, ranging ${spreadText(d.missedCentral.min, d.missedCentral.max)} across the ${d.n} days.` : "."}
                </p>
              </div>
              <div className="plan__answer">
                {d.busesLow ? (
                  <>
                    <span className="plan__figure">+{Math.round(d.busesLow.typical)}</span>
                    <h2 className="plan__q">regular buses that pay even at half the demand</h2>
                    <p className="plan__note">
                      Modelled. Each covers its ฿{n0(DAILY_OPEX_PER_BUS_THB)} day; the next would not.
                      {d.n > 1
                        ? ` That point was found on ${d.busesLow.settledDays} of ${d.n} days: typically +${Math.round(d.busesLow.typical)}, between ${d.busesLow.min} and ${d.busesLow.max}.${d.busesLow.settledDays < d.n ? ` On the other ${d.n - d.busesLow.settledDays}, every bus the timetable has room for still paid.` : ""}`
                        : ""}{" "}
                      {d.busesCentral
                        ? `At the model's own rates it is about +${Math.round(d.busesCentral.typical)}.`
                        : `At the model's own rates every bus the timetable has room for (${spreadText(d.scheduleFullAt.min, d.scheduleFullAt.max)}) would still cover its cost, so the data cannot say where to stop.`}
                    </p>
                  </>
                ) : (
                  <>
                    <span className="plan__figure">No number</span>
                    <h2 className="plan__q">regular buses to add</h2>
                    <p className="plan__note">
                      Modelled, and the data cannot settle it. Even if only half the modelled riders turn up, every bus the
                      timetable has room for ({spreadText(d.scheduleFullAt.min, d.scheduleFullAt.max)}) would still cover its cost{d.n > 1 ? " on most days" : ""}
                      {d.missedTotal.central > 0 ? ", and riders are still missed after that" : ""}.
                    </p>
                  </>
                )}
              </div>
              <div className="plan__answer">
                <span className="plan__figure plan__figure--plain">{range(d.onDemandTotal)}</span>
                <h2 className="plan__q">on-demand trips of {BUS_CAPACITY} seats</h2>
                <p className="plan__note">
                  Modelled. Still missed after {d.busesLow ? `the +${d.recommendedBuses} buses` : "a full timetable"}, in a typical hour-by-hour day.
                </p>
              </div>
            </section>

            <section className="plan__chart" aria-label="Riders missed, hour by hour">
              <h2 className="plan__h">A typical {word}, hour by hour</h2>
              <ol className="plan__hours">
                {d.hours.map((h) => (
                  <li key={h.hour} className="plan__hour">
                    <span className="plan__plot">
                      <span className="plan__range" style={{ bottom: `${(h.missed.low / peak) * 100}%`, height: `${((h.missed.high - h.missed.low) / peak) * 100}%` }} />
                      <span className="plan__col" style={{ height: `${(h.missed.central / peak) * 100}%` }} title={`${hh(h.hour)}:00 · ${n0(h.missed.central)} riders missed (${range(h.missed)})`} />
                      <span className="plan__after" style={{ height: `${(h.residual.central / peak) * 100}%` }} />
                    </span>
                    <span className={h.onDemandTrips.central >= 1 ? "plan__od plan__od--on" : "plan__od"} aria-hidden="true">{h.onDemandTrips.central >= 1 ? Math.round(h.onDemandTrips.central) : "·"}</span>
                    <span className="plan__tick" aria-hidden="true">{hh(h.hour)}</span>
                    <span className="plan__sr">{hh(h.hour)}:00, {n0(h.missed.central)} riders missed (range {range(h.missed)}), {n0(h.residual.central)} still missed after the added buses, {Math.round(h.onDemandTrips.central)} on-demand trips. Modelled.</span>
                  </li>
                ))}
              </ol>
              <p className="plan__key">
                <span className="plan__keyitem"><span className="plan__swatch plan__swatch--bar" />riders missed now (central)</span>
                <span className="plan__keyitem"><span className="plan__swatch plan__swatch--range" />half to double</span>
                <span className="plan__keyitem"><span className="plan__swatch plan__swatch--after" />still missed after the added buses; the rest of the bar is carried</span>
                <span className="plan__keyitem plan__keyitem--od"><span className="plan__od-key">7</span>figure under an hour: on-demand trips</span>
              </p>
              <details className="plan__table">
                <summary>Hour-by-hour figures</summary>
                <table>
                  <thead>
                    <tr><th scope="col">Hour</th><th scope="col">Missed now</th><th scope="col">Still missed</th><th scope="col">On-demand trips</th></tr>
                  </thead>
                  <tbody>
                    {d.hours.map((h) => (
                      <tr key={h.hour}>
                        <th scope="row">{hh(h.hour)}:00</th>
                        <td>{range(h.missed)}</td>
                        <td>{range(h.residual)}</td>
                        <td>{range(h.onDemandTrips)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </section>

            <div className="plan__lower">
              <section className="plan__ledger" aria-label="What the timetable gives a rider">
                <h2 className="plan__h">The timetable, before and after</h2>
                <table>
                  <thead>
                    <tr><th scope="col"><span className="plan__sr">Measure</span></th><th scope="col">Now</th><th scope="col">+{d.recommendedBuses} buses</th></tr>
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
                <p className="plan__note">Typical of the days above, from the departure list alone, no demand model. Average wait is for a rider who turns up at a random minute.</p>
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
                <dt>Capture rate</dt><dd>3–7% of arriving and departing passengers by origin. <code>travelBehavior.ts</code></dd>
                <dt>Fare</dt><dd>฿{FARE_THB} each way. <code>demandSupplyEngine.ts</code></dd>
                <dt>Bus</dt><dd>{BUS_CAPACITY} seats. <code>demandSupplyEngine.ts</code></dd>
                <dt>Cost of a bus-day</dt><dd>฿{n0(DAILY_OPEX_PER_BUS_THB)}. <code>v2OpsPanel.ts</code></dd>
                <dt>Flights</dt><dd>A typical day for this weekday, not today's board. <code>opsFlightSchedule.ts</code></dd>
                <dt>Added buses</dt><dd>Start where the queue is worst and run the same duty cycle. <code>demandSupplyEngine.ts</code></dd>
              </dl>
            </section>
            </div>
          </>
        )}
      </main>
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
