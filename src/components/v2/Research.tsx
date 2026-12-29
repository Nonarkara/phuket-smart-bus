/** Research archive for recorded service days, backed by /api/research/day. */
import { useEffect, useMemo, useRef, useState } from "react";
import { AIRPORT_PUBLISHED, publishedRunningByDir } from "../../engine/publishedRunning";
import type { Departure } from "@shared/research";
import { appPath, researchPath } from "../../lib/paths";
import { SeaFrame, TripsNav } from "./SeaFrame";
import { clock, exampleOf, TripsDrawing, type Wait } from "./TripsDrawing";
import { LONG_WAIT, WaitsDrawing } from "./WaitsDrawing";
import { dirLabel, lineInsight, type SlimDay } from "@shared/insights";
import "./research.css";

type Trip = {
  plate: string;
  dir: "fwd" | "rev" | "lap";
  departMs: number;
  arriveMs: number;
  minutes: number;
  avgKph: number;
  stopMin: (number | null)[];
};

export type LineDay = {
  routeId: string;
  name: string;
  from: string;
  to: string;
  loop: boolean;
  lengthM: number;
  stops: { name: string; nameTh: string; alongM: number }[];
  buses: { plate: string; feed: string; points: [number, number][] }[];
  trips: Trip[];
  /** Airport line: buses that left a terminal, whether or not the rest of the trip was recorded. */
  departures?: Departure[];
};

type DayResponse = {
  ok: boolean;
  error?: string;
  date: string;
  finished: boolean;
  computedAt: string;
  fixes: number;
  lines: LineDay[];
  unassigned: { plate: string; feed: string; fixes: number; movingFixes: number }[];
};

const BKK_OFFSET_MS = 7 * 3_600_000;
/** Published PKSB end-to-end running time (timetable effective 16 Jan 2026). Only the Airport line is published. */
const TIMETABLE_MIN: Record<string, number> = { "rawai-airport": AIRPORT_PUBLISHED.line };

const serviceDateNow = () => new Date(Date.now() + BKK_OFFSET_MS - 3 * 3_600_000).toISOString().slice(0, 10);
const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
/** The archive opens a day here with ?date=. A day that is not one, or has not come yet, opens today. */
function dayInAddress(): string | null {
  const date = new URLSearchParams(window.location.search).get("date") ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && date <= serviceDateNow() ? date : null;
}
const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const hhmm = (min: number) => {
  const m = Math.round(min);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
};
const dur = (min: number | null) => {
  if (min === null) return "—";
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};
const bkkMin = (ms: number, date: string) => (ms - Date.parse(`${date}T00:00:00+07:00`)) / 60_000;

/** Minutes over (+) or under (−) the published time, the median trip, each judged against its own way. Null without a timetable. */
export function againstTimetable(routeId: string, trips: readonly Pick<Trip, "dir" | "minutes">[]): number | null {
  const published = publishedRunningByDir(routeId);
  if (!published) return null;
  return quantile(trips.flatMap((t) => (t.dir === "lap" ? [] : [t.minutes - published[t.dir]])), 0.5);
}
const overText = (n: number) => (Math.abs(n) < 1.5 ? "as long as the timetable says" : `${Math.abs(Math.round(n))} min ${n > 0 ? "longer" : "shorter"} than the timetable says`);

function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

function dirName(line: LineDay, dir: Trip["dir"]) {
  return dir === "lap" ? "Round the loop" : dir === "fwd" ? `${line.from} → ${line.to}` : `${line.to} → ${line.from}`;
}
const dirsOf = (line: LineDay): Trip["dir"][] => (line.loop ? ["lap"] : ["fwd", "rev"]);

/** Container width and the px size of 1em there, so charts draw 1:1 with the page's type. */
function useBox(min: number) {
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: min, em: 16 });
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.max(min, Math.floor(e!.contentRect.width)), em: parseFloat(getComputedStyle(el).fontSize) || 16 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, min]);
  return { ref, ...box };
}

// ── departures and waits, per direction ────────────────────────────────────
function departures(line: LineDay, dir: Trip["dir"], date: string) {
  // A bus seen leaving counts, even when the rest of its trip was not recorded.
  const left = new Set([...line.trips, ...(line.departures ?? [])].filter((t) => t.dir === dir).map((t) => t.departMs));
  const deps = [...left].map((ms) => bkkMin(ms, date)).sort((a, b) => a - b);
  const gaps = deps.slice(1).map((m, i) => ({ at: m, gap: m - deps[i]! }));
  const usual = quantile(gaps.map((g) => g.gap), 0.5);
  return { deps, gaps, usual, bunched: usual === null ? 0 : gaps.filter((g) => g.gap < usual / 3).length };
}

// ── "In short" ─────────────────────────────────────────────────────────────
function findings(line: LineDay, date: string): string[] {
  const t = line.trips;
  if (t.length === 0) return [`No complete ${line.loop ? "lap" : "trip"} on this line was recorded on ${longDate(date)}.`];
  const out: string[] = [];
  const word = line.loop ? "lap" : "trip";
  const med = quantile(t.map((x) => x.minutes), 0.5)!;
  const over = againstTimetable(line.routeId, t);
  out.push(over !== null
    ? `A ${word} usually took ${dur(med)}, ${overText(over)} for that way.`
    : `A ${word} took about ${dur(med)}.`);
  const first = Math.min(...t.map((x) => x.departMs)), last = Math.max(...t.map((x) => x.arriveMs));
  out.push(`${t.length} ${word}s by ${new Set(t.map((x) => x.plate)).size} buses, the first leaving at ${hhmm(bkkMin(first, date))} and the last arriving at ${hhmm(bkkMin(last, date))}.`);

  if (!line.loop) {
    const f = t.filter((x) => x.dir === "fwd").map((x) => x.minutes), r = t.filter((x) => x.dir === "rev").map((x) => x.minutes);
    if (f.length >= 3 && r.length >= 3) {
      const [mf, mr] = [quantile(f, 0.5)!, quantile(r, 0.5)!];
      if (Math.abs(mf - mr) >= 5) out.push(`The way to ${nameOf(mf > mr ? line.to : line.from)} is the slow one: about ${dur(Math.max(mf, mr))}, against ${dur(Math.min(mf, mr))} the other way.`);
    }
  }
  const byHour = new Map<number, number[]>();
  for (const x of t) {
    const h = Math.floor(bkkMin(x.departMs, date) / 60);
    byHour.set(h, [...(byHour.get(h) ?? []), x.minutes]);
  }
  const hours = [...byHour.entries()].filter(([, m]) => m.length >= 2).map(([h, m]) => ({ h, med: quantile(m, 0.5)! }));
  if (hours.length >= 3) {
    const slow = hours.reduce((a, b) => (b.med > a.med ? b : a)), quick = hours.reduce((a, b) => (b.med < a.med ? b : a));
    if (slow.med - quick.med >= 5) out.push(`The slowest ${word}s left around ${hhmm(slow.h * 60)} (${dur(slow.med)}); the quickest around ${hhmm(quick.h * 60)} (${dur(quick.med)}).`);
  }
  for (const d of dirsOf(line)) {
    const { gaps, usual, bunched } = departures(line, d, date);
    if (usual === null || gaps.length < 3) continue;
    const worst = gaps.reduce((a, b) => (b.gap > a.gap ? b : a));
    const where = d === "lap" ? "On the loop" : `From ${nameOf(d === "fwd" ? line.from : line.to)}`;
    out.push(`${where}, a bus left about every ${Math.round(usual)} min; the longest wait was ${Math.round(worst.gap)} min, until ${hhmm(worst.at)}.${bunched ? ` ${bunched === 1 ? "Once" : `${bunched} times`} a bus left right behind another.` : ""}`);
  }
  return out;
}

// ── chart: how long each trip took ─────────────────────────────────────────
function TripTimes({ line, date }: { line: LineDay; date: string }) {
  const { ref, w, em } = useBox(245);
  const H = 15 * em, L = 2.8 * em, R = 1.3 * em, T = 0.9 * em, B = 2 * em;
  const timetable = publishedRunningByDir(line.routeId);
  const points = line.trips.map((trip) => ({ ...trip, departure: bkkMin(trip.departMs, date) }));
  const yMax = Math.ceil(Math.max(30, timetable?.fwd ?? 0, timetable?.rev ?? 0, ...points.map((t) => t.minutes)) / 30) * 30;
  const x0 = Math.min(360, Math.floor(Math.min(...points.map((t) => t.departure)) / 60) * 60);
  const x1 = Math.max(1440, Math.ceil(Math.max(...points.map((t) => t.departure)) / 60) * 60);
  const sx = (m: number) => L + ((m - x0) / (x1 - x0)) * (w - L - R);
  const sy = (v: number) => H - B - (v / yMax) * (H - T - B);
  const ticks: number[] = [];
  const timeTicks: number[] = [];
  const timeStep = w / em < 30 ? 360 : 180;
  for (let v = 0; v <= yMax; v += yMax > 120 ? 60 : 30) ticks.push(v);
  for (let m = Math.ceil(x0 / timeStep) * timeStep; m <= x1; m += timeStep) timeTicks.push(m);
  return (
    <figure className="rs-trip-figure">
      <figcaption>
        <p className="rs-hint">{line.name} · {longDate(date)} · {points.length} recorded {line.loop ? "laps" : "trips"}. Tracker gaps can omit trips.</p>
        <ul className="rs-trip-key" aria-label="Chart legend">
          {dirsOf(line).map((dir) => (
            <li key={dir}>
              <i className={`rs-trip-key__mark is-${dir}`} aria-hidden="true" />
              <span>{dirName(line, dir)}{timetable && dir !== "lap" && <small>Published median · {timetable[dir]} min</small>}</span>
            </li>
          ))}
        </ul>
      </figcaption>
      <p className="rs-axis-label">Trip duration (minutes)</p>
      <div ref={ref} className="rs-scroll" tabIndex={0} role="region" aria-label="Trip duration plot">
        <svg className="rs-chart" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Trip duration by departure time, ${line.name}, ${longDate(date)}`}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={w - R} y1={sy(v)} y2={sy(v)} className="rs-grid" />
              <text x={L - 0.5 * em} y={sy(v) + 0.3 * em} textAnchor="end" className="rs-axis">{v}</text>
            </g>
          ))}
          {timeTicks.map((m) => (
            <g key={m}>
              <line x1={sx(m)} x2={sx(m)} y1={T} y2={H - B} className="rs-grid" />
              <text x={sx(m)} y={H - 0.65 * em} textAnchor="middle" className="rs-axis">{hhmm(m)}</text>
            </g>
          ))}
          {timetable && (["fwd", "rev"] as const).map((dir) => (
            <line key={dir} x1={L} x2={w - R} y1={sy(timetable[dir])} y2={sy(timetable[dir])}
              className={`rs-timetable rs-timetable--${dir}`} />
          ))}
          {points.map((trip, index) => {
            const x = sx(trip.departure), y = sy(trip.minutes), r = 0.28 * em;
            const title = <title>{`${trip.plate} · ${dirName(line, trip.dir)} · left ${hhmm(trip.departure)} · took ${dur(trip.minutes)}`}</title>;
            return trip.dir === "rev"
              ? <path key={index} d={`M${x} ${y - r} l${r} ${r} l${-r} ${r} l${-r} ${-r} Z`} className="rs-dot rs-dot--rev">{title}</path>
              : <circle key={index} cx={x} cy={y} r={r} className="rs-dot rs-dot--fwd">{title}</circle>;
          })}
        </svg>
      </div>
      <p className="rs-axis-label rs-axis-label--time">Departure time (Bangkok)</p>
    </figure>
  );
}

// ── how long people waited, as blocks on a clock (the drawing of Now) ──────
function Waits({ line, date, width }: { line: LineDay; date: string; width: number }) {
  const rows = dirsOf(line).map((dir) => ({ dir, ...departures(line, dir, date) })).filter((r) => r.deps.length > 1);
  const all = rows.flatMap((r) => r.deps);
  if (all.length === 0) return null;
  const from = Math.floor(Math.min(...all) / 60) * 60, to = Math.ceil(Math.max(...all) / 60) * 60;
  const scale = Math.max(90, ...rows.flatMap((r) => r.gaps.map((g) => g.gap)));
  return (
    <div className="rs-waits">
      {rows.map((r) => (
        <WaitsDrawing key={r.dir} title={r.dir === "lap" ? "Round the loop" : `From ${nameOf(r.dir === "fwd" ? line.from : line.to)}`} way={r.dir === "rev" ? "rev" : "fwd"}
          day={{ departed: r.deps, unseen: [], due: [], waiting: false }} width={width} height={170} from={from} to={to} now={null} scale={scale} upTo={null} />
      ))}
    </div>
  );
}

// ── page ───────────────────────────────────────────────────────────────────
export function Research() {
  const [date, setDate] = useState(() => dayInAddress() ?? serviceDateNow());
  const [record, setRecord] = useState<{ date: string; data?: DayResponse; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [routeId, setRouteId] = useState(() => new URLSearchParams(window.location.search).get("line") ?? "rawai-airport");
  const [focus, setFocus] = useState<string | null>(null);
  // Before the day's first trip is recorded a visitor who asked for no day gets yesterday, not an empty page.
  const choosesDay = useRef(dayInAddress() === null);
  const [early, setEarly] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let refresh: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await fetch(`${researchPath("/api/research/day")}?date=${date}`, {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
        });
        if (!(res.headers.get("content-type") ?? "").includes("json")) {
          throw new Error(`The record did not answer (code ${res.status}).`);
        }
        const body = (await res.json()) as DayResponse;
        if (!res.ok || !body.ok) throw new Error(body.error ?? `The record did not answer (code ${res.status}).`);
        if (body.date !== date || !Array.isArray(body.lines)) throw new Error("The archive returned a different or incomplete record.");
        if (controller.signal.aborted) return;
        if (choosesDay.current) {
          choosesDay.current = false;
          const shown = body.lines.find((l) => l.routeId === routeId) ?? body.lines[0];
          if (!body.finished && !shown?.trips.length) {
            setEarly(true);
            setDate(dayBefore(date));
            return;
          }
        }
        setRecord({ date, data: body });
        if (!body.finished) refresh = setTimeout(load, 60_000);
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error && error.name === "TimeoutError"
          ? "The archive took too long to respond."
          : error instanceof Error ? error.message : "The archive did not respond.";
        setRecord((previous) => ({ date, data: previous?.date === date ? previous.data : undefined, error: message }));
      }
    };
    void load();
    return () => { controller.abort(); clearTimeout(refresh); };
  }, [date, retry]);

  const current = record?.date === date ? record : null;
  const data = current?.data;
  const line = data?.lines.find((l) => l.routeId === routeId) ?? data?.lines[0];
  const said = useMemo(() => (line ? findings(line, date) : []), [line, date]);
  const word = line?.loop ? "lap" : "trip";

  const change = (next: string) => {
    if (!next || next === date) return;
    choosesDay.current = false;
    setEarly(false);
    setRecord(null);
    setFocus(null);
    setDate(next);
  };
  const step = (days: number) => change(new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10));
  const isToday = date === serviceDateNow();
  const example = useMemo(() => (line ? exampleOf(line, date) : null), [line, date]);
  const longest = useMemo<(Wait & { usual: number; last: number })[]>(() => (line ? dirsOf(line).flatMap((dir) => {
    const { gaps, usual, deps } = departures(line, dir, date);
    if (usual === null || gaps.length < 3) return [];
    const worst = gaps.reduce((a, b) => (b.gap > a.gap ? b : a));
    return [{ dir, from: worst.at - worst.gap, to: worst.at, usual, last: deps.length }];
  }) : []), [line, date]);

  const picks = (
    <>
      {data && data.lines.length > 0 && (
        <div className="sea__seg" role="group" aria-label="Line">
          {data.lines.map((l) => (
            <button key={l.routeId} type="button" onClick={() => { setRouteId(l.routeId); setFocus(null); }} aria-pressed={l.routeId === line?.routeId}>{SHORT_NAME[l.routeId] ?? l.name}</button>
          ))}
        </div>
      )}
      <div className="rs-day">
        <input type="date" aria-label="Day" value={date} onChange={(e) => change(e.target.value)} />
        <button type="button" onClick={() => step(-1)} aria-label="The day before">‹</button>
        <button type="button" onClick={() => step(1)} disabled={isToday} aria-label="The day after">›</button>
      </div>
    </>
  );

  return (
    <SeaFrame place="trips" title={`Research: how the buses ran on ${longDate(date)}`} className="rs" controls={<TripsNav current="day" />} picks={picks}>
      {(room) => {
        const words = room.tall ? 0 : 258;
        const h = room.tall ? 520 : Math.max(520, room.h - 58 - 44 - 52);
        const ends = longest.map((g) => (
          <EndWords key={g.dir} at={g.dir === "lap" ? "on the loop" : g.dir === "fwd" ? `from ${END_NAME[line!.from] ?? line!.from}` : `from ${END_NAME[line!.to] ?? line!.to}`} wait={g} />
        ));
        return (
          <div className="rs-page">
            {!current && <p className="rs-record-state" role="status">Loading the tracker record for {longDate(date)}…</p>}
            {current?.error && (
              <div className="rs-record-state rs-error">
                <p role="status">{data ? "Showing the last response for this day. Refresh failed." : `Could not load ${longDate(date)}.`} {current.error}</p>
                <button type="button" onClick={() => { setRecord(null); setRetry((attempt) => attempt + 1); }}>Try again</button>
              </div>
            )}
            {early && <p className="rs-record-state" role="status">No trip is recorded yet today, so this is yesterday.</p>}
            {data && data.fixes === 0 && <p className="rs-record-state">No position was recorded on this day.</p>}
            {data && data.fixes > 0 && !line && <p className="rs-record-state">Positions were recorded on this day, but none that belongs to a line.</p>}

        {line && data && data.fixes > 0 && (
          <>
            <section className="rs-first" style={room.tall ? undefined : { height: h }} aria-label="Every bus, all day">
              <div className="rs-words" style={room.tall ? undefined : { width: words }}>
                {ends[0]}
                {ends[1]}
              </div>
              {line.trips.length + (line.departures?.length ?? 0) === 0
                ? <p className="rs-record-state">No {word} on this line was recorded {isToday ? "yet today" : "that day"}.</p>
                : <TripsDrawing line={line} date={date} w={room.w} h={h} words={words} tall={room.tall} focus={focus} onFocus={(p) => setFocus((f) => (f === p ? null : p))}
                    waits={longest} example={example} nowMin={isToday ? bkkMin(Date.now(), date) : null} label={`Every bus on ${line.name}, ${longDate(date)}`} />}
            </section>
            <div className="rs-caption">
              <p>
                {example && !focus ? <>Read <b className="is-bus">the thick line</b>: this bus left {nameOf(example.at[0]!.name)} at {clock(example.at[0]!.min)}{example.at.length > 2 && <>, was in Patong at {clock(example.at[1]!.min)}</>} and reached {nameOf(example.at.at(-1)!.name)} at {clock(example.at.at(-1)!.min)}. </> : <>Each line is one bus. </>}
                {line.loop ? "" : <><b className="is-bus">Yellow</b> goes to {nameOf(line.to)}, white to {nameOf(line.from)}. </>}Lines far apart are a long wait. Dots: a silent tracker.
                {!data.finished && <span role="status"> Still recording.</span>}
              </p>
              {line.buses.length > 0 && (
                <label className="rs-trace-filter">Follow one bus
                  <select value={focus ?? ""} onChange={(event) => setFocus(event.target.value || null)}>
                    <option value="">All buses</option>
                    {line.buses.map((bus) => <option key={bus.plate} value={bus.plate}>{bus.plate}</option>)}
                  </select>
                </label>
              )}
            </div>

            <div className="rs-body">
            <section className="is-wide">
              <h2>The time between two buses</h2>
              <p className="rs-hint">Each block is the time from one bus to the next, the longest anybody waited for it: bigger is longer. Salmon is over {LONG_WAIT} minutes. The marks under it are the buses that left.</p>
              <Waits line={line} date={date} width={room.w - (room.tall ? 40 : 56)} />
            </section>
            <section className="rs-short" aria-label="In short">
              <h2>{longDate(date)}, in short</h2>
              <ul>{said.map((item, index) => <li key={index}>{item}</li>)}</ul>
            </section>

            {line.trips.length > 0 && (
              <>
                <section className="rs-card">
                  <h2>How long each {word} took</h2>
                  <TripTimes line={line} date={date} />
                  <details className="rs-trip-data">
                    <summary>Every {word} as a table ({line.trips.length})</summary>
                    <table className="rs-table rs-table--trips">
                      <caption className="sr-only">Recorded {word}s on {line.name}, {longDate(date)}. Times are in Bangkok time.</caption>
                      <thead><tr><th scope="col">Bus</th><th scope="col">Way</th><th scope="col">Left</th><th scope="col">Arrived</th><th scope="col" className="rs-num">Took</th></tr></thead>
                      <tbody>
                        {line.trips.map((t, i) => (
                          <tr key={i}><td>{t.plate}</td><td>{dirName(line, t.dir)}</td><td>{hhmm(bkkMin(t.departMs, date))}</td><td>{hhmm(bkkMin(t.arriveMs, date))}</td><td className="rs-num">{dur(t.minutes)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                </section>

              </>
            )}

            <details className="rs-more">
              <summary>How many minutes to each stop</summary>
              <StopProfile line={line} date={date} />
            </details>
            <WeekView key={`${date}:${line.routeId}`} routeId={line.routeId} name={line.name} loop={line.loop} date={date} />
            <PeriodView routeId={line.routeId} name={line.name} from={line.from} to={line.to} loop={line.loop} />

            <details className="rs-more">
              <summary>How these numbers are made</summary>
              <ul className="rs-method">
                <li>Positions come from both trackers behind the official map (smartbus.phuket.cloud), collected every 30 s and kept fix by fix: {data?.fixes.toLocaleString()} fixes this day (03:00 to 03:00 Bangkok). <a href={`${researchPath("/api/research/fixes")}?date=${date}&format=csv`}>Download them as CSV</a>.</li>
                <li>A trip starts at the last position at one terminal and ends at the first position at the other. Patong-line buses wait at Phuket Bus Terminal 1, so that is its terminal. Buses may leave the drawn route on the way; a trip only breaks if the tracker goes silent for 15 min or the bus jumps impossibly far.</li>
                <li>A loop lap is counted each time the bus comes round, either direction; a lap with a 15-min stand is a layover, not a lap.</li>
                <li>Stop times are interpolated between the two positions either side of the stop, when they are 5 min apart or less.</li>
                <li>Not measured: riders. Every passenger counter reads zero, so this page says nothing about how full the buses were.</li>
              </ul>
            </details>
            <footer className="sea__foot">
              <p>Only complete trips are timed. A bus whose tracker goes silent on the way leaves no trip.</p>
              <a href={appPath("/research")}>All findings</a>
            </footer>
            </div>
          </>
        )}
          </div>
        );
      }}
    </SeaFrame>
  );
}

const END_NAME: Record<string, string> = { Airport: "the airport" };
const nameOf = (end: string) => END_NAME[end] ?? end;
const SHORT_NAME: Record<string, string> = { "rawai-airport": "Airport line", "patong-old-bus-station": "Patong line", "dragon-line": "Dragon line" };

/** The longest wait at one end of the line, in the largest type on the page. */
function EndWords({ at, wait }: { at: string; wait: Wait & { usual: number } }) {
  return (
    <div className="rs-end">
      <p className="sea__figure">{Math.round(wait.to - wait.from)}</p>
      <p><b>min was the longest wait</b></p>
      <p><b>{at}</b></p>
      <p>{hhmm(wait.from)} to {hhmm(wait.to)}</p>
      <p className="is-quiet">a bus left about every {Math.round(wait.usual)} min</p>
    </div>
  );
}

// ── across the week: one day is a sample, a week is a pattern ─────────────
type DaySum = { date: string; trips: number; buses: number; median: number | null; over: number | null };

// ── the whole record: what every recorded day says together ───────────────
function PeriodView({ routeId, name, from, to, loop }: { routeId: string; name: string; from: string; to: string; loop: boolean }) {
  const [period, setPeriod] = useState<{ days: SlimDay[]; pending: string[] } | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch(researchPath("/api/research/period")).then((r) => r.json()).then((j) => { if (alive && j?.ok) setPeriod({ days: j.days, pending: j.pending ?? [] }); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const names = { from, to, loop, timetableMin: TIMETABLE_MIN[routeId] ?? null, timetableMinByDir: publishedRunningByDir(routeId) };
  const ins = useMemo(() => (period ? lineInsight(period.days, routeId, names) : null), [period, routeId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ins || ins.days < 3) return null;
  const word = loop ? "lap" : "trip";
  const hours = [...new Set(ins.byHour.map((h) => h.hour))].sort((a, b) => a - b);
  const cell = (dir: string, hour: number) => ins.byHour.find((h) => h.dir === dir && h.hour === hour);
  return (
    <section className="rs-period" aria-label={`What ${ins.days} days of GPS show`}>
      <h2>What {ins.days} days together show</h2>
      <ul>{ins.sentences.map((x, i) => <li key={i}>{x}</li>)}</ul>
      <details className="rs-period__plan">
        <summary>A timetable these buses can keep, hour by hour</summary>
        <p className="rs-hint">
          Pooled over {ins.days} days ({ins.trips} {word}s). “Usually” is the middle {word}. “Plan for” is a time that 85 {word}s in 100 kept.
          Hours with fewer than 3 {word}s are left out.
        </p>
        <div className="rs-scroll">
          <table className="rs-table">
            <thead>
              <tr><th>Leaving at</th>{ins.dirs.map((d) => <th key={d} colSpan={2} className="rs-num">{dirLabel(names, d)}</th>)}</tr>
              <tr><th />{ins.dirs.flatMap((d) => [<th key={`${d}u`} className="rs-num">usually</th>, <th key={`${d}p`} className="rs-num">plan for</th>])}</tr>
            </thead>
            <tbody>
              {hours.map((h) => (
                <tr key={h}>
                  <td>{hhmm(h * 60)}</td>
                  {ins.dirs.flatMap((d) => {
                    const c = cell(d, h);
                    return [
                      <td key={`${d}u`} className="rs-num">{c ? `${dur(c.median)} (${c.n})` : "—"}</td>,
                      <td key={`${d}p`} className="rs-num"><strong>{c ? dur(c.p85) : "—"}</strong></td>,
                    ];
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="rs-hint">
        A wait counts from one recorded departure to the next. A bus whose tracker was silent as it left is not recorded, so a long wait can be a missing bus or a missing signal. Trip times come only from {word}s followed from end to end.
        {period && period.pending.length > 0 ? ` ${period.pending.length} more ${period.pending.length === 1 ? "day is" : "days are"} still being analysed — refresh in a minute.` : ""}
      </p>
    </section>
  );
}

function WeekView({ routeId, name, loop, date }: { routeId: string; name: string; loop: boolean; date: string }) {
  const [days, setDays] = useState<DaySum[] | null>(null);
  useEffect(() => {
    let alive = true;
    const end = Date.parse(`${date}T12:00:00Z`);
    const dates = Array.from({ length: 7 }, (_, i) => new Date(end - (6 - i) * 86_400_000).toISOString().slice(0, 10));
    // Finished days come from the KV cache; a day that hasn't started (or wasn't recorded) is skipped, not zeroed.
    void Promise.all(dates.map((d) =>
      fetch(`${researchPath("/api/research/day")}?date=${d}`).then((r) => r.json()).catch(() => null).then((j: DayResponse | null): DaySum | null => {
        const l = j?.ok && j.date === d ? j.lines.find((x) => x.routeId === routeId) : null;
        if (!l) return null;
        return { date: d, trips: l.trips.length, buses: new Set(l.trips.map((t) => t.plate)).size, median: quantile(l.trips.map((t) => t.minutes), 0.5), over: againstTimetable(routeId, l.trips) };
      }),
    )).then((all) => { if (alive) setDays(all.filter((x): x is DaySum => x !== null && x.trips > 0)); });
    return () => { alive = false; };
  }, [routeId, date]);

  if (!days || days.length < 2) return null;
  const word = loop ? "lap" : "trip";
  const overall = quantile(days.map((d) => d.median).filter((m): m is number => m !== null), 0.5);
  const judged = days.flatMap((d) => (d.over === null ? [] : [d.over]));
  const timed = judged.length > 0;
  const slower = judged.filter((m) => m >= 1.5).length;
  return (
    <section className="rs-card" aria-label="Across the week">
      <h2>The {days.length} days to {longDate(date)}</h2>
      <p className="rs-week-say">
        On {name}, a {word} usually took {dur(overall)}.
        {timed && ` The usual ${word} ran longer than its own published time on ${slower} of ${judged.length} days, by ${Math.round(quantile(judged, 0.5)!)} min on a typical day.`}
      </p>
      <div className="rs-scroll">
        <table className="rs-table">
          <thead><tr><th>Day</th><th className="rs-num">{loop ? "Laps" : "Trips"}</th><th className="rs-num">Buses</th><th className="rs-num">Usual {word}</th>{timed && <th className="rs-num">Against the timetable</th>}</tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td>{longDate(d.date)}</td>
                <td className="rs-num">{d.trips}</td>
                <td className="rs-num">{d.buses}</td>
                <td className="rs-num"><strong>{dur(d.median)}</strong></td>
                {timed && <td className="rs-num">{d.over === null ? "—" : `${d.over >= 0 ? "+" : "−"}${Math.abs(Math.round(d.over))} min`}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StopProfile({ line, date }: { line: LineDay; date: string }) {
  const dirs = dirsOf(line);
  return (
    <div className="rs-scroll">
      <table className="rs-table">
        <thead><tr><th>Stop</th>{dirs.map((d) => <th key={d} className="rs-num">{dirName(line, d)}: usually (slow day)</th>)}</tr></thead>
        <tbody>
          {line.stops.map((s, si) => (
            <tr key={s.name}>
              <td>{s.name} <span className="rs-th">{s.nameTh}</span></td>
              {dirs.map((d) => {
                const since = line.trips.filter((t) => t.dir === d)
                  .map((t) => { const at = t.stopMin[si]; return at == null ? null : at - bkkMin(t.departMs, date); })
                  .filter((v): v is number => v !== null && v >= -2 && v < 300);
                return <td key={d} className="rs-num">{since.length ? `${dur(quantile(since, 0.5))} (${dur(quantile(since, 0.9))})` : "—"}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
