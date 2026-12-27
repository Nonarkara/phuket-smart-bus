/**
 * Trips, four weeks at a time (/study). Every day is a row, every mark a
 * recorded bus leaving, every salmon bar a long wait. Under it, what the day
 * ledgers kept. Only recorded figures: nothing on this page is modelled.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { SlimDay } from "@shared/insights";
import { addDays, archiveSide, daysText, waitText, WINDOW_DAYS, windowEnding, type ArchiveSide, type Way } from "../../engine/archive";
import { serviceDate } from "../../engine/busDay";
import { bangkokDate } from "../../engine/liveOps";
import { appPath, researchPath } from "../../lib/paths";
import { SeaFrame } from "./SeaFrame";
import "./study.css";

const LINES = [
  { id: "rawai-airport", name: "Airport line", ends: { fwd: "from the airport", rev: "from Rawai" } },
  { id: "patong-old-bus-station", name: "Patong line", ends: { fwd: "from Old Town", rev: "from Patong" } },
  { id: "dragon-line", name: "Dragon line", ends: { lap: "on the loop" } },
] as const;
type Line = (typeof LINES)[number];
const waysOf = (line: Line) => Object.entries(line.ends) as [Way, string][];

type DayVehicle = {
  licensePlate: string;
  totalDistanceKm: number;
  paxServed: number | null;
  paxBasis: "apc" | "counter-silent" | "no-counter";
  runs?: number;
  hoursMoving?: number;
  lostWhileMoving?: boolean;
};
type Day = {
  date: string;
  missing: boolean;
  future: boolean;
  coverage: { lastSampleAt: string | null; coveragePct: number | null } | null;
  totalTrackedVehicles: number | null;
  totalKmTracked: number | null;
  countersReporting: number | null;
  totalPaxServed: number | null;
  busesMoved?: number | null;
  totalRuns?: number | null;
  totalHoursMoving?: number | null;
  vehicles: DayVehicle[];
};
type Loaded<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "failed" };

/** Service hours when a silent collector is a fault, not night. */
const SERVICE_START_H = 5;
const COLLECTOR_STALE_MIN = 5;

const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "no data" : Math.round(n).toLocaleString("en-GB"));
const dayText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const isWeekend = (iso: string) => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay());
const bkkTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
const dayHref = (date: string, line: Line) => `${appPath("/research")}?date=${date}&line=${line.id}`;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) throw new Error(String(res.status));
  const body = await res.json() as T & { ok?: boolean };
  if (body.ok === false) throw new Error("not ok");
  return body;
}

export function Study() {
  const today = bangkokDate(Date.now());
  // The last finished service day. A service day ends at 03:00: until then yesterday's is still running and not yet in the record.
  const latest = addDays(serviceDate(Date.now()), -1);
  const [through, setThrough] = useState(latest);
  const [lineId, setLineId] = useState<Line["id"]>("rawai-airport");
  const [trips, setTrips] = useState<Loaded<{ days: SlimDay[]; pending: string[] }>>({ state: "loading" });
  const [ledgers, setLedgers] = useState<Loaded<Day[]>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const line = LINES.find((l) => l.id === lineId)!;
  const dates = useMemo(() => windowEnding(through), [through]);

  useEffect(() => {
    let alive = true;
    setTrips({ state: "loading" });
    getJson<{ days?: SlimDay[]; pending?: string[] }>(researchPath("/api/research/period"))
      .then((b) => alive && setTrips({ state: "ready", value: { days: b.days ?? [], pending: b.pending ?? [] } }))
      .catch(() => alive && setTrips({ state: "failed" }));
    return () => { alive = false; };
  }, [attempt]);

  useEffect(() => {
    let alive = true;
    setLedgers({ state: "loading" });
    // One day past the window, so from 03:00 the newest view also reads today's sample.
    getJson<{ days?: Day[] }>(`${appPath("/api/collect/week")}?from=${dates[0]}&days=${WINDOW_DAYS + 1}&detail=vehicles`)
      .then((b) => alive && setLedgers({ state: "ready", value: b.days ?? [] }))
      .catch(() => alive && setLedgers({ state: "failed" }));
    return () => { alive = false; };
  }, [dates, attempt]);

  const recorded = trips.state === "ready" ? trips.value.days : [];
  const oldest = recorded.reduce((a, d) => (d.date < a ? d.date : a), latest);
  const sides = useMemo(() => waysOf(line).map(([way]) => archiveSide(recorded, dates, line.id, way)), [recorded, dates, line]);
  const inWindow = ledgers.state === "ready" ? ledgers.value.filter((d) => dates.includes(d.date)) : [];
  const todays = ledgers.state === "ready" ? ledgers.value.find((d) => d.date === today) : undefined;

  const controls = (
    <>
      <div className="sea__seg" role="group" aria-label="Line">
        {LINES.map((l) => <button key={l.id} type="button" aria-pressed={l.id === lineId} onClick={() => setLineId(l.id)}>{l.name}</button>)}
      </div>
      <nav className="sea__seg" aria-label="How long">
        <a href={appPath("/research")}>One day</a>
        <a href={appPath("/study")} aria-current="page">Four weeks</a>
      </nav>
    </>
  );

  return (
    <SeaFrame place="trips" title={`Trips: four weeks on the ${line.name}`} className="ar" controls={controls}>
      {(room) => (
        <>
          <section aria-label={`Four weeks on the ${line.name}`}>
            <div className="ar-when">
              <p>{dayText(dates[0]!)} to {dayText(through)}</p>
              <div>
                <button type="button" disabled={trips.state !== "ready" || dates[0]! <= oldest} onClick={() => setThrough(addDays(through, -7))}>A week earlier</button>
                <button type="button" disabled={through >= latest} onClick={() => setThrough(addDays(through, 7) > latest ? latest : addDays(through, 7))}>A week later</button>
              </div>
            </div>
            {trips.state === "loading" && <p className="sea__state" role="status">Reading four weeks of trips…</p>}
            {trips.state === "failed" && (
              <p className="sea__state is-warn" role="status">The record of trips did not answer. <button type="button" onClick={() => setAttempt((a) => a + 1)}>Try again</button></p>
            )}
            {trips.state === "ready" && <Weeks sides={sides} line={line} w={room.w} h={room.h} tall={room.tall} pending={trips.value.pending} />}
          </section>
          <div className="sea__body">
            <Ledgers state={ledgers.state} days={inWindow} sides={sides} line={line} pending={trips.state === "ready" ? trips.value.pending : []} />
            {todays && <Collector day={todays} />}
            <details className="sea__more">
              <summary>How these numbers are made</summary>
              <ul>
                <li>A bus is drawn when its tracker saw it leave one end of the line, whether or not the signal lasted to the other end. A bus whose tracker was silent as it left is not drawn, so some waits were shorter than they look.</li>
                <li>A day with fewer than five departures at an end is not judged: the trackers were down, or that end was barely seen.</li>
                <li>A run is a bus leaving a halt of ten minutes or more. Hours moving count only steps of 50 m or more between positions at most three minutes apart. Runs cover every tracked bus, on every line and in town.</li>
                <li>Kilometres come from the bus’s own odometer where it sends one, and from its positions where it does not. Positions alone read about 10% short.</li>
                <li>Minutes covered is the share of 05:00 to 24:00 with at least one reading from the trackers.</li>
              </ul>
            </details>
            <footer className="sea__foot">
              <p>Everything here was recorded. Estimates of riders and money are in the <a href={appPath("/opsim")}>Simulator</a>.</p>
              <a href={`${appPath("/research")}`}>One day at a time</a>
            </footer>
          </div>
        </>
      )}
    </SeaFrame>
  );
}

// ── the four weeks ─────────────────────────────────────────────────────────
const T0 = 5 * 60;
const T1 = 25 * 60;
const HOURS = [6, 9, 12, 15, 18, 21, 24];

function Weeks({ sides, line, w, h, tall, pending }: { sides: ArchiveSide[]; line: Line; w: number; h: number; tall: boolean; pending: string[] }) {
  const gutter = tall ? 20 : 28;
  const rowH = tall ? 19 : Math.max(18, Math.min(26, (h - 328) / WINDOW_DAYS));
  const names = line.ends as Partial<Record<Way, string>>;
  const words = sides.map((s) => <Words key={s.way} side={s} from={names[s.way]!} />);
  const pair = !tall && sides.length === 2;
  // Two mirrored halves share the dates down the middle; alone or on a phone each keeps its own.
  const chart = (list: ArchiveSide[], width: number) => <Chart pending={pending} sides={list} line={line} width={width} rowH={rowH} label={list.map((s) => names[s.way]).join(" and ")} />;
  return (
    <>
      {pair
        ? <><div className="ar-words is-pair">{words}</div><div className="ar-chart">{chart(sides, w - gutter * 2)}</div></>
        : sides.map((s, i) => <div key={s.way} className="ar-one"><div className="ar-words">{words[i]}</div><div className="ar-chart">{chart([s], w - gutter * 2)}</div></div>)}
      <p className="ar-key">
        {line.id === "dragon-line" ? "" : <><b className="is-bus">Yellow</b> leaves {names.fwd!.replace("from ", "")}, white leaves {names.rev!.replace("from ", "")}. </>}
        Each mark is one recorded bus leaving. <span className="is-warn">A salmon bar</span> is a wait over {over(sides)}. A bus whose tracker was silent as it left is not drawn, so some waits were shorter.
        {pending.length > 0 && ` ${pending.length} ${pending.length === 1 ? "day is" : "days are"} still being worked out; open the page again in a minute.`}
      </p>
    </>
  );
}

const span = (min: number) => (min === 60 ? "an hour" : `${min} min`);
function over(sides: ArchiveSide[]) {
  const limits = [...new Set(sides.map((s) => s.longWaitMin))];
  return limits.length === 1 ? span(limits[0]!) : sides.map((s) => span(s.longWaitMin)).join(" one way and ") + " the other";
}

function Words({ side, from }: { side: ArchiveSide; from: string }) {
  if (side.typicalLongest === null) return <div className="ar-say"><p><b>Too few recorded days {from}</b> to give a typical wait.</p></div>;
  return (
    <div className="ar-say">
      <p className="sea__figure">{Math.round(side.typicalLongest)}</p>
      <div>
        <p><b>min is the typical longest wait of the day {from}</b></p>
        <p className="is-quiet">over {span(side.longWaitMin)} {daysText(side.withLongWait, side.judged)}</p>
      </div>
    </div>
  );
}

function Chart({ sides, line, width, rowH, label, pending }: { pending: string[]; sides: ArchiveSide[]; line: Line; width: number; rowH: number; label: string }) {
  const TOP = 26;
  const COUNT = 46;
  const pair = sides.length === 2;
  const dateW = pair ? 116 : 78;
  const height = TOP + rowH * WINDOW_DAYS + 8;
  const boxes = pair
    ? [{ l: COUNT, r: (width - dateW) / 2 }, { l: (width + dateW) / 2, r: width - COUNT }]
    : [{ l: dateW + 8, r: width - COUNT }];
  const narrow = boxes[0]!.r - boxes[0]!.l < 420;
  const y = (i: number) => TOP + i * rowH;
  const bar = Math.max(4, rowH * 0.2);
  return (
    <svg className="sd ar-svg" width={width} height={height} role="group" aria-label={`Recorded departures ${label}, a row a day`}>
      {sides.map((s, k) => {
        const box = boxes[k]!;
        const X = (m: number) => box.l + ((Math.max(T0, Math.min(T1, m)) - T0) / (T1 - T0)) * (box.r - box.l);
        const left = pair && k === 0;
        const countX = left ? box.l - 14 : box.r + 14;
        return (
          <g key={s.way} className={`ar-side is-${s.way}`}>
            {HOURS.map((hour) => (
              <g key={hour}>
                <path className="ar-grid" d={`M${X(hour * 60)} ${TOP - 6}V${height}`} />
                {(!narrow || hour % 6 === 0) && <text className="ar-small" x={X(hour * 60)} y={TOP - 12} textAnchor="middle">{String(hour % 24).padStart(2, "0")}</text>}
              </g>
            ))}
            <text className="ar-small" x={left ? countX : box.r + COUNT} y={TOP - 12} textAnchor="end">left</text>
            {s.rows.map((row, i) => (
              <g key={row.date}>
                {row.left.slice(1).map((m, j) => {
                  const from = row.left[j]!;
                  return m - from > s.longWaitMin && (
                    <rect key={j} className="ar-wait" x={X(from)} width={X(m) - X(from)} y={y(i) + rowH / 2 - bar / 2} height={bar} fillOpacity={Math.min(1, 0.32 + (m - from - s.longWaitMin) / 130)}>
                      <title>{waitText(from, m)}</title>
                    </rect>
                  );
                })}
                {row.left.map((m, j) => <rect key={j} className="ar-mark" x={X(m) - (narrow ? 1 : 1.5)} width={narrow ? 2 : 3} y={y(i) + 2.5} height={rowH - 5} />)}
                {row.left.length === 0
                  ? <text className="ar-small" x={(box.l + box.r) / 2} y={y(i) + rowH / 2 + 5} textAnchor="middle">{pending.includes(row.date) ? "still being worked out" : "no bus recorded"}</text>
                  : <text className="ar-small" x={countX} y={y(i) + rowH / 2 + 5} textAnchor={left ? "end" : "start"}>{row.left.length}</text>}
              </g>
            ))}
          </g>
        );
      })}
      {sides[0]!.rows.map((row, i) => (
        <a key={row.date} href={dayHref(row.date, line)} aria-label={`Open ${dayText(row.date)}`}>
          <rect className="sd-hit" x={pair ? (width - dateW) / 2 + 8 : 0} width={dateW - (pair ? 16 : 0)} y={y(i)} height={rowH} />
          <text className={`ar-date ${isWeekend(row.date) ? "is-weekend" : ""}`} x={pair ? width / 2 : 0} y={y(i) + rowH / 2 + 5} textAnchor={pair ? "middle" : "start"}>
            {pair ? dayText(row.date) : dayText(row.date).replace(/^(\w+), /, "$1 ")}
          </text>
        </a>
      ))}
    </svg>
  );
}

// ── what the ledgers kept ──────────────────────────────────────────────────
function Ledgers({ state, days, sides, line, pending }: { pending: string[]; state: Loaded<Day[]>["state"]; days: Day[]; sides: ArchiveSide[]; line: Line }) {
  if (state === "loading") return <p className="sea__state" role="status">Reading the day ledgers…</p>;
  if (state === "failed") return <p className="sea__state is-warn" role="status">The day ledgers did not answer.</p>;
  const kept = days.filter((d) => !d.missing && !d.future);
  const sum = (f: (d: Day) => number | null | undefined) => kept.reduce((s, d) => s + (f(d) ?? 0), 0);
  const counted = kept.some((d) => (d.countersReporting ?? 0) > 0);
  const trips = (date: string) => sides.map((s) => s.rows.find((r) => r.date === date)?.left.length ?? 0);
  const heads = ["Day", ...sides.map((s) => `Left ${(line.ends as Partial<Record<Way, string>>)[s.way]}`), "Buses that moved", "Kilometres", "Runs", "Hours moving", "Minutes covered", "Riders"];
  const table = [...days].reverse().map((d) => ({
    d,
    cells: d.missing || d.future ? null : [
      ...trips(d.date).map((n) => (n ? String(n) : pending.includes(d.date) ? "being worked out" : "none recorded")), n0(d.busesMoved), n0(d.totalKmTracked), n0(d.totalRuns), n0(d.totalHoursMoving),
      d.coverage?.coveragePct == null ? "no data" : `${Math.round(d.coverage.coveragePct)}%`,
      (d.countersReporting ?? 0) > 0 ? n0(d.totalPaxServed) : "not counted",
    ],
  }));
  const csv = () => {
    const rows = [heads.map((x, i) => (i ? x : "Date")), ...table.map(({ d, cells }) => [d.date, ...(cells ?? heads.slice(1).map(() => "no record")).map((c) => c.replaceAll(",", ""))])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `phuket-smart-bus-${days[0]?.date}-to-${days.at(-1)?.date}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <section className="ar-kept">
        <h2>What every tracked bus did</h2>
        {kept.length === 0
          ? <p>No day in these four weeks has a ledger, so there is nothing to add up.</p>
          : (
            <ul>
              <li><b>{n0(sum((d) => d.totalKmTracked))} km</b> driven by all tracked buses, on every line and in town.</li>
              <li><b>{n0(sum((d) => d.totalRuns))} runs</b> and {n0(sum((d) => d.totalHoursMoving))} hours moving.</li>
              <li><b>{kept.length} of {days.length} days</b> have a ledger.</li>
            </ul>
          )}
      </section>
      <section>
        <h2>Riders</h2>
        <p className="ar-prose">
          {kept.length === 0 ? "No ledger, so no counter reading either."
            : counted ? <><b>{n0(sum((d) => d.totalPaxServed))} riders</b> were counted, only on the buses and days whose counter worked.</>
            : <><b>Not counted.</b> Every passenger counter read zero on every one of these days, with buses driving all day. That means no working counter, not empty buses.</>}
        </p>
      </section>
      <section className="is-wide">
        <div className="ar-head"><h2>Day by day</h2>{kept.length > 0 && <button type="button" className="sea__link" onClick={csv}>Download as a table</button>}</div>
        <Scroll label="Day by day">
          <table className="sea__table">
            <thead><tr>{heads.map((x, i) => <th key={x} scope="col" className={i ? "is-num" : ""}>{x}</th>)}</tr></thead>
            <tbody>
              {table.map(({ d, cells }) => (
                <tr key={d.date}>
                  <th scope="row"><a href={dayHref(d.date, line)}>{dayText(d.date)}</a></th>
                  {cells ? cells.map((c, i) => <td key={i} className="is-num">{c}</td>) : <td colSpan={heads.length - 1}>no record</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      </section>
      <Buses days={kept} />
    </>
  );
}

const Scroll = ({ label, children }: { label: string; children: ReactNode }) => <div className="sea__scroll" tabIndex={0} role="region" aria-label={label}>{children}</div>;

function Buses({ days }: { days: Day[] }) {
  const rows = useMemo(() => {
    const by = new Map<string, { plate: string; days: number; km: number; runs: number; hours: number; lost: number; last: string }>();
    for (const d of days) for (const v of d.vehicles) {
      const r = by.get(v.licensePlate) ?? { plate: v.licensePlate, days: 0, km: 0, runs: 0, hours: 0, lost: 0, last: d.date };
      if ((v.runs ?? 0) > 0) r.days += 1;
      r.km += v.totalDistanceKm;
      r.runs += v.runs ?? 0;
      r.hours += v.hoursMoving ?? 0;
      if (v.lostWhileMoving) r.lost += 1;
      if (d.date > r.last) r.last = d.date;
      by.set(v.licensePlate, r);
    }
    return [...by.values()].sort((a, b) => b.km - a.km);
  }, [days]);
  if (rows.length === 0) return null;
  return (
    <details className="sea__more">
      <summary>Bus by bus ({rows.length})</summary>
      <Scroll label="Bus by bus">
        <table className="sea__table">
          <thead><tr>{["Bus", "Days it moved", "Kilometres", "Runs", "Hours moving", "Days it went quiet while driving", "Last heard"].map((x, i) => <th key={x} scope="col" className={i ? "is-num" : ""}>{x}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.plate}>
                <th scope="row"><a href={`${appPath("/fleet/raw")}?bus=${encodeURIComponent(r.plate)}&date=${r.last}`}>{r.plate}</a></th>
                <td className="is-num">{r.days}</td><td className="is-num">{n0(r.km)}</td><td className="is-num">{n0(r.runs)}</td><td className="is-num">{n0(r.hours)}</td><td className="is-num">{r.lost}</td><td className="is-num">{shortDay(r.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </details>
  );
}

/** Is the recorder still writing? Asked of today only: a finished day is a record, and a record does not go stale. */
function Collector({ day }: { day: Day }) {
  const last = day.coverage?.lastSampleAt ?? null;
  const age = last ? (Date.now() - Date.parse(last)) / 60_000 : null;
  const hour = Number(bkkTime(new Date().toISOString()).slice(0, 2));
  if (hour < SERVICE_START_H || (age !== null && age <= COLLECTOR_STALE_MIN)) return null;
  return <p className="is-warn is-wide" role="status">{last ? `The recorder last wrote at ${bkkTime(last)} today.` : "The recorder has written nothing today."} It should write every half minute.</p>;
}
