/**
 * The front door of bus.nonarkara.org, for the person at the stop.
 *
 * The first screen is the island and the next bus (NextBoard). Everything else
 * is one tap away over it, or below it for the reader who wants to know more.
 * Layout rules: STYLE.md, "The rider's island".
 */
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-500.css";
import "@fontsource/kanit/thai-600.css";
import { getOpsFlightSchedule } from "../../engine/opsFlightSchedule";
import { appPath } from "../../lib/paths";
import { VisitorPrivacyNotice } from "../VisitorPrivacyNotice";
import { bkkClock } from "../v2/fleetRows";
import type { Arrival } from "./arrivals";
import { clock, fareOf, kmText, NextBoard, type Copy } from "./NextBoard";
import { useRiderBoard, type RiderBoard } from "./riderBoard";
import { agoText, placeName, readRiderLang, RIDER_LANGS, RIDER_TEXT, saveRiderLang, waitText, type RiderLang, type RiderText } from "./riderText";
import { Sheet } from "./Sheet";
import { StopPicker } from "./StopPicker";
import { TicketSteps, type TicketStep } from "./TicketSteps";

const RiderMap = lazy(() => import("./RiderMap").then((m) => ({ default: m.RiderMap })));

/** The old rider link the visitor arrived by, if any: it picks where the page opens. */
type RiderEntry = "stops" | "info" | "more" | "pass" | "ride" | "compare";
type Open = null | "stops" | "street" | TicketStep;
const OPEN_OF: Partial<Record<RiderEntry, Open>> = { stops: "stops", ride: "destination", pass: "payment" };
/** Wide enough, and wider than tall, for the island to lie on its side. */
const WIDE = "(min-width: 900px) and (min-aspect-ratio: 23/20)";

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
  const [open, setOpen] = useState<Open>((entry && OPEN_OF[entry]) ?? null);
  const [note, setNote] = useState("");
  const board = useRiderBoard();
  const wide = useMedia(WIDE);
  const airportLine = board.line.routeId === "rawai-airport";
  usePageChrome(t.title, html);
  // Visitors who came by the old /info and /compare links land on what those pages said.
  useEffect(() => {
    const id = entry === "info" ? "pa-minutes" : entry === "compare" ? "pa-fare" : null;
    if (id) document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, [entry]);

  const header = (
    <header className="pa-top">
      <h1>Phuket Smart Bus<span className="sr-only">. {t.title}</span></h1>
      <time>{clock(board.nowMin)}</time>
      <div role="group" aria-label={t.language}>
        {RIDER_LANGS.map((l) => (
          <button key={l.id} type="button" lang={l.html} aria-pressed={l.id === lang} onClick={() => { setLang(l.id); saveRiderLang(l.id); }}>{l.label}</button>
        ))}
      </div>
    </header>
  );
  const close = () => setOpen(null);

  return (
    <div className="pa-shell" lang={html}>
      <main>
        <NextBoard board={board} copy={copy} wide={wide} header={header} onStop={() => setOpen("stops")} onPay={() => setOpen("tickets")} onStreet={() => setOpen("street")} />
        <section className="pa-more" aria-label={t.moreTitle}>
          {note && <p className="pa-note" role="status">{note}</p>}
          <OnTheWay board={board} copy={copy} />
          <section id="pa-minutes">
            <h2>{t.whereFrom}</h2>
            <p>{t.whereFromText(board.trips > 0 ? board.trips.toLocaleString("en-US") : "", board.since ? new Date(`${board.since}T12:00:00Z`).toLocaleDateString({ en: "en-GB", th: "th-TH", zh: "zh-CN" }[lang], { day: "numeric", month: "long", year: "numeric" }) : "")}</p>
            <a className="pa-link" href={appPath("/research")}>{t.howRan}</a>
          </section>
          {airportLine && <Flights nowMin={board.nowMin} copy={copy} />}
        </section>
      </main>

      <footer className="pa-foot">
        <p>{t.prototype}</p>
        <nav>
          <a className="pa-link" href={appPath("/ops")}>{t.operators}</a>
          <a className="pa-link" href="https://depa-usdot.nonarkara.org/">{t.research}</a>
        </nav>
        <div lang="en"><VisitorPrivacyNotice compact /></div>
      </footer>

      {open === "stops" && (
        <Sheet title={t.whereAreYou} close={t.close} onClose={close}>
          <StopPicker board={board} copy={copy} onPicked={(said) => { setNote(said); close(); }} />
        </Sheet>
      )}
      {open === "street" && (
        <Sheet title={t.streetMap} close={t.close} onClose={close} bleed>
          <Suspense fallback={<p>{t.loading}</p>}>
            <RiderMap buses={board.buses} onLine={board.onLine} line={board.line} stop={board.stop} now={board.now} lang={lang} t={t} />
          </Suspense>
        </Sheet>
      )}
      {open && open !== "stops" && open !== "street" && (
        <Sheet title={t.howToPay} close={t.close} onClose={close}>
          <TicketSteps step={open} setStep={setOpen} copy={copy} singleFare={fareOf(board.line)}
            places={board.line.loop ? ["Old Town", "Limelight Phuket", "Queen Sirikit Park"] : airportLine ? ["Patong Beach", "Karon", "Kata", "Kamala", "Surin", "Rawai"] : ["Old Town", "Kathu", "Patong"]} />
        </Sheet>
      )}
    </div>
  );
}

/** Why a row has no minutes is known, so it is said: waiting, standing, or a signal too old to trust. */
function rowWord(a: Arrival, t: RiderText): string {
  if (a.state === "late") return t.noEta;
  if (a.etaMin === 0) return t.hereNow;
  if (a.etaMin === null) return a.terminal ? t.waiting : a.state === "standing" ? t.standing : t.noEta;
  return waitText(t, a.etaMin);
}

/** The real buses heading for this stop, nearest first. */
function OnTheWay({ board, copy: { t, lang } }: { board: RiderBoard; copy: Copy }) {
  const { way, now, lineFeedDown, feed } = board;
  if (!way) return null;
  return (
    <section className="pa-way">
      <h2>{t.onTheWay}</h2>
      {way.rows.length === 0
        ? <p>{feed === "connecting" ? t.liveConnecting : lineFeedDown || feed === "down" ? t.trackerDown : t.noneOnWay}</p>
        : (
          <ol>
            {way.rows.slice(0, 3).map((a) => (
              <li key={a.plate}>
                <strong>{rowWord(a, t)}</strong>
                <span>
                  {t.bus} {a.plate}, {a.terminal ? t.atTerminal(placeName(a.terminal, lang)) : t.away(kmText(a.awayM))},{" "}
                  {a.state === "late" ? t.lateSeen(bkkClock(a.fixMs)) : t.seen(agoText(t, a.fixMs, now))}
                </span>
              </li>
            ))}
          </ol>
        )}
    </section>
  );
}

/** A typical day's flights. Modelled, and it says so before the first flight. */
function Flights({ nowMin, copy: { t } }: { nowMin: number; copy: Copy }) {
  const [kind, setKind] = useState<"arr" | "dep">("arr");
  const flights = useMemo(
    () => getOpsFlightSchedule().filter((f) => f.mode === "flight" && f.type === kind && f.schedMin >= nowMin - 15).slice(0, 3),
    [kind, nowMin],
  );
  return (
    <section className="pa-flights">
      <h2>{t.flights}</h2>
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
    </section>
  );
}

export default PassengerApp;
