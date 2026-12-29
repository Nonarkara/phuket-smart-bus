/**
 * /fleet — Buses: every real bus, where it is now.
 *
 * The whole island lies across the page with north on the left, every line and
 * every bus the two public trackers have heard. Under it, the count, what needs
 * a look, and the buses of each line in the order they stand along the road.
 * Pick a bus in either place and it turns yellow in both.
 *
 * Only what the trackers send. No riders, no money: the counters read zero.
 * Every tracker field is at /fleet/raw.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { LiveBus } from "@shared/pksbFeed";
import { publishedRunningByDir } from "../../engine/publishedRunning";
import { getLiveServiceState, startLiveService, subscribeLiveService, type AirportService } from "../../engine/liveService";
import { hhmm as clockOf, unrecordedText } from "../../engine/serviceReadout";
import { getLiveBusesRaw, getLiveFeedState, startLiveFeed, subscribeLiveFeed } from "../../engine/liveOps";
import { appPath } from "../../lib/paths";
import {
  ago, ALL_STOPS, BUNCH_M, bkkClock, duration, isOut, km, LINES, loadToday, MOVING_KPH, readRow, STATE_WORD, TERMINAL_ZONE_M,
  type Line, type Row, type State, type Today,
} from "./fleetRows";
import { BusShape } from "../passenger/IslandMap";
import { Sheet } from "../passenger/Sheet";
import { FleetDrawing } from "./FleetDrawing";
import { SeaFrame } from "./SeaFrame";
import "./fleetConsole.css";

const FleetStreetMap = lazy(() => import("./FleetStreetMap").then((m) => ({ default: m.FleetStreetMap })));

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The nearest stop in words: "Kamala", or "1.4 km from Kamala". */
export function placeOf(r: Row): string {
  if (r.atDepot) return "At the depot";
  let name = "";
  let best = Infinity;
  for (const s of r.line?.stops ?? ALL_STOPS) {
    const d = km([r.bus.lat, r.bus.lng], [s.lat, s.lng]);
    if (d < best) { best = d; name = s.name.trim(); }
  }
  return best <= 0.4 ? name : best < 12 ? `${best.toFixed(1)} km from ${name}` : "Off the island's lines";
}

type Look = { key: string; plate: string | null; text: string };

/** What a person should look at: a bus that went silent on the road, two buses running as one. */
export function needsALook(rows: Row[]): Look[] {
  const items: Look[] = [];
  for (const r of rows) {
    if (r.state === "quiet" && r.bus.speedKph > MOVING_KPH) {
      items.push({ key: `lost ${r.bus.plate}`, plate: r.bus.plate, text: `${r.bus.plate} went silent while driving, at ${bkkClock(r.fixMs)}${r.near ? ` near ${r.near}` : ""}.` });
    }
  }
  for (const line of LINES) {
    if (line.loop) continue;
    const atEnd = (m: number) => m < TERMINAL_ZONE_M || m > line.lengthM - TERMINAL_ZONE_M;
    for (const d of ["to", "from"] as const) {
      const seq = rows.filter((r) => r.line === line && r.dir === d && r.alongM !== null && (r.state === "driving" || r.state === "standing"))
        .sort((a, b) => a.alongM! - b.alongM!);
      for (let i = 1; i < seq.length; i++) {
        const [a, b] = [seq[i - 1]!, seq[i]!];
        if (b.alongM! - a.alongM! < BUNCH_M && !atEnd(a.alongM!) && !atEnd(b.alongM!)) {
          items.push({ key: `pair ${a.bus.plate} ${b.bus.plate}`, plate: a.bus.plate, text: `${a.bus.plate} and ${b.bus.plate} are running together to ${d === "to" ? line.to : line.from}${a.near ? `, near ${a.near}` : ""}. The next wait is longer.` });
        }
      }
    }
  }
  return items;
}

/** From the day's record. "No departure recorded", never "did not run": a silent tracker looks the same. */
function recordLooks(service: AirportService | null): Look[] {
  if (!service) return [];
  const items: Look[] = service.shortRuns.map((r) => ({ key: `short ${r.plate} ${r.departMin}`, plate: r.plate, text: `${r.plate} left the airport at ${clockOf(r.departMin)} and stopped after ${r.maxKm} km, short of Rawai.` }));
  for (const [from, dir] of [["the airport", service.southbound], ["Rawai", service.northbound]] as const) {
    const text = unrecordedText(dir);
    if (text) items.push({ key: `unseen ${from}`, plate: null, text: `From ${from}, ${text}. A silent tracker looks the same.` });
  }
  return items;
}

const ORDER: Record<State, number> = { driving: 0, standing: 0, late: 0, quiet: 1, off: 2 };

export function FleetConsole() {
  const [now, setNow] = useState(() => Date.now());
  const [buses, setBuses] = useState<readonly LiveBus[]>(() => getLiveBusesRaw());
  const [feed, setFeed] = useState(() => getLiveFeedState());
  const [today, setToday] = useState<Today | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [record, setRecord] = useState(() => getLiveServiceState());
  const [street, setStreet] = useState(false);

  useEffect(() => {
    const stopService = startLiveService();
    const unsubService = subscribeLiveService(() => setRecord(getLiveServiceState()));
    const stop = startLiveFeed();
    const unsub = subscribeLiveFeed(() => { setBuses(getLiveBusesRaw()); setFeed(getLiveFeedState()); });
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    const pull = () => void loadToday().then((t) => t && setToday(t));
    pull();
    const slow = setInterval(pull, 120_000);
    return () => { stopService(); unsubService(); stop(); unsub(); clearInterval(tick); clearInterval(slow); };
  }, []);

  const rows = useMemo(() => buses.map((b) => readRow(b, now)).sort((a, b) =>
    ORDER[a.state] - ORDER[b.state] || (a.alongM ?? 1e9) - (b.alongM ?? 1e9) || a.bus.plate.localeCompare(b.bus.plate)), [buses, now]);
  const out = rows.filter(isOut);
  const count = (s: State) => rows.filter((r) => r.state === s).length;
  const age = feed.lastOkMs ? Math.round((now - feed.lastOkMs) / 1000) : null;
  const silent = rows.length === 0 || feed.status === "offline" || age === null || age > 120;
  const looks = [...needsALook(rows), ...recordLooks(record.status === "live" ? record.service : null)];
  const mine = rows.find((r) => r.bus.plate === picked) ?? null;
  const pick = (plate: string) => setPicked((p) => (p === plate ? null : plate));

  const groups: { key: string; name: string; line: Line | null; rows: Row[] }[] = [
    ...LINES.map((line) => ({ key: line.routeId, name: line.loop ? "Dragon Line, Old Town loop" : `${line.from} to ${line.to}`, line, rows: rows.filter((r) => r.line === line) })),
    { key: "town", name: "Line not known", line: null, rows: rows.filter((r) => !r.line) },
  ];

  return (
    <SeaFrame place="buses" title="Buses: where every bus is now" className="fb"
      controls={<><button type="button" className="fb-link" onClick={() => setStreet(true)}>Street map</button><span className="fb-clock">{bkkClock(now)}</span>
        <nav className="sea__seg" aria-label="How to look">
          <a href={appPath("/fleet")} aria-current="page">Map</a>
          <a href={appPath(`/fleet/raw${picked ? `?bus=${picked}` : ""}`)}>One bus</a>
          <a href={appPath("/fleet/raw?view=table")}>Table</a>
        </nav></>}>
      {(room) => (
        <>
          <FleetDrawing room={room} rows={rows} picked={picked} onPick={pick} />
          <div className="fb-read">
            <section className="fb-count" aria-label="How many buses">
              {silent
                ? <><p className="sea__figure is-word is-warn">No signal</p><p className="fb-say">The bus trackers are not answering{age !== null ? `. Last heard ${ago(now - age * 1000, now)}` : ""}. The buses may still be running.</p></>
                : <>
                    <p className="sea__figure">{out.length}</p>
                    <div className="fb-say">
                      <p><b>of {rows.length} buses are out</b></p>
                      <p className="fb-key"><span><Mark moving /> {count("driving")} moving</span><span><Mark /> {count("standing")} standing</span>{count("late") > 0 && <span className="is-late"><Mark /> {count("late")} late signal</span>}</p>
                      <p className="is-quiet">Riders on board: no counter reports</p>
                    </div>
                  </>}
            </section>
            {mine
              ? <Picked row={mine} now={now} today={today?.perBus[mine.bus.plate] ?? null} onClose={() => setPicked(null)} />
              : (
                <section className="fb-looks">
                  <h2 className="sea__h">{silent ? "Nothing can be checked" : looks.length ? "Needs a look" : "Nothing needs a look"}</h2>
                  {looks.length > 0 && !silent
                    ? <ul>{looks.map((l) => <li key={l.key}>{l.plate ? <button type="button" onClick={() => pick(l.plate!)}>{l.text}</button> : l.text}</li>)}</ul>
                    : <p className="is-quiet">{silent ? "The page fills again as soon as a tracker answers." : "No bus has gone silent on the road and no two are running together."}</p>}
                </section>
              )}
          </div>

          <div className="fb-lines">
            {groups.map((g) => <LineList key={g.key} name={g.name} line={g.line} rows={g.rows} today={g.line ? today?.line[g.line.routeId] : undefined} picked={picked} onPick={pick} now={now} />)}
          </div>

          <footer className="sea__foot">
            <p>Positions come from the two public trackers behind smartbus.phuket.cloud, about one a minute for each bus. Most buses whose line is not known work in and around Phuket Town.</p>
            <a href={appPath("/fleet/raw")}>Everything the trackers send</a>
          </footer>
          {street && <Sheet title="Street map" close="Close" bleed onClose={() => setStreet(false)}><Suspense fallback={null}><FleetStreetMap rows={rows} focus={picked} onFocus={setPicked} /></Suspense></Sheet>}
        </>
      )}
    </SeaFrame>
  );
}

function Mark({ moving = false }: { moving?: boolean }) {
  return <svg width="26" height="14" viewBox="-13 -7 26 14" aria-hidden="true"><BusShape moving={moving} /></svg>;
}

const toward = (r: Row) => (!r.line || r.line.loop || !r.dir ? null : r.dir === "to" ? r.line.to : r.line.from);

function LineList({ name, line, rows, today, picked, onPick, now }: {
  name: string; line: Line | null; rows: Row[]; today: Today["line"][string] | undefined; picked: string | null; onPick: (p: string) => void; now: number;
}) {
  const heard = rows.filter(isOut);
  const rest = rows.filter((r) => !isOut(r));
  const word = line?.loop ? "lap" : "trip";
  const published = line ? publishedRunningByDir(line.routeId) : null;
  return (
    <section className={`fb-line${line ? (line.routeId === "rawai-airport" ? " is-first" : "") : " is-nameless"}`}>
      <h2 className="sea__h">{name}</h2>
      <p className="is-quiet">
        {rows.length ? `${heard.length} of ${rows.length} out` : "No bus out now"}{today && today.trips > 0 ? `. ${plural(today.trips, word)} today, usually ${duration(today.medianMin!)}` : ""}
        {published && today?.medianMin ? `. The timetable says ${duration(published.fwd)} to Rawai, ${duration(published.rev)} to the airport` : ""}
      </p>
      <ul>
        {heard.map((r) => (
          <li key={r.bus.plate}>
            <button type="button" className={`fb-bus${picked === r.bus.plate ? " is-picked" : ""}${r.state === "late" ? " is-late" : ""}`} aria-pressed={picked === r.bus.plate} onClick={() => onPick(r.bus.plate)}>
              <Mark moving={r.state === "driving"} />
              <b>{r.bus.plate}</b>
              <span>{placeOf(r)}{toward(r) && r.state === "driving" ? <i> to {toward(r)}</i> : null}{r.state === "late" ? <i> heard {ago(r.fixMs, now)}</i> : null}</span>
            </button>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <details>
          <summary>{rest.length} not out</summary>
          <ul>{rest.map((r) => (
            <li key={r.bus.plate} className="fb-rest"><b>{r.bus.plate}</b><span>{placeOf(r)}, {ago(r.fixMs, now)}</span></li>
          ))}</ul>
        </details>
      )}
    </section>
  );
}

function Picked({ row: r, now, today, onClose }: { row: Row; now: number; today: Today["perBus"][string] | null; onClose: () => void }) {
  return (
    <section className="fb-picked" aria-live="polite">
      <h2 className="fb-plate">{r.bus.plate}</h2>
      <p>
        <b>{STATE_WORD[r.state]}{r.state === "driving" ? ` at ${Math.round(r.bus.speedKph)} km/h` : ""}</b>, {placeOf(r).replace(/^At/, "at")}{toward(r) ? `, on the way to ${toward(r)}` : ""}.
      </p>
      <p className="is-quiet">
        Last heard {ago(r.fixMs, now)}, at {bkkClock(r.fixMs)}.
        {today ? ` Today: ${[r.line ? plural(today.trips, r.line.loop ? "lap" : "trip") : null, today.km !== null ? `${Math.round(today.km)} km` : null].filter(Boolean).join(", ")}.` : ""}
      </p>
      <button type="button" className="fb-link" onClick={onClose}>Back to all buses</button>
    </section>
  );
}
