/**
 * BUSES (/fleet): the real buses, one by one, right now.
 *
 * The four things a person comes here to do, in order of size:
 *   - see each line as a strip, with every bus where it is on the road
 *   - find one bus by its plate (the light tile) and follow it on a map
 *   - see which buses have gone quiet, newest first
 *   - count the town buses, whose tracker gives no line
 * Below the first screen: the whole map, what stands out, the day's trips,
 * and every bus in one table. Every tracker field is at /fleet/raw.
 *
 * Sources: the live relay (about one fix a minute per bus) for positions; the
 * server's all-day record for trips and km. Nothing here is modelled.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { publishedRunningByDir } from "../../engine/publishedRunning";
import L from "leaflet";
import type { LiveBus } from "@shared/pksbFeed";
import { getLiveServiceState, startLiveService, subscribeLiveService } from "../../engine/liveService";
import { hhmm as clockOf, unrecordedText } from "../../engine/serviceReadout";
import { getLiveBusesRaw, getLiveFeedState, startLiveFeed, subscribeLiveFeed } from "../../engine/liveOps";
import { attachBasemap } from "../../lib/basemap";
import { drawBusMarks } from "../../lib/busMarks";
import { csv, download } from "../../lib/download";
import { appPath, researchPath } from "../../lib/paths";
import {
  ago, BUNCH_M, bkkClock, duration, LINES, loadToday, MOVING_KPH, readRow, service, TERMINAL_ZONE_M, TIMETABLE_MIN,
  CORRIDOR_BOUNDS, type Line, type Row, type Today,
} from "./fleetRows";
import { lineInsight, type SlimDay } from "@shared/insights";
import { arrowOf, BusButton, doing, LineStrip } from "./LineStrip";
import { MainNav } from "./MainNav";
import { Evidence } from "./NowScreen";
import "./now.css";
import "./fleetConsole.css";

const [AIRPORT, PATONG, DRAGON] = ["rawai-airport", "patong-old-bus-station", "dragon-line"].map((id) => LINES.find((l) => l.routeId === id)!) as [Line, Line, Line];
const LINE_TITLE: Record<string, string> = { [AIRPORT.routeId]: "Airport and Rawai line", [PATONG.routeId]: "Town and Patong line", [DRAGON.routeId]: "Dragon Line, Old Town loop" };

/** Its signal is under 3 minutes old, so what it is doing is known. */
const heard = (r: Row) => r.state === "driving" || r.state === "standing";
const buses = (n: number) => `${n} ${n === 1 ? "bus" : "buses"}`;
const digits = (s: string) => s.replace(/\D/g, "");
const silence = (r: Row, now: number) => Number.isFinite(r.fixMs) ? `silent for ${ago(r.fixMs, now).replace(" ago", "")}` : "gives no time for its position";
/** Whether the tracker behind this bus is itself not answering: then the bus is unknown, not silent. */
type Down = (r: Row) => boolean;
const quietWord = (r: Row, now: number, down: Down) => (down(r) ? `last heard ${ago(r.fixMs, now)}` : silence(r, now));
const nowWord = (r: Row) => (r.state === "driving" ? "Moving" : r.state === "standing" ? "Standing" : "No signal");
const list3 = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const where = (r: Row) => (r.atDepot ? "At the depot" : r.near ? `Near ${r.near}` : "Away from the named stops");

function useWide(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const sync = () => setOn(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, [query]);
  return on;
}

// ── map ────────────────────────────────────────────────────────────────────
function FleetMap({ list, now, selected, follow, onSelect }: { list: readonly LiveBus[]; now: number; selected: string | null; follow: boolean; onSelect: (plate: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const moved = useRef(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Inside a scrolling page the wheel and the thumb belong to the page; opened, to the map.
    const m = L.map(el.current!, { center: [7.93, 98.33], zoom: 11, zoomSnap: 0.25, minZoom: 9, maxZoom: 18, scrollWheelZoom: false, dragging: !L.Browser.mobile });
    const detach = attachBasemap(m, { host: base.current!, streetClassName: "v2-basemap-tile" });
    for (const line of LINES) L.polyline(line.poly.map((p) => [p[0]!, p[1]!] as [number, number]), { color: "#e7edf2", weight: 3, opacity: 0.7, interactive: false }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    moved.current = false;
    let ours = false;
    m.on("dragstart zoomstart", () => { if (!ours) moved.current = true; });
    const ro = new ResizeObserver(() => {
      m.invalidateSize({ animate: false });
      if (follow || moved.current) return;
      ours = true;
      m.fitBounds(CORRIDOR_BOUNDS, { padding: [12, 12], animate: false });
      ours = false;
    });
    ro.observe(el.current!);
    return () => { ro.disconnect(); detach(); m.remove(); map.current = null; };
  }, [follow]);

  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    const draw = () => drawBusMarks(m, g, list, { now, selected, onSelect: (plate) => { setOpen(false); onSelect(plate); } });
    draw();
    m.on("zoomend", draw);
    return () => { m.off("zoomend", draw); };
  }, [list, now, selected, onSelect]);

  const bus = follow ? list.find((b) => b.plate === selected) : undefined;
  const at = bus && `${bus.lat},${bus.lng}`;
  const followed = useRef<string | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!bus || !m) return;
    if (followed.current !== selected) { m.setView([bus.lat, bus.lng], 14, { animate: false }); moved.current = false; followed.current = selected; }
    // A reader who moved or zoomed the map keeps their view.
    else if (!moved.current) m.panTo([bus.lat, bus.lng], { animate: false });
  }, [selected, at]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!open || !m) return;
    m.dragging.enable();
    m.scrollWheelZoom.enable();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); button.current?.focus(); }
      if (e.key !== "Tab") return;
      // Opened, the map covers the page, so Tab stays on the map.
      const stops = [...root.current!.querySelectorAll<HTMLElement>("a[href], button, [tabindex='0']")];
      const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
      e.preventDefault();
      stops[(next + stops.length) % stops.length]?.focus();
    };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); m.scrollWheelZoom.disable(); if (L.Browser.mobile) m.dragging.disable(); };
  }, [open]);

  return (
    <div ref={root} className={`bz-map ${open ? "is-open" : ""}`}>
      <div ref={el} className="bz-map__canvas" role="application" aria-label={follow ? `Map following bus ${selected}` : "Map of every bus"} />
      <div ref={base} className="now-seg bz-map__base" role="group" aria-label="Base map" />
      <button ref={button} type="button" className="now-button bz-map__open" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close map" : "Open map"}</button>
    </div>
  );
}

// ── the first screen ───────────────────────────────────────────────────────
function LineTile({ line, rows, notice, upright, selected, onSelect }: { line: Line; rows: Row[]; notice: string | null; upright: boolean; selected: string | null; onSelect: (p: string) => void }) {
  const mine = rows.filter((r) => r.line === line && heard(r));
  const placed = line.loop ? [] : mine.filter((r) => r.alongM !== null && r.dir !== null);
  const rest = mine.filter((r) => !placed.includes(r));
  return (
    <section className={`now-tile bz-line bz-line--${line.routeId}`} aria-labelledby={`bz-${line.routeId}`}>
      <header><h2 id={`bz-${line.routeId}`}>{LINE_TITLE[line.routeId]}</h2>{(!notice || mine.length > 0) && <span>{buses(mine.length)}{line === AIRPORT && mine.length > 0 && ". Select one to follow it."}</span>}</header>
      {mine.length === 0 && <p>{notice ? `${notice}.` : "No bus on this line is sending a position right now."}</p>}
      {!line.loop && placed.length > 0 && <LineStrip line={line} rows={placed} upright={upright} selected={selected} onSelect={onSelect} />}
      {rest.length > 0 && (
        <div className="bz-rest">
          {rest.map((r) => <BusButton key={r.bus.plate} row={r} arrow={arrowOf(r, upright)} word={line.loop ? doing(r) : `${doing(r)}, ${r.dir === null ? "no direction given" : "away from the road of this line"}`} selected={selected === r.bus.plate} onSelect={onSelect} />)}
        </div>
      )}
    </section>
  );
}

function TownTile({ rows, notice }: { rows: Row[]; notice: string | null }) {
  const town = rows.filter((r) => r.bus.feed === "keyless" && !r.line);
  const unlined = rows.filter((r) => r.bus.feed !== "keyless" && !r.line && heard(r)).length;
  const counts = [
    ["moving", town.filter((r) => r.state === "driving").length],
    ["standing", town.filter((r) => r.state === "standing").length],
    ["silent", town.filter((r) => !heard(r)).length],
  ] as const;
  return (
    <section className="now-tile bz-town" aria-labelledby="bz-town">
      <header><h2 id="bz-town">Town buses</h2>{!notice && <span>{buses(town.length)}</span>}</header>
      {notice ? <p>{notice}.</p> : <><dl>
        {counts.map(([kind, n]) => (
          <div key={kind} className={`is-${kind}`}>
            <dd>{n}</dd>
            <dt><i aria-hidden="true" style={{ width: `${town.length ? (n / town.length) * 100 : 0}%` }} />{kind === "silent" ? "no signal" : kind}</dt>
          </div>
        ))}
      </dl>
      <p>Their tracker does not say which line they are on.{unlined > 0 && ` ${unlined} more ${unlined === 1 ? "bus sends" : "buses send"} a position without a line.`}</p></>}
    </section>
  );
}

function SilentTile({ rows, now, notice, gap, down, limit, onSelect, onDownload }: { rows: Row[]; now: number; notice: string | null; gap: string | null; down: Down; limit: number; onSelect: (p: string) => void; onDownload: () => void }) {
  const silent = rows.filter((r) => !heard(r) && !down(r)).sort((a, b) => (b.fixMs || 0) - (a.fixMs || 0));
  return (
    <section className={`now-tile bz-silent ${silent.length ? "is-open" : ""}`} aria-labelledby="bz-silent">
      <h2 id="bz-silent">{notice ?? (silent.length === 0 ? gap ?? "Every bus has a signal" : `${buses(silent.length)} ${silent.length === 1 ? "has" : "have"} no signal`)}</h2>
      {silent.length > 0 && gap && <p>{gap}, so its buses are not in this list.</p>}
      {silent.length > 0 && <p>Silent for more than 3 minutes. The newest losses come first, because those can still be on the road.</p>}
      <ul>
        {silent.slice(0, limit).map((r) => (
          <li key={r.bus.plate}>
            <button type="button" data-plate={r.bus.plate} onClick={() => onSelect(r.bus.plate)}>
              <strong>{r.bus.plate}</strong>
              <span>{silence(r, now)}{r.state !== "off" && r.bus.speedKph > MOVING_KPH && ", was moving"}</span>
            </button>
          </li>
        ))}
      </ul>
      {silent.length > limit && <p>The other {silent.length - limit} are in the list of every bus.</p>}
      <div className="bz-actions">
        <a className="now-button" href="#every-bus">See every bus</a>
        <button type="button" className="now-button" disabled={rows.length === 0} onClick={onDownload}>Download fleet list</button>
      </div>
    </section>
  );
}

function BusCard({ row: r, list, now, today, shown, down, onSelect, onClose }: { row: Row; list: readonly LiveBus[]; now: number; today: Today["perBus"][string] | undefined; shown: number; down: Down; onSelect: (p: string) => void; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, [r.bus.plate, shown]);
  const facts: [string, ReactNode][] = [
    ["Now", r.state === "driving" ? `Moving, ${Math.round(r.bus.speedKph)} km/h` : r.state === "standing" ? "Standing" : down(r) ? "Unknown, its tracker is not answering" : `No signal, ${silence(r, now)}`],
    ["Line", service(r)],
    [heard(r) ? "Where" : "Last seen", where(r)],
    ["Last signal", Number.isFinite(r.fixMs) ? `${bkkClock(r.fixMs)}, ${ago(r.fixMs, now)}` : "Its time cannot be read"],
    ["Today", todayText(today)],
    ["Riders", r.bus.paxOnBoard ? `${r.bus.paxOnBoard} on board, counted` : "Unknown, no counter has counted anyone"],
  ];
  return (
    <section className="now-tile bz-card" aria-labelledby="bz-card" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <header><h2 id="bz-card" ref={title} tabIndex={-1}>Bus {r.bus.plate}</h2><button type="button" className="now-button" onClick={onClose}>Close</button></header>
      <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <FleetMap list={list} now={now} selected={r.bus.plate} follow onSelect={onSelect} />
    </section>
  );
}

function Matches({ found, query, now, gap, down, onSelect, onClose }: { found: Row[]; query: string; gap: string | null; down: Down; now: number; onSelect: (p: string) => void; onClose: () => void }) {
  return (
    <section className="now-tile bz-silent bz-matches" aria-label="Buses that match">
      <div role="status"><h2>{found.length === 0 ? `No bus has ${query} in its plate` : `${buses(found.length)} ${found.length === 1 ? "matches" : "match"}`}</h2></div>
      <ul>{found.map((r) => <li key={r.bus.plate}><button type="button" onClick={() => onSelect(r.bus.plate)}><strong>{r.bus.plate}</strong><span>{heard(r) ? doing(r) : quietWord(r, now, down)}</span></button></li>)}</ul>
      {gap && <p>{gap}, so some buses can be missing here.</p>}
      <button type="button" className="now-button" onClick={onClose}>Clear the search</button>
    </section>
  );
}

const todayText = (t: Today["perBus"][string] | undefined) =>
  t ? [t.trips ? `${t.trips} ${t.trips === 1 ? "trip" : "trips"}` : null, t.km !== null ? `${Math.round(t.km)} km` : null].filter(Boolean).join(", ") || "No trip recorded" : "No record";

// ── the evidence ───────────────────────────────────────────────────────────
/** Each line's day so far, and what all the recorded days say about it. */
function LineRecord({ today }: { today: Today | null }) {
  const [days, setDays] = useState<SlimDay[] | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch(researchPath("/api/research/period")).then((r) => r.json()).then((j) => { if (alive && j?.ok) setDays(j.days); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const said = LINES.map((l) => ({ l, ins: days && lineInsight(days, l.routeId, { from: l.from, to: l.to, loop: l.loop, timetableMin: TIMETABLE_MIN[l.routeId] ?? null, timetableMinByDir: publishedRunningByDir(l.routeId) }) }));
  return (
    <>
      <dl className="bz-record">
        {said.map(({ l, ins }) => {
          const t = today?.line[l.routeId];
          const plan = TIMETABLE_MIN[l.routeId];
          return (
            <div key={l.routeId}>
              <dt>{LINE_TITLE[l.routeId]}</dt>
              <dd>
                {!t ? "No record for today yet" : t.trips === 0 ? `No finished ${l.loop ? "lap" : "trip"} recorded yet today` : `${t.trips} finished ${l.loop ? (t.trips === 1 ? "lap" : "laps") : t.trips === 1 ? "trip" : "trips"} recorded today`}
                {t?.medianMin != null && `, about ${duration(t.medianMin)} each`}{t?.medianMin != null && plan ? ` (timetable: ${duration(plan)})` : ""}.
              </dd>
              {ins && ins.days >= 3 && <dd>{ins.sentences[0]}</dd>}
            </div>
          );
        })}
      </dl>
      <a className="now-button" href={appPath("/research")}>See every trip</a>
    </>
  );
}

// ── page ───────────────────────────────────────────────────────────────────
export function FleetConsole() {
  const wide = useWide("(min-width: 1200px)");
  const upright = !useWide("(min-width: 720px)");
  const [now, setNow] = useState(() => Date.now());
  const [list, setList] = useState<readonly LiveBus[]>(() => getLiveBusesRaw());
  const [feed, setFeed] = useState(() => getLiveFeedState());
  const [today, setToday] = useState<Today | null>(null);
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get("bus"));
  const [query, setQuery] = useState("");
  const [record, setRecord] = useState(() => getLiveServiceState());
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stopService = startLiveService();
    const unsubService = subscribeLiveService(() => setRecord(getLiveServiceState()));
    return () => { stopService(); unsubService(); };
  }, []);

  useEffect(() => {
    const stop = startLiveFeed();
    const unsub = subscribeLiveFeed(() => { setList(getLiveBusesRaw()); setFeed(getLiveFeedState()); });
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    const pull = () => void loadToday().then((t) => t && setToday(t));
    pull();
    const slow = setInterval(pull, 120_000);
    return () => { stop(); unsub(); clearInterval(tick); clearInterval(slow); };
  }, []);

  const rows = useMemo(() => list.map((b) => readRow(b, now)).sort((a, b) => a.bus.plate.localeCompare(b.bus.plate)), [list, now]);
  const live = rows.filter(heard);
  const onMap = useMemo(() => rows.filter((r) => heard(r) || r.bus.plate === selected).map((r) => r.bus), [rows, selected]);
  const feedDead = feed.status === "offline" || (feed.lastOkMs !== null && now - feed.lastOkMs > 120_000);
  const notice = feedDead ? "The bus trackers are not answering" : rows.length > 0 ? null : feed.lastOkMs === null ? "Connecting to the bus trackers" : "The trackers answered with no buses";
  // Two trackers: one for the line buses, one for the town buses. One can fail alone.
  const lineGap = !notice && feed.sources?.token === false ? "The line buses' tracker is not answering" : null;
  const townGap = !notice && feed.sources?.keyless === false ? "The town buses' tracker is not answering" : null;
  const gap = lineGap ?? townGap;
  const down: Down = (r) => feedDead || (r.bus.feed === "keyless" ? townGap !== null : lineGap !== null);

  const attention = useMemo(() => {
    const items: { key: string; plate: string; text: string }[] = [];
    if (notice) return items; // our own outage is not something the buses did
    for (const r of rows) {
      if (r.state === "quiet" && !down(r) && r.bus.speedKph > MOVING_KPH) {
        items.push({ key: `lost-${r.bus.plate}`, plate: r.bus.plate, text: `${r.bus.plate} stopped reporting while driving, at ${bkkClock(r.fixMs)}${r.near ? ` near ${r.near}` : ""}.` });
      }
    }
    for (const line of LINES) {
      if (line.loop) continue;
      for (const d of ["to", "from"] as const) {
        const seq = rows.filter((r) => r.line === line && r.dir === d && r.alongM !== null && (r.state === "driving" || r.state === "standing"))
          .sort((a, b) => a.alongM! - b.alongM!);
        const groups: Row[][] = [];
        for (const r of seq) {
          if (r.alongM! < TERMINAL_ZONE_M || r.alongM! > line.lengthM - TERMINAL_ZONE_M) continue;
          const last = groups[groups.length - 1];
          if (last && r.alongM! - last[last.length - 1]!.alongM! < BUNCH_M) last.push(r); else groups.push([r]);
        }
        for (const g of groups) {
          if (g.length > 1) {
            const a = g[0]!;
            items.push({ key: `close-${g.map((r) => r.bus.plate).join()}`, plate: a.bus.plate, text: `${list3(g.map((r) => r.bus.plate))} are running close together toward ${d === "to" ? line.to : line.from}${a.near ? ` near ${a.near}` : ""}. The next rider waits longer.` });
          }
        }
      }
    }
    return items;
  }, [rows, notice, gap]); // eslint-disable-line react-hooks/exhaustive-deps

  // Record-based exceptions: what the day's recorded departures say, not where a bus is.
  // "No departure recorded", never "did not run": a quiet tracker looks the same.
  const recordItems = useMemo(() => {
    const svc = record.status === "live" ? record.service : null;
    if (!svc) return [] as { key: string; text: string }[];
    const items: { key: string; text: string }[] = [];
    for (const r of svc.shortRuns) {
      items.push({ key: `short-${r.plate}-${r.departMin}`, text: `${r.plate} left the airport at ${clockOf(r.departMin)} and stopped ${r.maxKm} km along the line, short of Rawai.` });
    }
    for (const [label, dir] of [["Airport → Rawai", svc.southbound], ["Rawai → Airport", svc.northbound]] as const) {
      const text = unrecordedText(dir);
      if (text) items.push({ key: `unrec-${label}`, text: `${label}: ${text}. A tracker that went quiet looks the same.` });
    }
    return items;
  }, [record]);

  // A bus that leaves the strip for the list under it gets a new button: hand it the focus.
  const held = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (held.current && document.activeElement === document.body) document.querySelector<HTMLElement>(`.bz-lines [data-plate="${CSS.escape(held.current)}"]`)?.focus();
  }, [rows]);
  const [shown, setShown] = useState(0);
  const pick = (plate: string) => { setSelected(plate); setQuery(""); setShown((n) => n + 1); };
  /** Back to the list, with the focus on the bus the reader came from. */
  const close = () => {
    const from = selected;
    setSelected(null);
    setQuery("");
    requestAnimationFrame(() => (document.querySelector<HTMLElement>(`.bz-grid [data-plate="${CSS.escape(from ?? "")}"]`) ?? search.current)?.focus());
  };
  const toggle = (plate: string) => (plate === selected ? close() : pick(plate));
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selected) url.searchParams.set("bus", selected); else url.searchParams.delete("bus");
    window.history.replaceState(window.history.state, "", url);
  }, [selected]);
  const focused = rows.find((r) => r.bus.plate === selected) ?? null;
  const wanted = digits(query);
  const found = query.trim() ? rows.filter((r) => wanted !== "" && digits(r.bus.plate).includes(wanted)) : [];
  const answer = query.trim() ? <Matches found={found} query={query.trim()} now={now} gap={gap} down={down} onSelect={pick} onClose={close} />
    : focused ? <BusCard row={focused} list={onMap} now={now} today={today?.perBus[focused.bus.plate]} shown={shown} down={down} onSelect={pick} onClose={close} /> : selected && !notice ? <Matches found={[]} query={selected} now={now} gap={gap} down={down} onSelect={pick} onClose={close} /> : null;

  function save() {
    const stamp = new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
    download(`phuket-smart-bus-fleet-${stamp}.csv`, csv([
      ["plate", "state", "line", "destination", "where", "lat", "lng", "speed_kph", "last_signal"],
      ...rows.map((r) => [r.bus.plate, !heard(r) && down(r) ? "Tracker not answering" : nowWord(r), r.line?.name ?? "", r.bus.destination, where(r), r.bus.lat, r.bus.lng, r.bus.speedKph, r.bus.updatedAt]),
    ]), "text/csv");
  }
  const silent = <SilentTile rows={rows} now={now} notice={notice} gap={gap} down={down} limit={wide ? Infinity : 5} onSelect={pick} onDownload={save} />;
  const line = (l: Line) => <LineTile line={l} rows={rows} notice={notice ? "No positions to show" : lineGap} upright={upright} selected={selected} onSelect={toggle} />;

  return (
    <div className="v2 v2--operations now fc">
      <div className={`now-tray is-live ${wide ? "" : "now-tray--stacked"}`}>
        <div className="now-first">
          <header className="now-head">
            <strong className="now-head__name">Phuket Smart Bus</strong>
            <MainNav current="buses" className="now-nav--head" />
            <span className="now-head__clock">{new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" })} <strong>{bkkClock(now)}</strong></span>
          </header>
          <main className="bz-grid">
            <section className="now-tile now-tile--answer bz-find" aria-labelledby="bz-find">
              <h1 id="bz-find">Find a bus</h1>
              <form role="search" onSubmit={(e) => { e.preventDefault(); if (found.length === 1) pick(found[0]!.bus.plate); else document.querySelector<HTMLElement>(".bz-matches li button")?.focus(); }}>
                <input ref={search} type="search" inputMode="numeric" autoComplete="off" aria-label="Bus plate" placeholder="Plate, like 10-1212" value={query} onChange={(e) => setQuery(e.target.value)} />
              </form>
              <p>{notice ? `${notice}.` : `${live.length} of ${rows.length} buses are sending a position.${gap ? ` ${gap}.` : ""}`}</p>
            </section>
            <div className="bz-side" key="side">{answer ?? (wide ? silent : null)}</div>
            <div className="bz-lines" onFocus={(e) => { held.current = (e.target as HTMLElement).dataset.plate ?? null; }} onBlur={(e) => { if (e.relatedTarget) held.current = null; }} onPointerDown={() => { held.current = null; }}>{line(AIRPORT)}{line(PATONG)}{line(DRAGON)}<TownTile rows={rows} notice={notice ? "No positions to show" : townGap} /></div>
            {!wide && silent}
          </main>
        </div>
        <div className="now-evidence">
          <Evidence id="map" title="Buses on the map" size="wide">
            <p>Every bus heard in the last 3 minutes.</p>
            <ul className="bz-key"><li className="bus-mark is-moving"><i />moving</li><li className="bus-mark is-standing"><i />standing</li><li className="bus-mark is-many"><i>3</i>several standing</li></ul>
            <FleetMap list={onMap} now={now} selected={selected} follow={false} onSelect={pick} />
          </Evidence>
          <Evidence id="worth-a-look" title="Worth a look">
            {attention.length + recordItems.length === 0
              ? <p>{notice ?? gap ? `${notice ?? gap}.` : record.status === "live" ? "Nothing stands out right now." : "Nothing stands out in the positions. Today's trip record is not available, so departures were not checked."}</p>
              : (
                <ul className="bz-look">
                  {attention.map((a) => <li key={a.key}><p>{a.text}</p><button type="button" className="now-button" onClick={() => pick(a.plate)}>See {a.plate}</button></li>)}
                  {recordItems.map((item) => <li key={item.key}><p>{item.text}</p></li>)}
                </ul>
              )}
          </Evidence>
          <Evidence id="lines-today" title="Trips recorded today"><LineRecord today={today} /></Evidence>
          <Evidence id="sources" title="Where these numbers come from">
            <p>Positions come from the two public trackers behind smartbus.phuket.cloud, about one a minute for each bus. Trips and kilometres come from our own record since 03:00. {rows.some((r) => r.bus.paxOnBoard) ? "Riders are shown only for a bus whose counter has counted someone." : "No passenger counter has counted anyone, so this page says nothing about riders, fares or how full a bus is."}</p>
            <nav className="now-also" aria-label="More screens">
              <a className="now-button" href={appPath("/fleet/raw")}>Every tracker field</a>
              <a className="now-button" href={appPath("/study")}>Weekly archive</a>
            </nav>
          </Evidence>
          <Evidence id="every-bus" title="Every bus" size="wide">
            <div className="bz-table" role="region" aria-label="Every bus, a table" tabIndex={0}>
              <table>
                <thead><tr><th>Bus</th><th>Now</th><th>Line</th><th>Where</th><th>Last signal</th><th>Today</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.bus.plate}>
                      <td><button type="button" onClick={() => pick(r.bus.plate)}>{r.bus.plate}</button></td>
                      <td>{!heard(r) && down(r) ? "Tracker not answering" : nowWord(r)}</td>
                      <td>{service(r)}</td>
                      <td>{where(r)}</td>
                      <td>{ago(r.fixMs, now)}</td>
                      <td>{todayText(today?.perBus[r.bus.plate])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Evidence>
        </div>
        <MainNav current="buses" className="now-nav--foot" />
      </div>
    </div>
  );
}
