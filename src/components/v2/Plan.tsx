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
import { measuredSupplyByDow } from "../../engine/measuredSupply";
import { setMeasuredAirportSupply, type MeasuredAirportSupply } from "../../engine/fleetSimulator";
import { baseScenario, CAPTURE_SCALES, planDay, tierOne, type Band, type PlanSource } from "../../engine/planner";
import { DAILY_OPEX_PER_BUS_THB } from "../../engine/v2OpsPanel";
import { BUS_CAPACITY, FARE_THB } from "../../engine/demandSupplyEngine";
import { appPath, researchPath } from "../../lib/paths";
import type { SlimDay } from "@shared/insights";
import { bangkokDow } from "../../engine/liveOps";
import "./plan.css";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const FULL_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const n0 = (n: number) => Math.round(n).toLocaleString("en-GB");
const range = (b: Band) => (b.low === b.high ? n0(b.central) : `${n0(b.low)}–${n0(b.high)}`);
const hh = (h: number) => String(h).padStart(2, "0");
const dateLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

type RecordState = { state: "loading" } | { state: "ready"; byDow: Partial<Record<number, MeasuredAirportSupply>> } | { state: "unreachable" };

export function Plan() {
  const [dow, setDow] = useState(bangkokDow(Date.now()));
  const [want, setWant] = useState<PlanSource>("as-ran");
  const [record, setRecord] = useState<RecordState>({ state: "loading" });

  useEffect(() => {
    let alive = true;
    fetch(researchPath("/api/research/period"))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { days?: SlimDay[] }) => alive && setRecord({ state: "ready", byDow: measuredSupplyByDow(d.days ?? []) }))
      .catch(() => alive && setRecord({ state: "unreachable" }));
    return () => { alive = false; };
  }, []);

  const ran = record.state === "ready" ? record.byDow[dow] ?? null : null;
  const source: PlanSource = want === "as-ran" && ran ? "as-ran" : "published";

  const plan = useMemo(() => {
    if (record.state === "loading") return null;
    // The fleet simulator carries the supply in force; install this weekday's record, or the timetable.
    setMeasuredAirportSupply(source === "as-ran" && record.state === "ready" ? record.byDow : {});
    return { day: planDay(dow, source, DAILY_OPEX_PER_BUS_THB, FARE_THB), before: tierOne(baseScenario(dow, source)) };
  }, [dow, source, record]);

  const after = useMemo(() => (plan ? tierOne(plan.day.recommended) : null), [plan]);

  const basis =
    source === "as-ran" && ran
      ? `Buses as they ran on ${dateLabel(ran.date)}, the latest recorded ${FULL_DAYS[dow]}.`
      : record.state === "loading"
        ? "Reading the record…"
        : record.state === "unreachable"
          ? "The record could not be reached, so this plan runs on the published timetable."
          : want === "as-ran"
            ? `No recorded ${FULL_DAYS[dow]} with a usable record yet, so this plan runs on the published timetable.`
            : "The published PKSB timetable.";

  const peak = plan ? Math.max(1, ...plan.day.hours.map((h) => h.missed.high)) : 1;
  const d = plan?.day;

  return (
    <div className="plan">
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
            <button type="button" aria-pressed={source === "as-ran"} disabled={!ran} onClick={() => setWant("as-ran")}>As ran</button>
            <button type="button" aria-pressed={source === "published"} onClick={() => setWant("published")}>Timetable</button>
          </div>
        </div>
        <p className="plan__basis">{basis}</p>

        {!d ? (
          <p className="plan__state" role="status">Working out {FULL_DAYS[dow]}…</p>
        ) : (
          <>
            <section className="plan__answers" aria-label="The three answers">
              <div className="plan__answer">
                <span className="plan__figure">{range(d.missedTotal)}</span>
                <h2 className="plan__q">riders missed on a {FULL_DAYS[dow]}</h2>
                <p className="plan__note">Modelled. About {n0(d.missedTotal.central)} at the model's own rates.</p>
              </div>
              <div className="plan__answer">
                {d.settled.low ? (
                  <>
                    <span className="plan__figure plan__figure--plain">+{d.recommendedBuses}</span>
                    <h2 className="plan__q">regular buses that pay even at half the demand</h2>
                    <p className="plan__note">
                      Each one covers its ฿{n0(DAILY_OPEX_PER_BUS_THB)} day; the next would not.{" "}
                      {d.settled.central
                        ? `At the model's own rates the limit is +${d.recommendedBand.central}.`
                        : `At the model's own rates or higher the demand estimate finds no stopping point: it never runs out of riders before the timetable is full (+${d.scheduleFullAt}).`}
                    </p>
                  </>
                ) : (
                  <>
                    <span className="plan__figure plan__figure--plain">No number</span>
                    <h2 className="plan__q">regular buses to add</h2>
                    <p className="plan__note">
                      The demand estimate cannot settle this. Even at half the modelled demand every bus keeps paying until the
                      timetable has no free slot (+{d.scheduleFullAt}), and riders are still missed after that.
                    </p>
                  </>
                )}
              </div>
              <div className="plan__answer">
                <span className="plan__figure">{range(d.onDemandTotal)}</span>
                <h2 className="plan__q">on-demand trips of {BUS_CAPACITY} seats</h2>
                <p className="plan__note">
                  {d.onDemandHours.length
                    ? `Still missed after the added buses, in ${d.onDemandHours.length} hours of the day. Modelled.`
                    : "Nothing is left over once the added buses run."}
                </p>
              </div>
            </section>

            <section className="plan__chart" aria-label="Riders missed, hour by hour">
              <h2 className="plan__h">Hour by hour</h2>
              <ol className="plan__hours">
                {d.hours.map((h) => (
                  <li key={h.hour} className="plan__hour">
                    <span className="plan__plot">
                      <span className="plan__range" style={{ bottom: `${(h.missed.low / peak) * 100}%`, height: `${((h.missed.high - h.missed.low) / peak) * 100}%` }} />
                      <span className="plan__col" style={{ height: `${(h.missed.central / peak) * 100}%` }} title={`${hh(h.hour)}:00 · ${n0(h.missed.central)} riders missed (${range(h.missed)})`} />
                      <span className="plan__after" style={{ height: `${(h.residual.central / peak) * 100}%` }} />
                    </span>
                    <span className={h.onDemandTrips.central >= 1 ? "plan__od plan__od--on" : "plan__od"}>{h.onDemandTrips.central >= 1 ? h.onDemandTrips.central : "·"}</span>
                    <span className="plan__tick">{hh(h.hour)}</span>
                  </li>
                ))}
              </ol>
              <p className="plan__key">
                <span className="plan__swatch plan__swatch--bar" /> riders missed now (central)
                <span className="plan__swatch plan__swatch--range" /> half to double
                <span className="plan__swatch plan__swatch--after" /> still missed after the added buses
                <span className="plan__od-key">7</span> on-demand trips that hour
              </p>
            </section>

            <div className="plan__lower">
            <section className="plan__ledger" aria-label="What the timetable gives a rider">
              <h2 className="plan__h">The timetable, before and after</h2>
              <table>
                <thead>
                  <tr><th scope="col" /><th scope="col">Now</th><th scope="col">+{d.recommendedBuses} buses</th></tr>
                </thead>
                <tbody>
                  <Row label="Airport → Rawai departures" a={plan!.before.fwd.departures} b={after!.fwd.departures} />
                  <Row label="Rawai → Airport departures" a={plan!.before.rev.departures} b={after!.rev.departures} />
                  <Row label="Average wait, airport side" a={plan!.before.fwd.averageWaitMin} b={after!.fwd.averageWaitMin} unit=" min" />
                  <Row label="Average wait, Rawai side" a={plan!.before.rev.averageWaitMin} b={after!.rev.averageWaitMin} unit=" min" />
                  <Row label="Longest gap, airport side" a={plan!.before.fwd.longestGapMin} b={after!.fwd.longestGapMin} unit=" min" />
                  <Row label="Buses the timetable needs" a={plan!.before.busesRequired} b={after!.busesRequired} />
                </tbody>
              </table>
              <p className="plan__note">From the departure list alone, no demand model. Average wait is for a rider who turns up at a random minute.</p>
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
