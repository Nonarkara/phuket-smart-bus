/**
 * The boarding pass: one light tile that answers "when is my bus, from where,
 * to where, for how much". The next bus is the largest thing on the screen
 * because it is the thing the rider came for.
 */
import { useEffect, useRef, useState } from "react";
import { DrNonPose } from "../DrNonPose";
import { appPath } from "../../lib/paths";
import { LINES, bkkClock, type Line } from "../v2/fleetRows";
import { nearestStop, type Arrival, type Dir } from "./arrivals";
import type { Locating, NextBus, RiderBoard } from "./riderBoard";
import { agoText, placeName, waitText, type RiderLang, type RiderText } from "./riderText";

export type Copy = { t: RiderText; lang: RiderLang };

export const fareOf = (line: Pick<Line, "routeId">) => (line.routeId === "rawai-airport" ? 100 : 50);

export function clock(minute: number): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
const kmText = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/** Where a bus going this way ends up, in the reader's language. */
function endOf(line: Line, dir: Dir, { t, lang }: Copy): string {
  if (line.loop) return t.loop;
  const stop = dir === "fwd" ? line.stops[line.stops.length - 1]! : line.stops[0]!;
  // Old Town's last stop is a school street nobody asks for by name.
  return line.routeId === "rawai-airport" ? placeName(stop.name, lang, stop.nameTh) : placeName(dir === "fwd" ? line.to : line.from, lang);
}

/** The headline: what it is, the figure, and the two short lines beside it. */
function headline(next: NextBus, board: RiderBoard, t: RiderText) {
  if (next.kind === "none") return { label: t.nextBus, figure: null, words: t.noTime, unit: "", aside: "", basis: board.feed === "connecting" ? t.liveConnecting : board.lineFeedDown || board.feed === "down" ? t.trackerDown : t.noTimeWhy };
  if (next.kind === "distance") return { label: t.nextBus, figure: null, words: t.away(kmText(next.awayM)), unit: "", aside: "", basis: t.byGps };
  if (next.kind === "live") {
    const at = board.nowMin + next.min;
    if (next.min === 0) return { label: t.nextBus, figure: null, words: t.hereNow, unit: "", aside: "", basis: t.byGps };
    // Past an hour a clock time is easier to plan around than a count of minutes.
    if (next.min >= 60) return { label: t.nextDue, figure: clock(at), unit: "", aside: t.inTime(waitText(t, next.min)), basis: t.byGps };
    const n = Math.max(1, Math.round(next.min));
    return { label: t.nextReaches, figure: String(n), unit: t.min(n).replace(String(n), "").trim(), aside: t.about(clock(at)), basis: t.byGps };
  }
  const atOrigin = !board.line.loop && (board.stopRef.index === 0 || board.stopRef.index === board.line.stops.length - 1);
  return {
    label: atOrigin ? t.nextLeaves : t.nextDue,
    figure: clock(next.atMin), unit: "",
    aside: next.atMin >= 1440 && next.min >= 90 ? t.tomorrow : t.inTime(waitText(t, next.min)),
    basis: t.byTimetable,
  };
}

export function BoardingPass({ board, copy, onTickets, chooserOpen, setChooserOpen, locating, locate, clearLocating, returning }: {
  board: RiderBoard;
  copy: Copy;
  onTickets: () => void;
  chooserOpen: boolean;
  setChooserOpen: (open: boolean) => void;
  locating: Locating;
  locate: (from: "pass" | "tile") => void;
  /** True when the reader has just come back from the ticket steps. */
  returning: boolean;
  clearLocating: () => void;
}) {
  const { t, lang } = copy;
  const { line, stop, stopRef, dirs, dir, next, ride } = board;
  const tickets = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (returning) tickets.current?.focus(); }, [returning]);
  const picker = useRef<HTMLSelectElement>(null);
  const h = headline(next, board, t);
  // The bus on the road is later than the timetable says: show both, so the rider can judge.
  const first = board.timetable[0];
  const published = first && (next.kind === "distance" || (next.kind === "live" && first.waitMin < next.min)) ? first : null;
  const atAirport = line.routeId === "rawai-airport" && stopRef.index === 0;

  function pick(value: string) {
    const [routeId, index] = value.split(":");
    board.choose({ routeId: routeId!, index: Number(index) });
    clearLocating();
  }
  function flip() {
    const open = !chooserOpen;
    setChooserOpen(open);
    if (open) requestAnimationFrame(() => picker.current?.focus());
  }

  return (
    <section className="pa-pass" aria-labelledby="pa-pass-title">
      <header className="pa-pass__from">
        <div>
          <span className="pa-label">{t.from}</span>
          <h2 id="pa-pass-title" tabIndex={-1}>{placeName(stop.name, lang, stop.nameTh)}</h2>
        </div>
        <button type="button" className="pa-button" aria-expanded={chooserOpen} aria-controls="pa-chooser" onClick={flip}>
          {chooserOpen ? t.closeStops : t.changeStop}
        </button>
      </header>

      <div id="pa-chooser" className="pa-chooser" hidden={!chooserOpen}>
        <label>
          <span className="pa-label">{t.yourStop}</span>
          <select ref={picker} value={`${stopRef.routeId}:${stopRef.index}`} onChange={(e) => pick(e.target.value)}>
            {LINES.map((l) => (
              <optgroup key={l.routeId} label={l.name}>
                {l.stops.map((s, i) => <option key={i} value={`${l.routeId}:${i}`}>{placeName(s.name, lang, s.nameTh)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <button type="button" className="pa-button" onClick={() => locate("pass")}>{t.findNearest}</button>
      </div>
      {(locating?.from === "pass" || locating?.kind === "found") && <LocatingNote locating={locating} t={t} />}

      {dirs.length > 1 && (
        <fieldset className="pa-ways">
          <legend>{t.whichWay}</legend>
          <div>
            {dirs.map((d) => (
              <button key={d} type="button" aria-pressed={dir === d} onClick={() => board.setDir(d)}>
                {t.toward(endOf(line, d, copy))}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {dir && (
        <div className={`pa-next is-${next.kind}`}>
          <span className="pa-label">{h.label}</span>
          {h.figure !== null
            ? <strong className="pa-next__figure">{h.figure}{h.unit && <span>{h.unit}</span>}</strong>
            : <strong className="pa-next__words">{h.words}</strong>}
          <p className="pa-next__aside">
            {h.aside && <strong>{h.aside}</strong>}
            <span>{h.basis}</span>
            {published && <span>{t.thenTimetable(`${published.arrivalMin >= 1440 ? `${t.tomorrow} ` : ""}${clock(published.arrivalMin)}`)}</span>}
          </p>
        </div>
      )}

      {dir && (
        <dl className="pa-pass__facts">
          <div><dt>{t.to}</dt><dd>{endOf(line, dir, copy)}</dd></div>
          {next.kind === "live" || next.kind === "distance"
            ? <div><dt>{t.bus}</dt><dd>{next.plate}</dd></div>
            : atAirport && <div><dt>{t.boardAt}</dt><dd>{t.terminal2}</dd></div>}
          {ride && <div><dt>{t.rideTo(placeName(ride.place, lang))}</dt><dd>{waitText(t, ride.min)}</dd></div>}
        </dl>
      )}

      <footer className="pa-pass__stub">
        <div><span className="pa-label">{t.fare}</span><strong>฿{fareOf(line)}</strong></div>
        <button type="button" className="pa-button pa-button--main" onClick={onTickets} ref={tickets}>{t.seeTickets}</button>
      </footer>
    </section>
  );
}

export function LocatingNote({ locating, t }: { locating: Locating; t: RiderText }) {
  if (!locating) return null;
  return (
    <p className="pa-note" role="status">
      {locating.kind === "finding" ? t.finding : locating.kind === "failed" ? t.noLocation : t.nearest(kmText(locating.km * 1000))}
    </p>
  );
}

/** Ask the device where it is, on a tap only. The position is used here and never sent anywhere. */
export function useLocate(board: RiderBoard) {
  const [locating, setLocating] = useState<Locating>(null);
  function locate(from: "pass" | "tile") {
    if (!navigator.geolocation) { setLocating({ from, kind: "failed" }); return; }
    setLocating({ from, kind: "finding" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const n = nearestStop(pos.coords.latitude, pos.coords.longitude);
        board.choose({ routeId: n.routeId, index: n.index });
        setLocating({ from, kind: "found", km: n.km });
        // The answer is on the pass, and the tile that was pressed may be gone.
        if (from === "tile") document.getElementById("pa-pass-title")?.focus();
      },
      () => setLocating({ from, kind: "failed" }),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }
  return { locating, locate, clearLocating: () => setLocating(null) };
}

/** Why a row has no minutes is known, so it is said: waiting, standing, or a signal too old to trust. */
function rowWord(a: Arrival, t: RiderText): string {
  if (a.state === "late") return t.noEta;
  if (a.etaMin === 0) return t.hereNow;
  if (a.etaMin === null) return a.terminal ? t.waiting : a.state === "standing" ? t.standing : t.noEta;
  return waitText(t, a.etaMin);
}

export function OnTheWay({ board, copy }: { board: RiderBoard; copy: Copy }) {
  const { t, lang } = copy;
  const { rows, timetable, next, now, lineFeedDown, feed } = board;
  // The pass already shows the first published time when it is the headline.
  const times = timetable.slice(next.kind === "timetable" ? 1 : 0).slice(0, 2)
    .map((x, i, all) => `${x.arrivalMin >= 1440 && !(i > 0 && all[i - 1]!.arrivalMin >= 1440) ? `${t.tomorrow} ` : ""}${clock(x.arrivalMin)}`).join(", ");
  return (
    <section className="pa-tile pa-way" aria-labelledby="pa-way-title">
      <h2 id="pa-way-title">{t.onTheWay}</h2>
      {rows.length === 0
        ? <p>{feed === "connecting" ? t.liveConnecting : lineFeedDown || feed === "down" ? t.trackerDown : t.noneOnWay}</p>
        : (
          <ol>
            {rows.slice(0, 3).map((a) => (
              <li key={a.plate}>
                <strong>{rowWord(a, t)}</strong>
                <span>
                  {t.bus} {a.plate}
                  <small>
                    {a.terminal ? t.atTerminal(placeName(a.terminal, lang)) : t.away(kmText(a.awayM))},{" "}
                    {a.state === "late" ? t.lateSeen(bkkClock(a.fixMs)) : t.seen(agoText(t, a.fixMs, now))}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        )}
      {times && <p>{t.thenTimetable(times)}</p>}
    </section>
  );
}

const TAXI_THB = 750; // the airport road's average; see the pricing table in CLAUDE.md

/** Only for a trip that starts or ends at the airport: the taxi figure is that road's average. Two bars and one sentence. The bars are the fares, to the same scale. */
export function FareCompare({ next, copy: { t } }: { next: NextBus; copy: Copy }) {
  const saving = TAXI_THB - 100;
  const wait = next.kind === "live" || next.kind === "timetable" ? next.min : null;
  const verdict = wait === null ? t.verdictNone(saving)
    : next.kind === "live" && wait === 0 ? t.verdictHere(saving)
    : wait <= 20 ? (next.kind === "live" ? t.verdictTake : t.verdictTable)(saving, waitText(t, wait))
    : wait <= 35 ? t.verdictWorth(saving, waitText(t, wait))
    : t.verdictLong(waitText(t, wait));
  return (
    <section id="pa-compare" className="pa-tile pa-compare" aria-labelledby="pa-compare-title">
      <h2 id="pa-compare-title">{t.compare}</h2>
      <dl>
        <div><dt>{t.busRide}</dt><dd><i style={{ width: `${(100 / TAXI_THB) * 60}%` }} />฿100</dd></div>
        <div><dt>{t.taxi}</dt><dd><i style={{ width: "60%" }} />{t.aboutBaht(TAXI_THB)}</dd></div>
      </dl>
      <p className="pa-compare__verdict">{verdict}</p>
      <small>{t.taxiBasis}</small>
    </section>
  );
}

export function MinutesGuide({ board, copy: { t }, open }: { board: RiderBoard; copy: Copy; open: boolean }) {
  return (
    <details className="pa-tile pa-fold pa-guide" open={open || undefined}>
      <summary><DrNonPose pose="open-hand" /><span>{t.whereFrom}</span></summary>
      <p>{t.whereFromText(board.trips > 0 ? board.trips.toLocaleString("en-US") : "", board.since ?? "")}</p>
      <a className="pa-link" href={appPath("/research")}>{t.howRan}</a>
    </details>
  );
}

/** Scroll to the comparison for visitors who came by the old /compare link. */
export function useScrollTo(id: string | null) {
  useEffect(() => { if (id) document.getElementById(id)?.scrollIntoView({ block: "start" }); }, [id]);
}
