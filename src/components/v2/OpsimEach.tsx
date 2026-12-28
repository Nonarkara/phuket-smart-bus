/**
 * What one more bus costs and brings back, on the first screen of /opsim.
 * MoneyPairs: for each added bus, everything spent on it beside everything its
 * riders pay, over the years it lasts, with what is left standing on top.
 * SearchDay: how the computer chose the hours of each bus, run in the reader's
 * own browser on one modelled Thursday. All of it is by estimate.
 */
import type { OneMore } from "../../engine/fleetInvest";
import { addBuses, type SearchStep } from "../../engine/fleetCurve";
import { getPublishedAirportDepartures, getPublishedAirportboundTrips } from "../../engine/fleetSimulator";
import { flightDataGapHours } from "../../engine/opsFlightSchedule";
import { AIRPORT_PUBLISHED } from "../../engine/publishedRunning";
import { hhmm } from "@shared/insights";
import { BusShape } from "../passenger/IslandMap";
import { COST_INK } from "./OpsimMoney";

/** Million baht to one decimal, with its sign. */
export const gain = (n: number) => { const v = Math.round(n / 1e5) / 10; return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}`; };

export const tenth = (n: number) => Math.round(n / 1e5) * 1e5;
/** What is left, worked out from the two figures as they are printed, so a reader's own sum agrees. */
export const leftOf = (r: { back: number; spent: number }) => tenth(r.back) - tenth(r.spent);

export function MoneyPairs({ rows, added, years, width, height, onPick }: { rows: OneMore[]; added: number; years: number; width: number; height: number; onPick: (n: number) => void }) {
  const narrow = width < 560;
  const shown = rows.slice(0, Math.max(narrow ? 8 : 12, added + 2));
  const step = width / shown.length;
  const [top, base] = [26, height - 46];
  const peak = Math.max(...shown.map((r) => Math.max(r.spent, r.back)));
  const h = (v: number) => (Math.max(0, v) / peak) * (base - top);
  const bar = Math.min(26, step * 0.36);
  const words = step >= 32;
  /** With no room for every number, every third one, and the last bus added. */
  const numbered = (n: number) => words || n === added || (n % 3 === 0 && Math.abs(n - added) > 1);
  return (
    <svg className="sd os-pairs" width={width} height={height} role="img" aria-label={`For each added bus, what it costs over ${years} years beside what its riders pay. ${shown.map((r) => `Bus ${r.n}: ${gain(leftOf(r))} million baht`).join(", ")}.`}>
      {shown.map((r, k) => {
        const mid = (k + 0.5) * step;
        const tall = base - h(Math.max(r.spent, r.back));
        return (
          <g key={r.n} className={`os-bus ${r.n <= added ? "is-on" : ""} ${r.n === added ? "is-last" : ""}`} onClick={() => onPick(r.n)}>
            <rect className="sd-hit" x={k * step} y="0" width={step} height={height} />
            <g className="os-pair-of">
              <rect x={mid - bar - 1} width={bar} y={base - h(r.price)} height={h(r.price)} style={{ fill: COST_INK.purchase, stroke: COST_INK.purchase }} />
              <rect x={mid - bar - 1} width={bar} y={base - h(r.spent)} height={h(r.spent) - h(r.price)} style={{ fill: COST_INK.repairs, stroke: COST_INK.repairs }} />
              <rect className="os-back" x={mid + 1} width={bar} y={base - h(r.back)} height={h(r.back)} />
            </g>
            {(words || r.n === added) && <text className={`os-left ${leftOf(r) < 0 ? "is-short" : ""}`} x={Math.min(mid, width - 21)} y={tall - 8} textAnchor="middle">{gain(leftOf(r))}</text>}
            <g className={r.n <= added ? "is-picked" : ""} transform={`translate(${mid} ${base + 14})`}><BusShape moving scale={Math.min(1.1, step / 34)} /></g>
            {numbered(r.n) && <text className="os-count" x={mid} y={base + 40} textAnchor="middle">{r.n}</text>}
            <title>{`Added bus ${r.n}: about ${Math.round(r.riders)} more riders a day. Costs ฿${(r.spent / 1e6).toFixed(1)} million over ${years} years, brings back ฿${(r.back / 1e6).toFixed(1)} million, by estimate.`}</title>
          </g>
        );
      })}
      <path className="oe-base" d={`M0 ${base}H${width}`} />
    </svg>
  );
}

// ── how the hours were chosen ─────────────────────────────────────────────

/** Thursday carries the week's average number of flights. */
const THURSDAY = 4;
const FROM = 6;
const TO = 24;
/** The search at one strength of demand, run only as far as somebody looks. */
const searches = new Map<string, { next: () => SearchStep; steps: SearchStep[] }>();
export function searchTo(scale: number, bus: number): SearchStep[] {
  const key = scale.toFixed(2);
  let one = searches.get(key);
  if (!one) {
    const run = addBuses(THURSDAY, { southbound: getPublishedAirportDepartures(), northbound: getPublishedAirportboundTrips(), medianTripMin: AIRPORT_PUBLISHED.rev }, Number(key));
    one = { next: () => run.next().value, steps: [] };
    if (searches.size > 60) searches.clear();
    searches.set(key, one);
  }
  while (one.steps.length <= bus) one.steps.push(one.next());
  return one.steps.slice(0, bus + 1);
}

export function SearchDay({ steps, width, height }: { steps: SearchStep[]; width: number; height: number }) {
  const now = steps.at(-1)!;
  const first = steps[0]!;
  const narrow = width < 560;
  const hours = Array.from({ length: TO - FROM }, (_, k) => FROM + k);
  const x = (min: number) => ((min / 60 - FROM) / (TO - FROM)) * width;
  const [top, base] = [38, height - 34];
  const peak = Math.max(1, ...hours.map((k) => first.missedAtAirport[k]!));
  const share = (k: number, s: SearchStep) => s.missedAtAirport[k]! / peak;
  const cell = width / hours.length;
  const best = Math.max(1, ...now.tried.map((t) => t.gain));
  const gaps = flightDataGapHours().arr;
  // People come out up to an hour after they land.
  const [g0, g1] = [x((gaps[0]! + 1) * 60), x((gaps.at(-1)! + 2) * 60)];
  return (
    <svg className="sd os-search" width={width} height={height} role="img" aria-label={`People at the airport whom no bus carries, by the hour, on a modelled Thursday, with ${now.bus} added ${now.bus === 1 ? "bus" : "buses"}.${now.own.length ? ` The last one leaves the airport at ${now.own.map(hhmm).join(" and ")}.` : ""}`}>
      {hours.map((k) => (
        <g key={k}>
          <rect className="os-was" x={x(k * 60) + 2} width={cell - 4} y={base - share(k, first) * (base - top)} height={share(k, first) * (base - top)} />
          <rect className="os-missed" x={x(k * 60) + 2} width={cell - 4} y={top} height={base - top} style={{ transform: `scaleY(${share(k, now).toFixed(4)})` }} />
          {k % (narrow ? 4 : 2) === 0 && <text className="os-axis" x={x(k * 60)} y={height - 3} textAnchor={k === FROM ? "start" : "middle"}>{hhmm(k * 60)}</text>}
        </g>
      ))}
      <g className="oe-nodata"><path d={`M${g0} ${base - 8}V${base}H${g1}V${base - 8}`} />{(narrow ? ["No flight", "data"] : ["No flight data"]).map((t, k, all) => <text key={t} className="os-axis" x={(g0 + g1) / 2} y={base - 14 - (all.length - 1 - k) * 16} textAnchor="middle">{t}</text>)}</g>
      <path className="oe-base" d={`M0 ${base}H${width}`} />
      {/* Every departure tried for this bus: the more people it would pick up, the brighter. */}
      <g key={now.bus} className="os-tries">{now.tried.map((t) => <path key={t.at} d={`M${x(t.at)} ${base + 3}v10`} style={{ strokeOpacity: 0.18 + 0.82 * Math.max(0, t.gain / best) ** 3 }} />)}</g>
      {steps.slice(1, -1).flatMap((s) => s.own.map((m) => <circle key={`${s.bus}-${m}`} className="os-sent" cx={x(m)} cy={base + 8} r="3.5" />))}
      <g key={`own${now.bus}`} className="os-own is-picked">
        {now.own.map((m) => (
          <g key={m}>
            <path d={`M${x(m)} 32V${base + 13}`} />
            <g transform={`translate(${x(m)} 25)`}><BusShape moving scale={1.1} /></g>
            <text x={x(m)} y="13" textAnchor={x(m) > width - 24 ? "end" : "middle"}>{hhmm(m)}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}
