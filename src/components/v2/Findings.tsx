/**
 * The front page of Research (/research): what the record says, in plain words,
 * each finding standing at the place on the road it is about. Under it each
 * finding again with its drawing, then what nobody knows, how a finding is
 * made, and the data to take away. Only recorded figures.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { SlimDay } from "@shared/insights";
import { addDays, archiveSide, windowEnding, WINDOW_DAYS, type ArchiveRow, type ArchiveSide } from "../../engine/archive";
import { serviceDate } from "../../engine/busDay";
import { AIRPORT_LINE } from "../../engine/dayLines";
import { randomWait, SEEN_WITHIN, seenByDeparture, waitByHour, type HourWait, type SeenDeparture } from "../../engine/findings";
import { getPublishedAirportDepartures } from "../../engine/fleetSimulator";
import { clockHour, lostOn, monthName, PUNCTUAL, worstHour } from "../../engine/punctual";
import { oneIn, shareWithin, WALK, without } from "../../engine/walk";
import { appPath, researchPath } from "../../lib/paths";
import { ROADS, Terrain } from "../passenger/IslandMap";
import { matrixOf, toKm, toPage } from "../passenger/view";
import { LAND, roadLayout } from "./NowDrawing";
import { early, JamLines } from "./RoadTime";
import { SeaFrame, TripsNav, type Room } from "./SeaFrame";
import { WalkLand } from "./WalkDrawing";
import "./findings.css";

const LINE = AIRPORT_LINE.routeId;
const NOW = monthName(PUNCTUAL.now);
const WALK_MIN = 10;
/** A mean wait this long is drawn in salmon: half as long again as the airport's usual one. */
const LONG_MEAN = 30;
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const n0 = (n: number) => n.toLocaleString("en-GB");

type Side = { from: string; mean: number; hours: HourWait[]; worst: HourWait; best: HourWait; row: ArchiveSide };
type Record_ = { state: "loading" | "failed" } | { state: "ready"; dates: string[]; airport: Side | null; rawai: Side | null; seen: SeenDeparture[]; judged: number; trips: number };

function sideOf(days: SlimDay[], dates: string[], way: "fwd" | "rev", from: string): Side | null {
  const row = archiveSide(days, dates, LINE, way);
  const mean = randomWait(row.rows), hours = waitByHour(row.rows);
  if (mean === null || hours.length === 0) return null;
  return { from, mean, hours, row, worst: hours.reduce((a, h) => (h.min > a.min ? h : a)), best: hours.reduce((a, h) => (h.min < a.min ? h : a)) };
}

function useRecord(): Record_ {
  const [days, setDays] = useState<SlimDay[] | "failed" | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(researchPath("/api/research/period"), { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(45_000)]) })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((j: { days?: SlimDay[] }) => setDays(j.days ?? []))
      .catch(() => { if (!stop.signal.aborted) setDays("failed"); });
    return () => stop.abort();
  }, []);
  return useMemo(() => {
    if (days === null) return { state: "loading" };
    if (days === "failed") return { state: "failed" };
    const dates = windowEnding(addDays(serviceDate(Date.now()), -1));
    const airport = sideOf(days, dates, "fwd", "the airport"), rawai = sideOf(days, dates, "rev", "Rawai");
    const rows: ArchiveRow[] = airport?.row.rows ?? [];
    return {
      state: "ready", dates, airport, rawai, judged: airport?.row.judged ?? 0,
      seen: seenByDeparture(rows, [...getPublishedAirportDepartures()].sort((a, b) => a - b)),
      trips: days.reduce((s, d) => s + d.lines.reduce((q, l) => q + l.trips.length, 0), 0),
    };
  }, [days]);
}

// The findings that were counted once from the whole record.
const JAM = PUNCTUAL.ways.rev.legs.find((l) => l.from === "surin" && l.to === "cherngtalay")!;
const JAM_HOUR = worstHour(JAM.hours);
const JAM_AT = JAM.hours.find((h) => h.hour === JAM_HOUR)!;
const EARLY = early();
const KATA = EARLY[0]!;
const NEAR = shareWithin(WALK, WALK_MIN);

type Pin = { id: string; place: string; lat: number; lng: number; figure: string; unit: string; words: ReactNode; warn?: boolean };

function pinsOf(record: Record_): Pin[] {
  const stop = (name: string) => { const s = AIRPORT_LINE.stops.find((q) => q.name.trim() === name)!; return { lat: s.lat, lng: s.lng }; };
  const wait = (side: Side | null | undefined, words: (s: Side) => ReactNode, value: (s: Side) => number) => (side
    ? { figure: String(Math.round(value(side))), unit: "min", words: words(side) }
    : { figure: "–", unit: "", words: record.state === "loading" ? "Reading the last four weeks…" : "The record of the last four weeks did not answer. Load the page again." });
  const ready = record.state === "ready" ? record : null;
  return [
    { id: "wait", place: "Airport", ...stop("Phuket Airport"), ...wait(ready?.airport, () => "is the average wait if you walk out at any minute of the day", (s) => s.mean) },
    { id: "road", place: "Cherngtalay", ...stop("Cherngtalay School"), figure: `+${lostOn(JAM, JAM_HOUR)}`, unit: "min", warn: true, words: `lost on 5 km of road at ${clockHour(JAM_HOUR)}, on the way to the airport` },
    { id: "stand", place: "Patong", ...stop("Patong PEA"), figure: String(PUNCTUAL.bangla.slow.mid), unit: "min", warn: true, words: "the bus stands at Bangla in the late afternoon, waiting for its printed time" },
    { id: "early", place: "Kata", ...stop("Kata Palm"), figure: `${Math.round(KATA.gone * 100)}%`, unit: "", warn: true, words: `of buses to the airport leave Kata Palm early. Be there ${KATA.come} minutes before` },
    { id: "wait", place: "Rawai", ...stop("Rawai Beach"), ...wait(ready?.rawai, (s) => `is the average wait around ${clockHour(s.worst.hour)}, the longest of the day. By ${clockHour(s.best.hour)} it is ${Math.round(s.best.min)}`, (s) => s.worst.min), warn: true },
  ];
}

export function Findings() {
  const record = useRecord();
  const pins = pinsOf(record);
  return (
    <SeaFrame place="trips" title="Research: what the buses’ own trackers show" className="fi" controls={<TripsNav current="findings" />}>
      {(room) => {
        const wide = room.tall ? room.w - 40 : Math.round((room.w - 56) * 0.58);
        return (
          <>
            <First room={room} pins={pins} />
            <div className="fi-list">
              <WaitFinding record={record} width={wide} />
              <SeenFinding record={record} width={wide} />
              <Finding id="road" ask="Where does the time go?" says={`One stretch of 5 km takes ${JAM.clear} minutes when it is clear, and ${JAM_AT.now!.mid} at ${clockHour(JAM_HOUR)}.`}
                more={{ href: "/study/road", text: "The ride from your stop, hour by hour" }} width={wide}
                drawing={<><p className="fi-note">Minutes to drive the 5 km, by the hour</p><JamLines leg={JAM} width={wide} height={260} /></>}>
                <p>It lies between Surin Beach and Cherngtalay, on the way to the airport. One bus in ten needs {JAM_AT.now!.late} minutes or more there. In {monthName(PUNCTUAL.then)} it was {JAM_AT.then!.mid} minutes at the same hour.</p>
                <p id="f-stand">The timetable adds to it: in the late afternoon the bus first stands about {PUNCTUAL.bangla.slow.mid} minutes in Patong for its printed time, and then drives into this traffic.</p>
              </Finding>
              <Finding id="early" ask="Can the bus leave without me?" says={`Yes. At Kata Palm ${Math.round(KATA.gone * 10)} buses in 10 to the airport leave before the printed time.`}
                more={{ href: "/study/road", text: "Every stop’s printed and real times" }} width={wide} drawing={<EarlyBars />}>
                <p>These are the stops where at least one bus in four left early in {NOW}. The minutes are how long before the printed time to be there, to catch nine buses in ten.</p>
              </Finding>
              <Finding id="walk" ask="Can I walk to a bus?" says={`${cap(oneIn(NEAR))} on the island is within ${WALK_MIN} minutes’ walk of a Smart Bus stop.`}
                more={{ href: "/study/walk", text: "The walk round each of the 70 stops" }} width={wide} drawing={<WalkMap width={wide} tall={room.tall} />}>
                <p><b className="is-bus">Yellow</b> buildings are near a stop, grey ones are not. {without(WALK_MIN).map((d) => d.name).join(", ").replace(/, ([^,]*)$/, " and $1")} have no stop within {WALK_MIN} minutes of any building.</p>
              </Finding>
            </div>
            <div className="sea__body fi-end">
              <Unknown />
              <Made trips={record.state === "ready" ? record.trips : null} />
              <Take />
              <footer className="sea__foot"><p>Everything here was recorded. Estimates of riders and money are in the <a href={appPath("/opsim")}>Simulator</a>.</p></footer>
            </div>
          </>
        );
      }}
    </SeaFrame>
  );
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

// ── the first screen: the findings where they happen ────────────────────────
function First({ room, pins }: { room: Room; pins: Pin[] }) {
  const { w, h, tall } = room;
  const drawn = tall ? Math.round(w * 0.37) : Math.round(Math.max(250, Math.min(h - 58 - 370, w * 0.36)));
  const { view } = useMemo(() => roadLayout(w, 0, drawn + (tall ? 58 : 20), tall ? 26 : 150), [w, drawn, tall]);
  const matrix = matrixOf(view);
  const at = pins.map((p) => toPage(view, toKm(p.lat, p.lng)));
  const GUTTER = 28, GAP = 28, col = (w - GUTTER * 2 - GAP * 4) / 5;
  const left = (i: number) => GUTTER + i * (col + GAP);
  return (
    <section aria-label="The findings, on the airport road">
      <div className="fi-head">
        <h2>The buses run. The time goes in the wait, and on 5 km of road.</h2>
        <p>What {(PUNCTUAL.fixes / 1e6).toFixed(1)} million positions, sent by the buses themselves, say about riding from the airport to Rawai.</p>
      </div>
      <svg className="sd" width={w} height={drawn} aria-hidden="true">
        <Terrain matrix={matrix} land={LAND} />
        <g transform={matrix}>
          <path d={ROADS.get(LINE)} className="sd-road is-casing" />
          <path d={ROADS.get(LINE)} className="sd-road" />
        </g>
        {!tall && at.map((p, i) => <path key={i} className="sd-lead" d={`M${p.x} ${p.y}V${drawn - 58}L${left(i) + 1} ${drawn - 16}V${drawn}`} />)}
        {at.map((p, i) => (tall
          ? <g key={i} className="fi-pin"><circle cx={p.x} cy={p.y} r="12" /><text x={p.x} y={p.y + 5.5} textAnchor="middle">{i + 1}</text></g>
          : <circle key={i} className={`fi-dot${pins[i]!.warn ? " is-warn" : ""}`} cx={p.x} cy={p.y} r="8" />))}
      </svg>
      <ol className="fi-pins" style={tall ? undefined : { gridTemplateColumns: `repeat(5, ${col}px)`, columnGap: GAP }}>
        {pins.map((p, i) => (
          <li key={p.place}>
            <a href={`#f-${p.id}`} className={p.warn ? "is-long" : undefined}>
              {tall && <i aria-hidden="true">{i + 1}</i>}
              <span className="fi-place">{p.place}</span>
              <strong>{p.figure}{p.unit && <small> {p.unit}</small>}</strong>
              <span>{p.words}</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ── one finding: the question, the answer, how we know, and its drawing ─────
function Finding({ id, ask, says, children, drawing, more }: { id: string; ask: string; says: string; children: ReactNode; drawing: ReactNode; more: { href: string; text: string }; width: number }) {
  return (
    <section id={`f-${id}`} className="fi-row" aria-labelledby={`f-${id}-h`}>
      <div className="fi-words">
        <p className="fi-ask">{ask}</p>
        <h2 id={`f-${id}-h`}>{says}</h2>
        {children}
        <a className="sea__link" href={appPath(more.href)}>{more.text}</a>
      </div>
      <div className="fi-drawing">{drawing}</div>
    </section>
  );
}

function WaitFinding({ record, width }: { record: Record_; width: number }) {
  const more = { href: "/study", text: "Every departure of the last four weeks" }, ask = "How long will I wait?";
  if (record.state !== "ready" || !record.airport || !record.rawai) {
    return <Finding id="wait" ask={ask} says={record.state === "loading" ? "Reading the last four weeks…" : "The record of the last four weeks did not answer."} more={more} width={width} drawing={null}><p>The other findings on this page were counted earlier and still stand.</p></Finding>;
  }
  const { airport: a, rawai: r } = record;
  return (
    <Finding id="wait" ask={ask} says={`About ${Math.round(a.mean)} minutes at the airport and ${Math.round(r.mean)} at Rawai, if you turn up without looking at the timetable.`} more={more} width={width}
      drawing={<WaitBars up={a} down={r} width={width} />}>
      <p>That is the average over {a.row.judged} recorded days for somebody who comes at any minute. The morning at Rawai is the hard part: around {clockHour(r.worst.hour)} the wait is {Math.round(r.worst.min)} minutes.</p>
      <p>On a usual day the longest gap between two buses is {Math.round(a.row.typicalLongest!)} minutes at the airport and {Math.round(r.row.typicalLongest!)} at Rawai.</p>
    </Finding>
  );
}

function WaitBars({ up, down, width }: { up: Side; down: Side; width: number }) {
  const HALF = 118, MID = 30, TITLE = 24, H = TITLE * 2 + HALF * 2 + MID + 36;
  const hours = [...up.hours, ...down.hours].map((h) => h.hour), h0 = Math.min(...hours), h1 = Math.max(...hours) + 1;
  const top = Math.max(up.worst.min, down.worst.min), col = width / (h1 - h0), bar = Math.min(40, col - 4);
  const axis = TITLE + 18 + HALF;
  const x = (h: number) => (h - h0) * col + (col - bar) / 2;
  const bars = (side: Side, dir: 1 | -1) => side.hours.map((h) => {
    const len = (h.min / top) * HALF, y0 = dir < 0 ? axis - len : axis + MID;
    return (
      <g key={h.hour} className={h.min >= LONG_MEAN ? "is-long" : undefined}>
        <title>{`${clockHour(h.hour)} at ${side.from}: ${Math.round(h.min)} minutes on average, over ${h.days} days`}</title>
        <rect x={x(h.hour)} width={bar} y={y0} height={len} />
        <text x={x(h.hour) + bar / 2} y={dir < 0 ? y0 - 5 : y0 + len + 16} textAnchor="middle">{Math.round(h.min)}</text>
      </g>
    );
  });
  return (
    <svg className="sd fi-bars" width={width} height={H} role="img" aria-label={`Average wait by the hour you turn up. At the airport from ${Math.round(up.best.min)} to ${Math.round(up.worst.min)} minutes, at Rawai from ${Math.round(down.best.min)} to ${Math.round(down.worst.min)}.`}>
      <text className="fi-cap" x="0" y="16">At the airport, minutes to the next bus</text>
      <g className="is-fwd">{bars(up, -1)}</g>
      {Array.from({ length: h1 - h0 }, (_, i) => h0 + i).filter((h) => col >= 26 || h % 2 === 0).map((h) => <text key={h} className="fi-hour" x={x(h) + bar / 2} y={axis + MID / 2 + 5} textAnchor="middle">{String(h % 24).padStart(2, "0")}</text>)}
      <g className="is-rev">{bars(down, 1)}</g>
      <text className="fi-cap" x="0" y={H - 4}>At Rawai. Salmon is {LONG_MEAN} minutes or more</text>
    </svg>
  );
}

function SeenFinding({ record, width }: { record: Record_; width: number }) {
  const more = { href: "/research/day", text: "One day, every bus" }, ask = "Do the buses come?";
  if (record.state !== "ready" || record.judged === 0) return null;
  const of = record.seen.length * record.judged, hit = record.seen.reduce((s, d) => s + d.seen, 0);
  const least = record.seen.reduce((a, d) => (d.seen < a.seen ? d : a));
  return (
    <Finding id="seen" ask={ask} says={`${Math.round((hit / of) * 100)}% of the printed departures from the airport were seen leaving.`} more={more} width={width}
      drawing={<><p className="fi-note">A row for each day, a column for each printed time. <b className="is-bus">Yellow</b>: a bus was seen leaving. <b className="is-warn">Outline</b>: none was seen.</p><SeenGrid record={record} width={width} /></>}>
      <p>{n0(hit)} of {n0(of)} in {record.judged} days, each within {SEEN_WITHIN} minutes of its printed time. The one most often missing is {hhmm(least.at)}: seen on {least.seen} of {record.judged} days.</p>
      <p>An empty place is not proof that no bus came. A bus whose tracker was silent as it left looks the same.</p>
    </Finding>
  );
}

function SeenGrid({ record, width }: { record: Extract<Record_, { state: "ready" }>; width: number }) {
  const L = 62, TOP = 24, rows = record.dates, cw = (width - L) / record.seen.length, ch = 11;
  const H = TOP + rows.length * ch + 4;
  return (
    <svg className="sd fi-seen" width={width} height={H} role="img" aria-label={`A row for each of ${WINDOW_DAYS} days and a column for each printed departure from the airport. Yellow was seen leaving, an outline was not.`}>
      {record.seen.map((d, i) => (
        <g key={d.at}>
          <title>{`${hhmm(d.at)}: seen on ${d.seen} of ${record.judged} days`}</title>
          {d.at % 180 === 0 && <text className="fi-hour" x={L + i * cw + cw / 2} y="14" textAnchor="middle">{hhmm(d.at)}</text>}
          {d.days.map((seen, k) => (seen === null ? null
            : <rect key={k} className={seen ? "is-seen" : "is-not"} x={L + i * cw + 1} y={TOP + k * ch + 1} width={Math.max(3, cw - (cw > 14 ? 4 : 2))} height={ch - 3} />))}
        </g>
      ))}
      {rows.map((iso, k) => k % 7 === 0 && <text key={iso} className="fi-hour" x="0" y={TOP + k * ch + 10}>{day(iso)}</text>)}
    </svg>
  );
}

function EarlyBars() {
  return (
    <ul className="fi-early" aria-label="Share of buses that left early, by stop">
      {EARLY.map((s) => (
        <li key={s.way + s.id}>
          <span><b>{s.name}</b> to {s.way === "rev" ? "the airport" : "Rawai"}</span>
          <span className="fi-early__bar"><i style={{ width: `${s.gone * 100}%` }} /></span>
          <span><b className="is-warn">{Math.round(s.gone * 100)}%</b> early, be there {s.come} min before</span>
        </li>
      ))}
    </ul>
  );
}

function WalkMap({ width, tall }: { width: number; tall: boolean }) {
  const height = Math.round(width * (tall ? 0.38 : 0.34));
  const { view } = useMemo(() => roadLayout(width, 0, height + 110, 14), [width, height]);
  return <WalkLand view={view} w={width} h={height} minutes={WALK_MIN} picked="" onPick={() => { window.location.href = appPath("/study/walk"); }} />;
}

// ── the limits, the method, the data ────────────────────────────────────────
const Unknown = () => (
  <section>
    <h2>What nobody knows yet</h2>
    <ul className="fi-points">
      <li><b>How many people ride.</b> Every passenger counter on the buses has read zero since the first day. Nothing on these pages says how full a bus was.</li>
      <li><b>Why the road got slower</b> between {monthName(PUNCTUAL.then)} and {NOW}. High season is a guess, not a finding.</li>
      <li><b>Whether a bus we did not see ran.</b> So every count of buses is a lowest count, and every wait may have been shorter.</li>
      <li><b>What happens off these roads.</b> The orange 8411, the 8580 and the songthaews send no position to this record.</li>
    </ul>
  </section>
);

const Made = ({ trips }: { trips: number | null }) => (
  <section>
    <h2>How a dot becomes a finding</h2>
    <ol className="fi-steps">
      <li><b>A bus says where it is,</b> about once a minute. We keep each position once, and never move or fill one in.</li>
      <li><b>Each position is laid on the road.</b> Two positions close to one line, and far from the others, tell us which line the bus is on.</li>
      <li><b>Positions become trips.</b> A bus that leaves one end and arrives at the other has made one. {trips !== null && `${n0(trips)} trips on three lines were followed from end to end in the last 45 days.`}</li>
      <li><b>The middle trip is quoted.</b> Half were quicker and half slower, so one bad day does not decide the answer. Only the wait is an average, because a long gap catches more people.</li>
    </ol>
  </section>
);

function Take() {
  const last = addDays(serviceDate(Date.now()), -1);
  return (
    <section className="is-wide">
      <h2>Check it yourself</h2>
      <ul className="fi-take">
        <li><a href={appPath("/research/day")}>Watch one day</a><span>Every bus on every line, any day since 2 October 2026.</span></li>
        <li><a href={`${researchPath("/api/research/fixes")}?date=${last}&format=csv`}>Download yesterday’s positions</a><span>One row for each position, as a table for Excel.</span></li>
        <li><a href={appPath("/study")}>Download four weeks as a table</a><span>One row for each day. The button stands beside “Day by day”.</span></li>
        <li><a href={appPath("/toolkit#paper")}>Read the paper</a><span>“Data before rail?”, a preprint that no one has yet reviewed. A correction stands above it.</span></li>
      </ul>
    </section>
  );
}
