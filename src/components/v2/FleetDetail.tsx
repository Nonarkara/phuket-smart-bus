/**
 * Buses, close up (/fleet/raw). One bus: its day on the island, its speed and
 * the last thing it sent, field by field. Table: every bus both trackers know,
 * to search, sort and take away.
 *
 * Only what the trackers send. A field nobody sent says so, and a counter that
 * reads zero is no counter.
 */
import { useEffect, useMemo, useState } from "react";
import type { LiveBus } from "@shared/pksbFeed";
import { RESEARCH_FIRST_DAY as FIRST_DAY } from "@shared/researchStore";
import { busDay, ridersText, serviceDate, type BusDay, type FixRow } from "../../engine/busDay";
import { addDays } from "../../engine/archive";
import { getLiveBusesRaw, getLiveFeedState, startLiveFeed, subscribeLiveFeed } from "../../engine/liveOps";
import { appPath, researchPath } from "../../lib/paths";
import { ago, bkkClock, isOut, LINES, loadToday, readRow, service, STATE_WORD, type Row, type State, type Today } from "./fleetRows";
import { placeOf } from "./FleetConsole";
import { BusRoad, BusSpeed } from "./OneBusDrawing";
import { SeaFrame, type Room } from "./SeaFrame";
import "./fleetDetail.css";

type Tab = "one" | "table";

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok" });
const dayText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const n0 = (n: number) => Math.round(n).toLocaleString("en-GB");

function fromAddress() {
  const q = new URLSearchParams(window.location.search);
  const today = serviceDate(Date.now());
  const date = q.get("date") ?? "";
  return {
    plate: q.get("bus"),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= FIRST_DAY && date <= today ? date : today,
    tab: (q.get("view") === "table" ? "table" : "one") as Tab,
  };
}

export function FleetDetail() {
  const [start] = useState(fromAddress);
  const [tab, setTab] = useState<Tab>(start.tab);
  const [plate, setPlate] = useState<string | null>(start.plate);
  const [date, setDate] = useState(start.date);
  const [now, setNow] = useState(() => Date.now());
  const [buses, setBuses] = useState<readonly LiveBus[]>(() => getLiveBusesRaw());
  const [feed, setFeed] = useState(() => getLiveFeedState());
  const [today, setToday] = useState<Today | null>(null);

  useEffect(() => {
    const stop = startLiveFeed();
    const unsub = subscribeLiveFeed(() => { setBuses(getLiveBusesRaw()); setFeed(getLiveFeedState()); });
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    const pull = () => void loadToday().then((t) => t && setToday(t));
    pull();
    const slow = setInterval(pull, 120_000);
    return () => { stop(); unsub(); clearInterval(tick); clearInterval(slow); };
  }, []);

  const rows = useMemo(() => buses.map((b) => readRow(b, now)).sort((a, b) => a.bus.plate.localeCompare(b.bus.plate)), [buses, now]);

  // With no bus in the address, open one that is driving on the airport line, or any that is out.
  useEffect(() => {
    if (plate || rows.length === 0) return;
    const best = rows.find((r) => r.state === "driving" && r.line === LINES[0]) ?? rows.find((r) => r.state === "driving") ?? rows.find(isOut) ?? rows[0]!;
    setPlate(best.bus.plate);
  }, [rows, plate]);

  useEffect(() => {
    const q = new URLSearchParams();
    if (plate) q.set("bus", plate);
    if (date !== serviceDate(Date.now())) q.set("date", date);
    if (tab === "table") q.set("view", "table");
    window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
  }, [plate, date, tab]);

  const open = (p: string) => { setPlate(p); setTab("one"); document.querySelector(".sea")?.scrollTo?.({ top: 0 }); };
  const controls = (
    <nav className="sea__seg" aria-label="How to look">
      <a href={appPath("/fleet")}>Map</a>
      <button type="button" aria-pressed={tab === "one"} onClick={() => setTab("one")}>One bus</button>
      <button type="button" aria-pressed={tab === "table"} onClick={() => setTab("table")}>Table</button>
    </nav>
  );
  const silent = rows.length === 0 && (feed.status === "offline" || (feed.lastOkMs !== null && now - feed.lastOkMs > 120_000));

  return (
    <SeaFrame place="buses" title={tab === "one" ? `One bus${plate ? `: ${plate}` : ""}` : "Every bus, as a table"} className="ob" controls={controls}>
      {(room) => (
        <>
          {silent && <p className="sea__state is-warn" role="status">The bus trackers are not answering. The recorded days still open.</p>}
          {tab === "table"
            ? <Table rows={rows} today={today} now={now} onOpen={open} />
            : plate
              ? <OneBus key={plate} plate={plate} date={date} onDate={setDate} rows={rows} now={now} room={room} onOpen={open} onAll={() => setTab("table")} />
              : !silent && <p className="sea__state" role="status">Waiting for the trackers…</p>}
          <footer className="sea__foot ob-foot">
            <p>Positions come from the two public trackers behind smartbus.phuket.cloud: one for the buses of the lines, one for the town buses. The town tracker never names a line.</p>
            <a href={appPath("/fleet")}>Every bus on the island</a>
          </footer>
        </>
      )}
    </SeaFrame>
  );
}

// ── one bus ────────────────────────────────────────────────────────────────
type Record = { date: string; day: BusDay | null; failed: boolean };

function OneBus({ plate, date, onDate, rows, now, room, onOpen, onAll }: {
  plate: string; date: string; onDate: (d: string) => void; rows: Row[]; now: number; room: Room; onOpen: (p: string) => void; onAll: () => void;
}) {
  const [record, setRecord] = useState<Record | null>(null);
  const [attempt, setAttempt] = useState(0);
  const isToday = date === serviceDate(now);
  const query = `${researchPath("/api/research/fixes")}?date=${date}&plate=${encodeURIComponent(plate)}`;

  useEffect(() => {
    let alive = true;
    const pull = () => fetch(query, { signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((b: { rows?: FixRow[] }) => alive && setRecord({ date, day: busDay(b.rows ?? []), failed: false }))
      .catch(() => alive && setRecord((r) => ({ date, day: r?.date === date ? r.day : null, failed: true })));
    void pull();
    const again = isToday ? setInterval(() => void pull(), 60_000) : undefined;
    return () => { alive = false; clearInterval(again); };
  }, [query, date, isToday, attempt]);

  const current = record?.date === date ? record : null;
  const day = current?.day ?? null;
  const live = rows.find((r) => r.bus.plate === plate) ?? null;
  const last = day?.fixes.at(-1) ?? null;
  // Today the bus is where the live tracker last heard it; on a past day, where that day ended.
  const mark = isToday && live
    ? { lat: live.bus.lat, lng: live.bus.lng, heading: live.bus.heading, moving: live.state === "driving" }
    : last && { lat: last.lat, lng: last.lng, heading: last.heading ?? 0, moving: false };
  const others = [...rows].filter((r) => r.bus.plate !== plate).sort((a, b) => Number(isOut(b)) - Number(isOut(a)) || Number(b.line === live?.line) - Number(a.line === live?.line)).slice(0, 5);

  const side = 372;
  const mapW = room.tall ? room.w : room.w - side;
  const mapH = room.tall ? Math.round(Math.min(460, room.w * 1.12)) : Math.max(380, room.h - 58 - 236);
  const label = `The road ${plate} drove on ${dayText(date)}`;

  const facts: [string, string][] = last ? [
    ["Sent at", clock(last.fix_ms)],
    ["Received at", last.received_ms ? clock(last.received_ms) : "not kept"],
    ["Position", `${last.lat.toFixed(5)}, ${last.lng.toFixed(5)}`],
    ["Speed", last.speed_kph === null ? "not sent" : `${Math.round(last.speed_kph)} km/h`],
    ["Heading", last.heading === null ? "not sent" : `${Math.round(last.heading)}°, ${compass(last.heading)}`],
    ["Line", LINES.find((l) => l.routeId === last.route_id)?.name ?? "not sent"],
    ["Going to", last.destination || "not sent"],
    ["Riders", ridersText(day!.fixes)],
    ["Odometer", last.odometer_m ? `${n0(last.odometer_m / 1000)} km` : "not sent"],
    ["Tracker", last.feed === "token" ? "line buses" : "town buses"],
  ] : [];

  return (
    <div className="ob-one" style={room.tall ? undefined : { gridTemplateColumns: `${side}px minmax(0, 1fr)` }}>
      <div className="ob-words">
        <h2 className="ob-plate">{plate}</h2>
        {isToday && live && <p><b>{STATE_WORD[live.state]}{live.state === "driving" ? ` at ${Math.round(live.bus.speedKph)} km/h` : ""}</b>, {placeOf(live).replace(/^At/, "at")}, heard {ago(live.fixMs, now)}</p>}
        <div className="ob-day">
          <input type="date" aria-label="Day" value={date} min={FIRST_DAY} max={serviceDate(now)} onChange={(e) => e.target.value >= FIRST_DAY && e.target.value <= serviceDate(now) && onDate(e.target.value)} />
          <button type="button" aria-label="The day before" disabled={date <= FIRST_DAY} onClick={() => onDate(addDays(date, -1))}>‹</button>
          <button type="button" aria-label="The day after" disabled={isToday} onClick={() => onDate(addDays(date, 1))}>›</button>
        </div>
        {!current && <p className="is-quiet" role="status">Reading what it sent…</p>}
        {current?.failed && <p className="is-warn" role="status">The record did not answer{day ? ", so this may be behind" : ""}. <button type="button" className="sea__link" onClick={() => setAttempt((a) => a + 1)}>Try again</button></p>}
        {day && day.fixes.length === 0 && <p><b>No position from this bus</b> on {dayText(date)}. It may have rested, or its tracker was silent.</p>}
        {day && last && (
          <>
            <p><b>{n0(day.fixes.length)} {day.fixes.length === 1 ? "position" : "positions"}</b> sent, from {bkkClock(day.fixes[0]!.fix_ms)} to {bkkClock(last.fix_ms)}</p>
            <p><b>{n0(day.km)} km</b> between them</p>
            {day.longestSilence && <p className="is-quiet">Silent for {n0((day.longestSilence.to - day.longestSilence.from) / 60_000)} min at most, from {bkkClock(day.longestSilence.from)}</p>}
          </>
        )}
      </div>
      <div className="ob-draw">
        <BusRoad day={day ?? EMPTY} w={mapW} h={mapH} turned={!room.tall} now={mark || null} label={label} />
        <BusSpeed day={day ?? EMPTY} date={date} w={mapW} h={room.tall ? 190 : 186} left={room.tall ? 48 : 40} right={mapW - (room.tall ? 20 : 40)} />
        <p className="ob-key">Every line is made of positions the bus sent. A gap in it is a silent tracker.</p>
      </div>
      <div className="ob-words ob-more">
        {last && (
          <section>
            <h2 className="sea__h">The last thing it sent</h2>
            <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <p><a className="sea__link" href={`${query}&format=csv`}>Download this day as a table</a></p>
          </section>
        )}
        {others.length > 0 && (
          <section>
            <h2 className="sea__h">Another bus</h2>
            <p className="ob-others">
              {others.map((r) => <button key={r.bus.plate} type="button" className="sea__link" onClick={() => onOpen(r.bus.plate)}>{r.bus.plate}</button>)}
            </p>
            <p><button type="button" className="sea__link" onClick={onAll}>all {rows.length}</button></p>
          </section>
        )}
        {isToday && live && <details><summary>Exactly as the tracker sent it</summary><pre>{JSON.stringify(live.bus, null, 2)}</pre></details>}
      </div>
    </div>
  );
}
const EMPTY: BusDay = busDay([]);

// ── every bus ──────────────────────────────────────────────────────────────
type Show = "all" | "out" | "quiet" | "off";
type Order = "bus" | "signal" | "km" | "speed";
const SHOW: { id: Show; label: string; is: (r: Row) => boolean }[] = [
  { id: "all", label: "All", is: () => true },
  { id: "out", label: "Out", is: isOut },
  { id: "quiet", label: "Lost signal", is: (r) => r.state === "quiet" },
  { id: "off", label: "Not out today", is: (r) => r.state === "off" },
];
const SERVICES: [string, string][] = [["all", "Every line"], ...LINES.map((l): [string, string] => [l.routeId, l.loop ? "Dragon loop" : `${l.from} ↔ ${l.to}`]), ["none", "Names no line"]];
const doing = (s: State, kph: number) => (s === "driving" ? `Driving ${Math.round(kph)} km/h` : STATE_WORD[s]);

const csvCell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
function save(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Table({ rows, today, now, onOpen }: { rows: Row[]; today: Today | null; now: number; onOpen: (p: string) => void }) {
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [line, setLine] = useState("all");
  const [order, setOrder] = useState<Order>("bus");
  const kmOf = (r: Row) => today?.perBus[r.bus.plate]?.km ?? null;
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const by: { [K in Order]: (a: Row, b: Row) => number } = {
      bus: (a, b) => a.bus.plate.localeCompare(b.bus.plate),
      signal: (a, b) => b.fixMs - a.fixMs,
      km: (a, b) => (kmOf(b) ?? -1) - (kmOf(a) ?? -1),
      speed: (a, b) => b.bus.speedKph - a.bus.speedKph,
    };
    return rows
      .filter((r) => (!needle || r.bus.plate.toLowerCase().includes(needle)) && SHOW.find((s) => s.id === show)!.is(r) && (line === "all" || (r.line?.routeId ?? "none") === line))
      .sort(by[order]);
  }, [rows, search, show, line, order, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const taken = () => visible.map((r) => ({
    plate: r.bus.plate, state: STATE_WORD[r.state], service: service(r), where: placeOf(r),
    last_fix_bkk: new Date(r.fixMs + 7 * 3_600_000).toISOString().slice(0, 19).replace("T", " "), last_fix_utc: r.bus.updatedAt,
    lat: r.bus.lat, lng: r.bus.lng, speed_kph: r.bus.speedKph, heading_deg: r.bus.heading,
    tracker: r.bus.feed ?? "", device_online: r.bus.online ?? "", line_named: r.bus.routeId ?? "", destination: r.bus.destination || "",
    odometer_km: r.bus.odometerM ? Math.round(r.bus.odometerM / 100) / 10 : "",
    counter_on_board: r.bus.paxOnBoard ?? "", counter_up: r.bus.paxUp ?? "", counter_down: r.bus.paxDown ?? "",
    trips_today: today?.perBus[r.bus.plate]?.trips ?? "", km_today: kmOf(r) ?? "",
  }));
  const stamp = new Date(now + 7 * 3_600_000).toISOString().slice(0, 16).replace("T", "_").replace(":", "");
  const csv = () => {
    const data = taken();
    const cols = Object.keys(data[0]!) as (keyof (typeof data)[number])[];
    save(`PBUS_${stamp}_DATA_fleet-snapshot.csv`, [cols.join(","), ...data.map((d) => cols.map((c) => csvCell(d[c])).join(","))].join("\n"), "text/csv");
  };
  const json = () => save(`PBUS_${stamp}_DATA_fleet-snapshot.json`, JSON.stringify({ exportedAt: new Date().toISOString(), buses: taken(), raw: visible.map((r) => r.bus) }, null, 2), "application/json");

  return (
    <div className="ob-table">
      <div className="ob-find">
        <label>Find a bus <input type="search" placeholder="1207" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <div className="sea__seg" role="group" aria-label="Show">
          {SHOW.map((s) => <button key={s.id} type="button" aria-pressed={show === s.id} onClick={() => setShow(s.id)}>{s.label} {rows.filter(s.is).length}</button>)}
        </div>
        <label>Line <select value={line} onChange={(e) => setLine(e.target.value)}>{SERVICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>First <select value={order} onChange={(e) => setOrder(e.target.value as Order)}>
          <option value="bus">Bus number</option><option value="speed">The fastest now</option><option value="signal">The latest heard</option><option value="km">Most km today</option>
        </select></label>
      </div>
      {visible.length === 0
        ? <p className="sea__state">{rows.length === 0 ? "Waiting for the trackers…" : "No bus matches."}</p>
        : (
          <div className="sea__scroll" tabIndex={0} role="region" aria-label="Every bus">
            <table className="sea__table">
              <thead><tr>{["Bus", "Doing", "Line", "Where", "Last heard", "Full trips today", "Km today", "Tracker", "Device"].map((x) => <th key={x} scope="col" className={/today/.test(x) ? "is-num" : ""}>{x}</th>)}</tr></thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.bus.plate} className={isOut(r) ? "" : "is-quiet"}>
                    <th scope="row"><button type="button" className="sea__link" onClick={() => onOpen(r.bus.plate)}>{r.bus.plate}</button></th>
                    <td>{doing(r.state, r.bus.speedKph)}</td>
                    <td>{r.line ? service(r) : "not sent"}</td>
                    <td>{placeOf(r)}</td>
                    <td>{isOut(r) || r.state === "quiet" ? `${bkkClock(r.fixMs)}, ${ago(r.fixMs, now)}` : ago(r.fixMs, now)}</td>
                    <td className="is-num">{r.line ? today?.perBus[r.bus.plate]?.trips ?? (today ? 0 : "…") : "not counted"}</td>
                    <td className="is-num">{kmOf(r) === null ? (today ? "no data" : "…") : n0(kmOf(r)!)}</td>
                    <td>{r.bus.feed === "token" ? "line buses" : "town buses"}</td>
                    <td>{r.bus.online === true ? "online" : r.bus.online === false ? "offline" : "not sent"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {visible.length > 0 && <p className="ob-take">Take {visible.length === rows.length ? "all of them" : `these ${visible.length}`}, with every field: <span className="ob-take__files"><button type="button" className="sea__link" onClick={csv}>table (CSV)</button> <button type="button" className="sea__link" onClick={json}>raw (JSON)</button></span></p>}
    </div>
  );
}
