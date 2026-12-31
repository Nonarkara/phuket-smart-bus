/**
 * Dispatch (/ops/dispatch): which bus to send next from each end of the airport
 * road, and when, from where the buses are now. Under it, the same rule tried on
 * every recorded day. Rules: STYLE.md, "Dispatch".
 */
import { useEffect, useMemo, useState } from "react";
import { HOLD_MIN, MIN_GAP, REST_CHOICES, type End, type Send } from "@shared/dispatch";
import { hhmm } from "@shared/insights";
import { paceFromJson, type Pace } from "@shared/pace";
import type { ResearchDay } from "@shared/research";
import tried from "../../data/dispatch.json";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { AHEAD_MIN, desk, END_NAME, ENDS, message, STALE_MIN, stateText, type Desk } from "../../engine/dispatchDesk";
import { bangkokServiceDate } from "../../engine/time";
import { appPath, researchPath } from "../../lib/paths";
import { NowDrawing, roadLayout, type DrawnBus } from "./NowDrawing";
import { SeaFrame, type Room } from "./SeaFrame";
import { LONG_WAIT, WaitsDrawing } from "./WaitsDrawing";
import "./dispatch.css";

type Rest = (typeof REST_CHOICES)[number];
const TO: Record<End, string> = { A: "to Rawai", R: "to the airport" };
const read = <T,>(key: string, or: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? or; } catch { return or; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private window: the choice lasts for this visit */ } };

export function Dispatch() {
  const { day, pace, failed, now } = useToday();
  const [rest, setRest] = useState<Rest>(() => { const r = read<number>("dispatch:rest", 45); return REST_CHOICES.find((c) => c === r) ?? 45; });
  const [out, setOut] = useState<{ date: string; plates: string[] }>(() => read("dispatch:out", { date: "", plates: [] }));
  const [picked, setPicked] = useState<string | null>(null);
  const plates = day && out.date === day.date ? out.plates : [];
  const d = useMemo(() => (day && pace ? desk(day, pace, now, rest, new Set(plates)) : null), [day, pace, now, rest, plates.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (plate: string) => {
    const next = { date: day!.date, plates: plates.includes(plate) ? plates.filter((p) => p !== plate) : [...plates, plate] };
    setOut(next);
    keep("dispatch:out", next);
  };
  const stale = d !== null && (d.behind === null || d.behind > STALE_MIN);
  return (
    <SeaFrame place="dispatch" title="Dispatch: which bus leaves next" className="dp" controls={d && <span className="dp-clock">{hhmm(d.now)}</span>}>
      {(room) => (
        <>
          {!d && <p className={`sea__state${failed ? " is-warn" : ""}`} role="status">{failed ? "Today’s bus positions did not load. Trying again every minute." : "Reading where the buses are…"}</p>}
          {d && <Road room={room} d={d} picked={picked} pick={setPicked} />}
          {d && stale && <p className="sea__state is-warn" role="status">{d.behind === null ? "No airport bus has been heard today, so there is nothing to advise yet." : `The last position is ${Math.round(d.behind)} minutes old. No advice until the buses are heard again.`}</p>}
          {d && !stale && (
            <>
              <div className="dp-ends">
                {ENDS.map((end) => <EndList key={end} end={end} d={d} picked={picked} pick={setPicked} take={toggle} />)}
              </div>
              <Tools d={d} rest={rest} setRest={(r) => { setRest(r); keep("dispatch:rest", r); }} plates={plates} back={toggle} />
            </>
          )}
          <Proof room={room} rest={rest} />
        </>
      )}
    </SeaFrame>
  );
}

/** Today's record once a minute, the usual pace once, and a clock. */
function useToday() {
  const [day, setDay] = useState<ResearchDay | null>(null);
  const [pace, setPace] = useState<Pace | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const stop = new AbortController();
    const get = async (path: string) => {
      const res = await fetch(researchPath(path), { cache: "no-store", signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)]) });
      const body = (await res.json()) as { ok?: boolean };
      if (!res.ok || !body.ok) throw new Error(`code ${res.status}`);
      return body as unknown;
    };
    let havePace = false;
    const load = async () => {
      try {
        const [today, usual] = await Promise.all([
          get(`/api/research/day?date=${bangkokServiceDate(Date.now())}`) as Promise<ResearchDay>,
          havePace ? null : (get("/api/research/pace") as Promise<{ pace: unknown }>),
        ]);
        if (stop.signal.aborted) return;
        if (usual) { setPace(paceFromJson(usual.pace)); havePace = true; }
        setDay(today);
        setNow(Date.now());
        setFailed(false);
      } catch { if (!stop.signal.aborted) setFailed(true); }
    };
    void load();
    const every = setInterval(() => void load(), 60_000);
    const tick = setInterval(() => setNow(Date.now()), 20_000);
    return () => { stop.abort(); clearInterval(every); clearInterval(tick); };
  }, []);
  return { day, pace, failed, now };
}

// ── the road ────────────────────────────────────────────────────────────────
const placeAt = (metres: number) => {
  const { poly, cum } = AIRPORT_LINE;
  const i = Math.max(1, Math.min(poly.length - 1, cum.findIndex((c) => c >= metres)));
  const [a, b] = [poly[i - 1]!, poly[i]!];
  return { lat: b[0]!, lng: b[1]!, heading: (Math.atan2((b[1]! - a[1]!) * Math.cos((a[0]! * Math.PI) / 180), b[0]! - a[0]!) * 180) / Math.PI };
};

function Road({ room, d, picked, pick }: { room: Room; d: Desk; picked: string | null; pick: (p: string | null) => void }) {
  const { w, h, tall } = room;
  const height = tall ? Math.round(w * 0.36) + 40 : Math.round(Math.max(230, Math.min(h * 0.36, w * 0.24)));
  const layout = useMemo(() => roadLayout(w, 0, height, tall ? 26 : 120), [w, height, tall]);
  const buses: DrawnBus[] = d.buses.flatMap((b) => {
    if (b.state === "silent") return [];
    const coming = b.state === "coming";
    const p = placeAt((d.at.get(b.plate) ?? 0) * 1000);
    return [{ id: b.plate, plate: b.plate, lat: p.lat, lng: p.lng, heading: b.end === "A" && coming ? p.heading + 180 : p.heading, moving: coming, airportLine: true }];
  });
  const standing = d.buses.filter((b) => b.state === "here").length;
  const driving = d.buses.filter((b) => b.state === "coming").length;
  return (
    <section className="dp-road" aria-label="Where the buses are">
      <NowDrawing width={w} height={height} layout={layout} buses={buses} nameSize={tall ? 14 : 18} focusedId={picked} onBus={(id) => pick(id === picked ? null : id)}
        label={`The airport road: ${driving} buses driving, ${standing} standing at an end`} />
    </section>
  );
}

// ── one end ─────────────────────────────────────────────────────────────────
function EndList({ end, d, picked, pick, take }: { end: End; d: Desk; picked: string | null; pick: (p: string | null) => void; take: (plate: string) => void }) {
  const sends = d.sends.filter((s) => s.end === end);
  const first = sends[0];
  if (!first) {
    return (
      <section className={`dp-end is-${end}`}>
        <h2>From {END_NAME[end]}</h2>
        <p className="dp-lead">No bus to send in the next {AHEAD_MIN / 60} hours.</p>
      </section>
    );
  }
  const longest = sends.reduce((m, s) => (s.gap !== null && s.gap > (m.gap ?? 0) ? s : m), first);
  const since = d.last[end];
  const go = first.at <= d.now + 1;
  return (
    <section className={`dp-end is-${end}`} aria-label={`From ${END_NAME[end]}, ${TO[end]}`}>
      <div className="dp-say">
        <p className="sea__figure">{go ? "Now" : hhmm(first.at)}</p>
        <div>
          <h2>Send {first.plate} from {end === "A" ? "the airport" : "Rawai"}</h2>
          <p className="dp-lead">{why(first, d)}{since !== null && ` The last bus left at ${hhmm(since)}.`}</p>
          {longest.gap !== null && longest.gap > LONG_WAIT && (
            <p className="is-warn">{longest === first ? "That is a wait of" : `Before ${hhmm(longest.at)} there is a wait of`} {Math.round(longest.gap)} minutes{longest.ready > longest.at - longest.gap + LONG_WAIT ? ", because no bus is ready sooner" : ""}.</p>
          )}
        </div>
      </div>
      <ol className="dp-list">
        {sends.map((s) => <Row key={`${s.plate} ${s.at}`} s={s} d={d} on={picked === s.plate} pick={() => pick(picked === s.plate ? null : s.plate)} take={() => take(s.plate)} />)}
      </ol>
      <p className="dp-axis" aria-hidden="true"><span>now</span>{[1, 2, 3, 4].map((h) => <span key={h}>+{h} h</span>)}</p>
      {d.open[end].length > 0 && <p className="dp-open">Printed times with no bus: {d.open[end].map(hhmm).join(", ")}.</p>}
    </section>
  );
}

const why = (s: Send, d: Desk) => {
  const held = s.at - s.printed;
  const bus = s.here > d.now ? `It gets there about ${hhmm(s.here)}.` : `It has been ${stateText(s, d.now)}.`;
  return `${bus} ${held < 2 ? `Printed time ${hhmm(s.printed)}.` : `${Math.round(held)} minutes after the printed ${hhmm(s.printed)}, to share out the wait behind it.`}`;
};

function Row({ s, d, on, pick, take }: { s: Send; d: Desk; on: boolean; pick: () => void; take: () => void }) {
  const at = (m: number) => `${(Math.max(0, Math.min(1, (m - d.now) / AHEAD_MIN)) * 100).toFixed(2)}%`;
  const long = s.gap !== null && s.gap > LONG_WAIT;
  return (
    <li className={`dp-row${on ? " is-on" : ""}${s.later ? " is-later" : ""}`}>
      <button type="button" className="dp-bus" aria-pressed={on} onClick={pick}>
        <b>{hhmm(s.at)}</b> <span>{s.plate}</span> <small>{stateText(s, d.now)}</small>
      </button>
      <span className="dp-track" aria-hidden="true">
        <i className="is-rest" style={{ left: at(s.here), right: `calc(100% - ${at(Math.min(s.ready, s.at))})` }} />
        <i className="is-ready" style={{ left: at(s.ready), right: `calc(100% - ${at(s.at)})` }} />
        <i className="is-go" style={{ left: at(s.at) }} />
      </span>
      <span className={`dp-gap${long ? " is-warn" : ""}`}>{s.gap === null ? "first" : `${Math.round(s.gap)} min`}</span>
      {s.later ? <span /> : <button type="button" className="dp-out" onClick={take} aria-label={`Take ${s.plate} out of the plan`}>Take out</button>}
    </li>
  );
}

function Tools({ d, rest, setRest, plates, back }: { d: Desk; rest: Rest; setRest: (r: Rest) => void; plates: string[]; back: (p: string) => void }) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const text = message(d);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied("yes"); } catch { setCopied("failed"); } };
  const silent = d.buses.filter((b) => b.state === "silent");
  return (
    <div className="dp-tools">
      <div className="dp-rest">
        <span id="dp-rest">Rest and charging before a bus leaves again</span>
        <div className="sea__seg" role="group" aria-labelledby="dp-rest">
          {REST_CHOICES.map((r) => <button key={r} type="button" aria-pressed={r === rest} onClick={() => setRest(r)}>{r} min</button>)}
        </div>
      </div>
      <button type="button" className="dp-copy" onClick={() => void copy()}>{copied === "yes" ? "Copied" : "Copy the list for the drivers"}</button>
      {copied === "failed" && <pre className="dp-text">{text}</pre>}
      <ul className="dp-legend" aria-label="Key">
        <li><i className="is-rest" />resting</li><li><i className="is-ready" />ready, waiting its turn</li><li><i className="is-go" />leaves</li><li>minutes: the wait since the bus before</li>
      </ul>
      {plates.length > 0 && <p className="dp-note">Taken out today: {plates.map((p) => <button key={p} type="button" className="sea__link" onClick={() => back(p)}>{p}, put back</button>)}</p>}
      {silent.length > 0 && <p className="dp-note is-quiet">Not counted on, because their trackers are silent: {silent.map((b) => `${b.plate} (last heard ${hhmm(b.seen)})`).join(", ")}.</p>}
    </div>
  );
}

// ── tried on the record ─────────────────────────────────────────────────────
type Pair = { A: { long: number; longest: number; turnUp: number }; R: { long: number; longest: number; turnUp: number } };
type Told = { days: number; was: Pair; rest: Record<string, Pair & { fewer: number; same: number; more: number }> };
const ALL = tried.all as Told, UNSEEN = tried.unseen as Told & { through: string };
type Times = Record<End, number[]>;
const DAYS = tried.days as { date: string; was: Times; by: Record<string, Times> }[];
const dayName = (iso: string, long = false) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: long ? "long" : undefined, day: "numeric", month: long ? "long" : "short", timeZone: "UTC" });
const both = (p: Pair, k: "long") => Math.round(p.A[k] + p.R[k]);
const longIn = (t: Times, was: Times) => ENDS.reduce((n, e) => {
  const [first, last] = [was[e][0]!, was[e].at(-1)!];
  const x = [first, ...t[e].filter((m) => m > first && m < last), last];
  return n + x.slice(1).filter((m, i) => m - x[i]! > LONG_WAIT).length;
}, 0);

function Proof({ room, rest }: { room: Room; rest: Rest }) {
  const [date, setDate] = useState(TYPICAL);
  const day = DAYS.find((x) => x.date === date)!;
  const by = ALL.rest[rest]!, un = UNSEEN.rest[rest]!;
  const width = room.tall ? room.w - 40 : room.w - 56;
  const { stands, reading } = tried;
  const from = 360, to = 1475;
  const scale = Math.max(90, ...[day.was, day.by[rest]!].flatMap((t) => ENDS.flatMap((e) => t[e].slice(1).map((m, i) => m - t[e][i]!))));
  const end = (times: number[]) => ({ departed: times, unseen: [], due: [], waiting: false });
  const half = room.tall ? width : Math.floor((width - 56) / 2);
  return (
    <div className="sea__body">
      <section>
        <h2>A bus was usually already there</h2>
        <p className="dp-prose">Since {dayName(tried.from)}, more than an hour passed between two buses from the airport <b>{stands.A.long} times</b>. In <b>{stands.A.there}</b> of those waits, another bus had already stood there for half an hour by the middle of the wait.</p>
        <p className="dp-prose">A bus usually stands {stands.A.usual} minutes at the airport before it leaves again, and {stands.R.usual} at Rawai. The record does not say why: some of that is rest and charging.</p>
      </section>
      <section>
        <h2>At Rawai the bus is still on the road</h2>
        <p className="dp-prose">Rawai had {stands.R.long} waits over an hour, and a bus was there in only {stands.R.there}. A long wait at Rawai is made at the airport, two and a half hours earlier. That is why this page plans both ends together.</p>
      </section>
      <section className="is-wide dp-tried">
        <h2>The same buses, sent by this page: {both(ALL.was, "long")} waits over an hour a day become {both(by, "long")}</h2>
        <p className="dp-prose">By estimate. Every recorded day was driven again with the same buses, the same number of runs and that day’s own traffic. Only the minute each bus left was chosen again, with {rest} minutes of rest. {by.fewer} of {ALL.days} days had fewer long waits, {by.same} had as many and {by.more} had more.</p>
        <DayBars rest={rest} date={date} pick={setDate} width={width} tall={room.tall} />
        <p className="dp-key"><i className="is-was" />as driven <i className="is-by" />sent by this page. Waits over an hour, both ends, each day. Pick a day.</p>
        <h3>{dayName(date, true)}{date === TYPICAL && ", a middling day"}</h3>
        <div className="dp-pair">
          {ENDS.map((e) => (
            <div key={e}>
              <WaitsDrawing title={`${END_NAME[e]}, as driven`} way={e === "A" ? "fwd" : "rev"} day={end(day.was[e])} width={half} height={150} from={from} to={to} now={null} scale={scale} upTo={null} />
              <WaitsDrawing title={`${END_NAME[e]}, sent by this page`} way={e === "A" ? "fwd" : "rev"} day={end(day.by[rest]![e])} width={half} height={150} from={from} to={to} now={null} scale={scale} upTo={null} />
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>What it does not do</h2>
        <p className="dp-prose">It does not make the average wait much shorter. Somebody who turns up without looking waits {Math.round(by.A.turnUp)} minutes at the airport in place of {Math.round(ALL.was.A.turnUp)}, and {Math.round(by.R.turnUp)} at Rawai in place of {Math.round(ALL.was.R.turnUp)}. It takes away the long waits, not the ordinary ones. For more buses an hour, <a href={appPath("/opsim")}>see the simulator</a>.</p>
      </section>
      <section>
        <h2>Tested on days it had not seen</h2>
        <p className="dp-prose">The rule was written on December. The {UNSEEN.days} days before that were kept for the test: long waits went from {both(UNSEEN.was, "long")} a day to {both(un, "long")}, with fewer on {un.fewer} days and more on {un.more || "none"}.</p>
      </section>
      <details className="sea__more">
        <summary>How it decides, and what it cannot know</summary>
        <ul>
          <li>It takes every bus at an end or on its way there and spreads them, so that one late bus becomes several ordinary waits. The bus that has been there longest goes first.</li>
          <li>A bus never leaves before a printed time, and at most {HOLD_MIN} minutes after one. Two buses from one end are at least {MIN_GAP} minutes apart.</li>
          <li>When a bus arrives is its last position and the usual pace at that hour. One hour ahead it is usually {reading.offHour.usual} minutes off, and one time in ten {reading.offHour.tenth} or more. Two hours ahead, {reading.offTwo.usual} and {reading.offTwo.tenth}.</li>
          <li>Asked at every half hour of the last four weeks, it knew which end each bus was at or driving to {Math.round((reading.right / reading.asked) * 100)} times in 100.</li>
          <li>It does not know which driver is due a rest, which bus is charging or who has finished for the day. Take that bus out and the plan is made again.</li>
          <li>Buses that start at Kata Palm are counted once they are on the road.</li>
          <li>On the recorded days it was told how many runs each bus would make, as a dispatcher knows from the roster. Live it does not know, and assumes each bus goes out again.</li>
          <li>The days are {dayName(tried.from)} to {dayName(tried.through)}{tried.thin.length > 0 && `, without ${tried.thin.map((t) => dayName(t)).join(", ")}, when the trackers were hardly heard`}. Two weeks before them taught it the road times.</li>
        </ul>
      </details>
      <footer className="sea__foot">
        <p>Bus positions are recorded about once a minute. The page advises; it sends nothing to any bus.</p>
        <a href={appPath("/research")}>All findings</a>
      </footer>
    </div>
  );
}

/** The day the page opens on: the latest one whose change is the middle one of all days, so it flatters nobody. */
const TYPICAL = (() => {
  const change = DAYS.map((x) => ({ date: x.date, by: longIn(x.was, x.was) - longIn(x.by[45]!, x.was) }));
  const middle = [...change].sort((a, b) => a.by - b.by)[change.length >> 1]!.by;
  return change.filter((x) => x.by === middle).at(-1)!.date;
})();

function DayBars({ rest, date, pick, width, tall }: { rest: Rest; date: string; pick: (d: string) => void; width: number; tall: boolean }) {
  const days = tall ? DAYS.slice(-28) : DAYS;
  const rows = days.map((x) => ({ date: x.date, was: longIn(x.was, x.was), by: longIn(x.by[rest]!, x.was) }));
  const H = 150, BASE = H - 24, top = Math.max(...rows.map((r) => Math.max(r.was, r.by)));
  const col = width / rows.length, y = (n: number) => (n / top) * (BASE - 20);
  return (
    <svg className="sd dp-bars" width={width} height={H} role="group" aria-label="Waits over an hour on each day, as driven and sent by this page">
      {rows.map((r, i) => (
        <g key={r.date} className={r.date === date ? "is-on" : undefined} role="button" tabIndex={0} aria-pressed={r.date === date} aria-label={`${dayName(r.date)}: ${r.was} as driven, ${r.by} sent by this page`}
          onClick={() => pick(r.date)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(r.date); } }}>
          <title>{`${dayName(r.date)}: ${r.was} as driven, ${r.by} sent by this page`}</title>
          <rect className="sd-hit" x={i * col} y="0" width={col} height={H} />
          <rect className="is-was" x={i * col + col * 0.12} width={col * 0.38} y={BASE - y(r.was)} height={y(r.was)} />
          <rect className="is-by" x={i * col + col * 0.5} width={col * 0.38} y={BASE - y(r.by)} height={y(r.by)} />
          {r.date === date && <path className="dp-pick" d={`M${i * col + 1} ${BASE + 3}h${Math.max(4, col - 2)}`} />}
          {(r.date.endsWith("-01") || i === 0) && <text className="dp-num" x={i * col} y={H - 4}>{dayName(r.date)}</text>}
        </g>
      ))}
      <path className="wd-base" d={`M0 ${BASE}H${width}`} />
    </svg>
  );
}
