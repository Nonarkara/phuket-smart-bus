/**
 * The front door of bus.nonarkara.org, for the person at the stop.
 *
 * One boarding pass answers when, from where, to where and how much. The live
 * map stands beside it on a wide screen and under it on a phone. Everything
 * else is support. Layout rules: STYLE.md, "The bento language".
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { getOpsFlightSchedule } from "../../engine/opsFlightSchedule";
import { appPath } from "../../lib/paths";
import { VisitorPrivacyNotice } from "../VisitorPrivacyNotice";
import { BoardingPass, clock, FareCompare, fareOf, LocatingNote, MinutesGuide, OnTheWay, useLocate, useScrollTo, type Copy } from "./BoardingPass";
import { useRiderBoard, type RiderBoard } from "./riderBoard";
import { agoText, readRiderLang, RIDER_LANGS, RIDER_TEXT, saveRiderLang, type RiderLang } from "./riderText";
import { TicketSteps, type TicketStep } from "./TicketSteps";

const RiderMap = lazy(() => import("./RiderMap").then((m) => ({ default: m.RiderMap })));

/** The old rider link the visitor arrived by, if any: it picks where the page opens. */
type RiderEntry = "stops" | "info" | "more" | "pass" | "ride" | "compare";
type Step = "home" | TicketStep;
const STEP_OF: Partial<Record<RiderEntry, Step>> = { ride: "destination", pass: "payment" };

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** The page's own title, description and scroll mode; index.html is written for the research site. */
function usePageChrome(title: string, html: string) {
  useEffect(() => {
    const root = document.documentElement;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const before = { title: document.title, description: description?.content, lang: root.lang };
    root.classList.add("passenger-site-mode");
    document.body.classList.add("passenger-site-mode");
    if (description) description.content = "Where every Phuket Smart Bus is right now, and how many minutes until the next one reaches your stop, from the buses' own GPS.";
    return () => {
      root.classList.remove("passenger-site-mode");
      document.body.classList.remove("passenger-site-mode");
      document.title = before.title;
      root.lang = before.lang;
      if (description && before.description !== undefined) description.content = before.description;
    };
  }, []);
  useEffect(() => { document.title = title; document.documentElement.lang = html; }, [title, html]);
}

export function PassengerApp({ entry }: { entry?: RiderEntry } = {}) {
  const [lang, setLang] = useState<RiderLang>(readRiderLang);
  const copy = useMemo<Copy>(() => ({ t: RIDER_TEXT[lang], lang }), [lang]);
  const { t } = copy;
  const html = RIDER_LANGS.find((l) => l.id === lang)!.html;
  const [step, setStep] = useState<Step>((entry && STEP_OF[entry]) ?? "home");
  const [chooserOpen, setChooserOpen] = useState(entry === "stops");
  const board = useRiderBoard();
  const { locating, locate, clearLocating } = useLocate(board);
  const wide = useMedia("(min-width: 960px)");
  const airportLine = board.line.routeId === "rawai-airport";
  const atAirport = airportLine && board.stopRef.index === 0;
  const airportTrip = atAirport || (airportLine && board.dir === "rev");
  const [returning, setReturning] = useState(false);
  usePageChrome(t.title, html);
  useScrollTo(entry === "compare" ? "pa-compare" : null);

  return (
    <div className="pa-shell" data-step={step} lang={html}>
      <header className="pa-top">
        <strong>Phuket Smart Bus</strong>
        <time>
          {new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang === "th" ? "th-TH" : "zh-CN", { timeZone: "Asia/Bangkok", weekday: "short", day: "numeric", month: "short" }).format(board.now)}{" "}
          <b>{clock(board.nowMin)}</b>
        </time>
        <div role="group" aria-label={t.language}>
          {RIDER_LANGS.map((l) => (
            <button key={l.id} type="button" lang={l.html} aria-pressed={l.id === lang} onClick={() => { setLang(l.id); saveRiderLang(l.id); }}>{l.label}</button>
          ))}
        </div>
      </header>

      <main className="pa-tray">
        <h1 className="sr-only">{t.title}</h1>
        {step === "home"
          ? <BoardingPass board={board} copy={copy} onTickets={() => setStep("tickets")} chooserOpen={chooserOpen} setChooserOpen={setChooserOpen} locating={locating} locate={locate} clearLocating={clearLocating} returning={returning} />
          : <TicketSteps step={step} setStep={setStep} copy={copy} singleFare={fareOf(board.line)} places={board.line.loop ? ["Old Town", "Limelight Phuket", "Queen Sirikit Park"] : airportLine ? ["Patong Beach", "Karon", "Kata", "Kamala", "Surin", "Rawai"] : ["Old Town", "Kathu", "Patong"]} onHome={() => { setReturning(true); setStep("home"); }} />}

        {/* On a phone the ticket steps are one task on one screen; beside a wide rail the map stays. */}
        {(wide || step === "home") && <MapTile board={board} copy={copy} wide={wide} />}

        {step === "home" && (
          <div className="pa-more">
            {airportTrip && <FareCompare next={board.next} copy={copy} />}
            {board.dir && <OnTheWay board={board} copy={copy} />}
            {atAirport && (
              <section className="pa-tile pa-elsewhere" aria-labelledby="pa-elsewhere-title">
                <h2 id="pa-elsewhere-title">{t.notAirport}</h2>
                <p>{t.notAirportText}</p>
                <button type="button" className="pa-button pa-button--dark" onClick={() => locate("tile")}>{t.findNearest}</button>
                {locating?.from === "tile" && <LocatingNote locating={locating} t={t} />}
              </section>
            )}
            <MinutesGuide board={board} copy={copy} open={entry === "info"} />
            {airportLine && <Flights nowMin={board.nowMin} copy={copy} />}
          </div>
        )}
      </main>

      <footer className="pa-foot">
        <p>{t.prototype}</p>
        <nav>
          <a className="pa-link" href={appPath("/ops")}>{t.operators}</a>
          <a className="pa-link" href="https://depa-usdot.nonarkara.org/">{t.research}</a>
        </nav>
        <div lang="en"><VisitorPrivacyNotice compact /></div>
      </footer>
    </div>
  );
}

function MapTile({ board, copy: { t, lang }, wide }: { board: RiderBoard; copy: Copy; wide: boolean }) {
  const [open, setOpen] = useState(false);
  const tile = useRef<HTMLElement>(null);
  const full = open && !wide;

  // Full screen on a phone: the page behind it is out of reach until it closes.
  useEffect(() => {
    if (!full) return;
    const shell = tile.current?.closest(".pa-shell");
    const behind = shell ? [...shell.querySelectorAll<HTMLElement>(".pa-top, .pa-foot, .pa-tray > :not(#rider-map)")] : [];
    behind.forEach((e) => { e.inert = true; });
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.documentElement.classList.add("pa-map-open");
    window.addEventListener("keydown", close);
    return () => {
      behind.forEach((e) => { e.inert = false; });
      document.documentElement.classList.remove("pa-map-open");
      window.removeEventListener("keydown", close);
    };
  }, [full]);

  const age = board.newestFixMs ? agoText(t, board.newestFixMs, board.now) : null;
  return (
    <section ref={tile} id="rider-map" aria-label={t.map}>
      <div className={`pa-maptile${full ? " is-open" : ""}`}>
        <Suspense fallback={<div className="pa-map" />}>
          <RiderMap buses={board.buses} onLine={board.onLine} line={board.line} stop={board.stop} now={board.now} roaming={wide || full} lang={lang} t={t} />
        </Suspense>
        <p className="pa-maptile__live" role="status">
          {board.feed === "connecting" ? t.liveConnecting
            : board.feed === "down" ? t.liveDown
            : board.reporting > 0 ? <><b>{t.live(board.reporting)}</b> {t.liveTail(age ?? "")}</>
            : <>{t.liveNone}{age && <>. {t.liveNoneAge(age)}</>}</>}
        </p>
        <ul className="pa-maptile__key">
          <li className="bus-mark is-moving"><i />{t.keyMoving}</li>
          <li className="bus-mark is-standing"><i />{t.keyStanding}</li>
          <li className="bus-mark is-many"><i>3</i>{t.keyMany}</li>
          <li className="is-faint">{t.keyFaint}</li>
        </ul>
        {!wide && (
          <button type="button" className="pa-button pa-button--dark pa-maptile__open" aria-expanded={full} onClick={() => setOpen(!open)}>
            {full ? t.closeMap : t.openMap}
          </button>
        )}
      </div>
    </section>
  );
}

/** A typical day's flights. Modelled, so it is striped and says so. */
function Flights({ nowMin, copy: { t } }: { nowMin: number; copy: Copy }) {
  const [kind, setKind] = useState<"arr" | "dep">("arr");
  const flights = useMemo(
    () => getOpsFlightSchedule().filter((f) => f.mode === "flight" && f.type === kind && f.schedMin >= nowMin - 15).slice(0, 4),
    [kind, nowMin],
  );
  return (
    <details className="pa-tile pa-fold pa-flights is-modelled">
      <summary><span>{t.flights}</span></summary>
      <p>{t.flightsNote}</p>
      <div className="pa-seg">
        <button type="button" aria-pressed={kind === "arr"} onClick={() => setKind("arr")}>{t.arrivals}</button>
        <button type="button" aria-pressed={kind === "dep"} onClick={() => setKind("dep")}>{t.departures}</button>
      </div>
      {flights.length === 0 ? <p>{t.noFlights}</p> : (
        <ul>
          {flights.map((f) => (
            <li key={`${f.flightNo}-${f.schedMin}`}><time>{f.timeLabel}</time><strong>{f.flightNo}</strong><span>{f.city}</span></li>
          ))}
        </ul>
      )}
      <a className="pa-link" href="https://phuket.airportthai.co.th/flight" target="_blank" rel="noreferrer">{t.officialFlights}</a>
    </details>
  );
}

export default PassengerApp;
