/**
 * bus.nonarkara.org for somebody whose plane has just landed: is the bus the
 * better way to where I sleep? On a phone it is the page. On a laptop the same
 * phone stands at the right of its instruction sheet.
 *
 * The answer comes from trip.ts. The board for a rider who already stands at a
 * stop is PassengerApp, one link away.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-500.css";
import "@fontsource/kanit/thai-600.css";
import "./Arrive.css";
import prices from "../../data/arrival-prices.json";
import { appPath } from "../../lib/paths";
import { VisitorPrivacyNotice } from "../VisitorPrivacyNotice";
import { AREA_GROUPS, AREA_NAMES, ARRIVE_TEXT, MANUAL_TEXT, type ArriveText } from "./arriveText";
import { ArriveMap } from "./ArriveMap";
import { AsleepBus, Ride } from "./Ride";
import { BusToy, calm, honk, hop } from "./Buses";
import { busKg, carKg } from "./carbon";
import { gradeWays, perHead, type Letter } from "./grades";
import { Report } from "./Report";
import { Manual } from "./Manual";
import { clock, kmText } from "./NextBoard";
import { usePageChrome, useMedia } from "./page";
import { useRiderBoard, type RiderBoard } from "./riderBoard";
import { agoText, readRiderLang, RIDER_LANGS, RIDER_TEXT, saveRiderLang, waitText, type RiderLang } from "./riderText";
import { Sheet } from "./Sheet";
import { AIRPORT_LINE, INLAND_STOPS, TOWN_STOPS, answer, areaOf, doubtful, FIND_CAR_MIN, HIRE_DESK_MIN, plain, searchStays, smartBus, stayOf, stopOf, TO_STOP_MIN, type Answer, type BusTrip, type Destination, type Range, type StayFile, type StayRow } from "./trip";

/** Passport control, bags and customs. The traveller can change it. */
const OUT_AFTER_MIN = 30;
const MAX_PEOPLE = 8;
const MAX_BAGS = 12;
/** Room for the phone and a readable sheet beside it. */
const DESK = "(min-width: 900px) and (min-height: 560px)";

const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;
const range = ([a, b]: Range) => (a === b ? baht(a) : `${baht(a)}–${b.toLocaleString("en-US")}`);

/** A longer wait at the stop is said in the answer itself. */
const LONG_WAIT_MIN = 45;
/** Between two short notes on one line. */
const STOP: Record<RiderLang, string> = { en: ". ", th: " ", zh: "，" };

type Stays = { file: StayFile; keys: { row: StayRow; key: string }[] };
function useStays(): Stays | "loading" | "down" {
  const [stays, setStays] = useState<Stays | "loading" | "down">("loading");
  useEffect(() => {
    let gone = false;
    fetch(appPath("/data/stays.json"))
      .then((r) => (r.ok ? (r.json() as Promise<StayFile>) : Promise.reject(new Error(String(r.status)))))
      .then((file) => { if (!gone) setStays({ file, keys: file.stays.map((row) => ({ row, key: plain(row[0]) })) }); })
      .catch(() => { if (!gone) setStays("down"); });
    return () => { gone = true; };
  }, []);
  return stays;
}

export function Arrive() {
  const [lang, setLang] = useState<RiderLang>(readRiderLang);
  const t = ARRIVE_TEXT[lang];
  const html = RIDER_LANGS.find((l) => l.id === lang)!.html;
  const desk = useMedia(DESK);
  const [help, setHelp] = useState(false);
  // A shared card links to its place.
  const [to, setTo] = useState<Destination | null>(() => areaOf(new URLSearchParams(window.location.search).get("to") ?? ""));
  const onMove = useRef<((p: number) => void) | null>(null);
  const [people, setPeople] = useState(1);
  /** Null until the traveller says otherwise: one big bag each. */
  const [packed, setPacked] = useState<number | null>(null);
  const bags = packed ?? people;
  const [shift, setShift] = useState(0);
  const [typed, setTyped] = useState("");
  const board = useRiderBoard();
  const stays = useStays();
  usePageChrome(t.title, html);

  // Quarter hours, so that the figure on the page holds still while it is read.
  const ready = (Math.ceil((Math.floor(board.nowMin) + OUT_AFTER_MIN) / 15) * 15 + shift) % 1440;
  const result = useMemo(() => (to ? answer(to, ready, people, bags) : null), [to, ready, people, bags]);
  // What the letters typed so far could mean, each with its own answer. Marked on the drawing too.
  const hits = useMemo<Hit[]>(() => (typeof stays === "string" ? placesFor(typed) : [...placesFor(typed), ...searchStays(stays.keys, typed).map((row) => stayOf(stays.file, row))])
    .slice(0, 6).map((d) => ({ d, a: answer(d, ready, people, bags) })), [stays, typed, ready, people, bags]);
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => { screen.current?.scrollTo?.(0, 0); }, [to]);

  const map = <ArriveMap onMove={onMove} t={t} lang={lang} board={board} to={to} result={result} hits={hits.map((h) => h.d)} onPlace={(id) => setTo(areaOf(id))} />;
  const phone = (
    <div className={`ar${result ? ` is-${result.take}` : ""}`}>
      <header className="pa-top">
        <h1>Phuket Smart Bus<span className="sr-only">. {t.title}</span></h1>
        {!desk && <button type="button" className="ar-help" aria-label={t.help} onClick={() => setHelp(true)}>?</button>}
        <div role="group" aria-label={RIDER_TEXT[lang].language}>
          {RIDER_LANGS.map((l) => (
            <button key={l.id} type="button" lang={l.html} aria-pressed={l.id === lang} onClick={() => { setLang(l.id); saveRiderLang(l.id); }}>{l.label}</button>
          ))}
        </div>
      </header>
      <main>
        <Ask {...{ t, lang, to, setTo, typed, setTyped, hits, stays, people, setPeople, bags, setBags: setPacked, ready }} shift={(by) => setShift((s) => s + by)} />
        {to && result ? <Result t={t} lang={lang} to={to} result={result} ready={ready} people={people} onMove={onMove} onReady={(min) => setShift((s) => s + ((min - ready + 1440) % 1440))}>{map}<WalkLink t={t} to={to} result={result} /></Result> : <><Meet t={t} lang={lang} />{map}</>}
        <About t={t} lang={lang} board={board} result={result} ready={ready} count={typeof stays === "string" ? 0 : stays.file.stays.length} />
      </main>
    </div>
  );
  const manual = <Manual text={MANUAL_TEXT[lang]} step={result ? 2 : 1} />;

  if (!desk) {
    return (
      <div className="pa-shell" lang={html}>
        {phone}
        {help && <Sheet title={t.help} close={RIDER_TEXT[lang].close} onClose={() => setHelp(false)}>{manual}</Sheet>}
      </div>
    );
  }
  return (
    <Desk lang={html} manual={manual}>
      <div className="ar-screen" ref={screen}>{phone}</div>
    </Desk>
  );
}

/** The sheet and the phone, enlarged together on a large display rather than spread out. */
function Desk({ lang, manual, children }: { lang: string; manual: React.ReactNode; children: React.ReactNode }) {
  const read = () => Math.min(3, Math.max(1, Math.min(window.innerWidth / 1440, window.innerHeight / 800)));
  const [zoom, setZoom] = useState(read);
  useEffect(() => {
    const update = () => setZoom(read());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return (
    <div className="pa-shell ar-desk" lang={lang} style={{ zoom, "--full": `${100 / zoom}vh` } as React.CSSProperties}>
      {manual}
      <div className="ar-phone">{children}</div>
    </div>
  );
}

type Hit = { d: Destination; a: Answer };
/** Places whose name, in any of the three languages, begins with what was typed. */
function placesFor(typed: string): Destination[] {
  const q = plain(typed);
  if (q.length < 2) return [];
  return AREA_GROUPS.flat().filter((id) => Object.values(AREA_NAMES[id]!).some((name) => plain(name).startsWith(q))).slice(0, 2).map((id) => areaOf(id)!);
}
/** The name with the letters that were typed in bold. */
function Matched({ name, typed }: { name: string; typed: string }) {
  const words = plain(typed).split(" ").filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{name}</>;
  return <>{name.split(new RegExp(`(${words.join("|")})`, "giu")).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}</>;
}

// ── the question ───────────────────────────────────────────────────────────
function Ask({ t, lang, to, setTo, typed, setTyped, hits, stays, people, setPeople, bags, setBags, ready, shift }: {
  t: ArriveText; lang: RiderLang; to: Destination | null; setTo: (d: Destination | null) => void; typed: string; setTyped: (s: string) => void; hits: Hit[]; stays: Stays | "loading" | "down";
  people: number; setPeople: (n: number) => void; bags: number; setBags: (n: number) => void; ready: number; shift: (by: number) => void;
}) {
  const [name, setName] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const searched = plain(typed).length >= 2 && stays !== "loading";
  const pick = (d: Destination) => {
    setTo(d);
    setName(d.name ?? "");
    setTyped("");
    field.current?.blur(); // puts the phone's keyboard away, so the answer is in sight
  };
  return (
    <section className="ar-ask">
      <h2 className={to ? "sr-only" : undefined}>{t.question}</h2>
      <select aria-label={t.question} value={to?.area ?? ""} onChange={(e) => { setTo(areaOf(e.target.value)); setTyped(""); setName(""); }}>
        <option value="" disabled>{t.choose}</option>
        {AREA_GROUPS.map((ids, i) => (
          <optgroup key={i} label={t.groups[i]}>
            {ids.map((id) => <option key={id} value={id}>{AREA_NAMES[id]![lang]}</option>)}
          </optgroup>
        ))}
      </select>
      <form role="search" onSubmit={(e) => { e.preventDefault(); if (hits[0]) pick(hits[0].d); }}>
        <input ref={field} type="search" autoComplete="off" enterKeyHint="search" aria-label={t.hotelLabel} placeholder={t.hotel} value={name}
          onChange={(e) => { setName(e.target.value); setTyped(e.target.value); if (!e.target.value && to?.name) setTo(areaOf(to.area)); }} />
      </form>
      <p className="sr-only" role="status">{searched && hits.length > 0 ? t.found(hits.length) : ""}</p>
      {hits.length > 0 && (
        <ul className="ar-hits">
          {hits.map(({ d, a }, i) => (
            <li key={i}><button type="button" onClick={() => pick(d)}>
              <span><Matched name={d.name ?? AREA_NAMES[d.area]![lang]} typed={typed} />{d.name && <small>{AREA_NAMES[d.area]![lang]}</small>}</span>
              <small className={`is-${a.take}`}>{a.take === "car" ? t.hitCar : a.save[1] > 0 ? t.hitSave(baht(a.save[1])) : t.hitBus}</small>
            </button></li>
          ))}
        </ul>
      )}
      {searched && hits.length === 0 && <p className="ar-none">{stays === "down" ? t.hotelsDown : t.noHotel}</p>}
      <div className="ar-set" hidden={hits.length > 0}>
        <div>
          <output>{t.people(people)}</output>
          <button type="button" aria-label={t.fewer} disabled={people === 1} onClick={() => setPeople(people - 1)}>−</button>
          <button type="button" aria-label={t.more} disabled={people === MAX_PEOPLE} onClick={() => setPeople(people + 1)}>+</button>
        </div>
        <div>
          <output>{t.bags(bags)}</output>
          <button type="button" aria-label={t.fewerBags} disabled={bags === 0} onClick={() => setBags(bags - 1)}>−</button>
          <button type="button" aria-label={t.moreBags} disabled={bags === MAX_BAGS} onClick={() => setBags(bags + 1)}>+</button>
        </div>
        <div>
          <output title={t.outWhy}>{t.outAt(clock(ready))}</output>
          <button type="button" aria-label={t.earlier} onClick={() => shift(1425)}>−</button>
          <button type="button" aria-label={t.later} onClick={() => shift(15)}>+</button>
        </div>
      </div>
    </section>
  );
}

// ── the answer ─────────────────────────────────────────────────────────────
const when = (min: number, t: ArriveText) => (min >= 1440 ? t.tomorrowAt(clock(min)) : t.at(clock(min)));

/** How the money reads: a range, "up to" when only the dear end saves, or the plain fare of a group that saves nothing. */
function money({ save, bus, car }: Answer, people: number, t: ArriveText): string {
  const about = car.estimate ? "≈ " : ""; // no guide prints a car price for this place
  if (save[0] > 0) return t.save(about + range(save));
  if (save[1] > 0) return t.saveUpTo(about + baht(save[1]));
  return t.fixedFare(range(bus!.fare), people);
}
function reasons({ take, because, bus, car, save, laterMin }: Answer, people: number, t: ArriveText, lang: RiderLang): string[] {
  const r = RIDER_TEXT[lang];
  if (take === "car") return [because === "far" ? (bus?.walkM != null ? t.tooFar(kmText(bus.walkM)) : t.noStop) : t.nextBus(when(bus!.departMin, t))];
  const b = bus!;
  return [
    save[1] > 0 ? t.against(people, save[0] > 0 ? range(perHead(save, people)) : "") : t.noHaggle,
    b.waitMin > LONG_WAIT_MIN ? (b.kind === "inland" ? t.unprintedWait : t.longWait(waitText(r, b.waitMin), when(b.departMin, t))) : "",
    laterMin > 0 ? t.arriveLater(waitText(r, laterMin)) : t.arriveSame,
    because === "walk" && b.hop ? t.walkFirst(waitText(r, b.walkMin!), kmText(b.walkM!), range(b.hop.fare), car.cars) : "",
    because === "ride" ? t.rideFirst(kmText(b.walkM!), range(b.hop!.fare), car.cars) : "",
    b.kind === "town" ? t.town : b.kind === "inland" ? t.inlandNote : "",
    doubtful(b) ? t.doubtfulNote : "",
  ].filter(Boolean);
}

/** The three buses, waiting to be tapped. They are the key to the drawing under them. */
function Meet({ t, lang }: { t: ArriveText; lang: RiderLang }) {
  return (
    <div className="ar-meet">
      {(["smart", "town", "inland"] as const).map((kind) => (
        <button key={kind} type="button" onClick={(e) => { honk(); hop(e.currentTarget.querySelector(".by-body")); }}>
          <svg viewBox="-3 -73 158 75" aria-hidden="true"><BusToy kind={kind} /></svg>
          <i className={`is-${kind}`} /><b>{t.long[kind]}</b> <span>{t.toward[kind]}{kind !== "smart" && `${STOP[lang]}${t.notTracked}`}</span>
        </button>
      ))}
    </div>
  );
}

const CARBON = [
  { name: "UK government factors, 2025", url: "https://greencalculus.com/data/business-travel-freight-logistics-emission-factors/" },
  { name: "TGO", url: "https://www.nationthailand.com/news/policy/40059019" },
  { name: "Phuket Smart Bus", url: "https://phuketsmartbus.com/about" },
];
/** Whole kilograms the bus spares each traveller, never rounded in its favour. Empty when it may spare none. */
function spared(to: Destination, { bus, car }: Answer, people: number, t: ArriveText): string {
  const [low, high] = busKg(to, bus!, car, people), byCar = carKg(to, car, people);
  const [least, most] = [Math.floor(byCar - high), Math.floor(byCar - low)];
  return most < 1 ? "" : least < 1 ? t.upTo(String(most)) : least === most ? String(most) : `${least}–${most}`;
}

function Result({ t, lang, to, result, ready, people, onMove, onReady, children }: { onMove: React.RefObject<((p: number) => void) | null>; t: ArriveText; lang: RiderLang; to: Destination; result: Answer; ready: number; people: number; onReady: (min: number) => void; /** The drawing, right under the answer it shows. */ children: React.ReactNode }) {
  const { take, bus, others, car } = result;
  const [letter, setLetter] = useState<Letter>("G");
  const grades = useRef<HTMLDivElement>(null);
  const kg = take === "bus" ? spared(to, result, people, t) : "";
  const ways = gradeWays(result, ready, people, to);
  const share = async () => {
    const { drawCard, sendCard } = await import("./card");
    const way = ways.find((w) => w.grades)!;
    const stop = bus && stopOf(bus);
    const road = !bus || !stop ? [] : bus.kind === "smart" ? AIRPORT_LINE.poly.filter((_, i) => AIRPORT_LINE.cum[i]! <= AIRPORT_LINE.stops[bus.stop]!.alongM).map(([lat, lng]) => ({ lat: lat!, lng: lng! })) : (bus.kind === "town" ? TOWN_STOPS : INLAND_STOPS).slice(0, bus.stop + 1);
    const place = AREA_NAMES[to.area]![lang], url = `https://bus.nonarkara.org/?to=${to.area}`;
    const { save } = result;
    await sendCard(await drawCard({ head: t.cardHead, place, money: save[1] > 0 ? t.cardMoney(save[0] > 0 ? range(perHead(save, people)) : t.upTo(baht(Math.round(save[1] / people)))) : range(perHead(bus!.fare, people)), carbon: kg && t.cardCarbon(kg), way, road, site: "bus.nonarkara.org" }), `${t.cardHead} ${place}.`, url);
  };
  const head = take === "car" ? t.takeCar : result.because === "ride" ? t.takeRide : { smart: t.takeBus, town: t.takeTown, inland: t.takeInland }[bus!.kind];
  return (
    <>
      <section className="ar-answer" aria-live="polite" data-take={take} data-because={result.because}>
        <h2>{head}</h2>
        {take === "bus" && <strong>{money(result, people, t)}</strong>}
        {kg && <button type="button" className="ar-kg" onClick={() => { setLetter("G"); grades.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" }); }}>{t.lessCarbon(kg, people > 1)}</button>}
        {result.because === "late" && <AsleepBus />}
        <p>{result.because === "late" && `${t.asleep} `}{reasons(result, people, t, lang).join(lang === "zh" ? "" : " ").replace(/(\d) (?=min|h|นาที|ชม|分|小)/g, "$1\u00a0")}</p>
        {result.because === "late" && <button type="button" onClick={() => onReady(Math.floor((bus!.departMin - TO_STOP_MIN) / 15) * 15)}>{t.seeFirst}</button>}
      </section>
      {take === "bus" && <Ride t={t} lang={lang} bus={bus!} onMove={onMove} />}
      {children}
      <div ref={grades}><Report t={t} lang={lang} ways={ways} letter={letter} onLetter={setLetter} baht={range} sources={CARBON} onShare={take === "bus" ? share : null} /></div>
      <section className="ar-compare">
        <h3><span>{t.compare}</span> <small>{t.priceEach}</small></h3>
        <Lines t={t} lang={lang} ready={ready} buses={[...(bus ? [bus] : []), ...others]} car={car} people={people} />
        <p className="ar-fine">{t.legend} {t.carNote(car.rush)} {car.estimate && `${t.taxi}: ${t.estimatePrice}`}</p>
      </section>
      <Hidden t={t} />
      <span className="sr-only">{to.name ?? AREA_NAMES[to.area]![lang]}</span>
    </>
  );
}

/** What a rental or a taxi costs beyond its price. Every figure carries its source. */
const ROADS: Record<keyof ArriveText["hidden"], { name: string; url: string }[]> = {
  crash: [
    { name: "Daily News", url: "https://www.dailynews.co.th/articles/6256452/" },
    { name: "ThaiRSC", url: "https://www.thairsc.com/" },
  ],
  road: [{ name: "Sea Me Again", url: "https://seameagain.com/phuket-car-motorbike-van-rental-driving-parking-rules/" }],
  park: [{ name: "City Tour Phuket", url: "https://citytourphuket.com/phuket-parking-tips/" }],
  licence: [{ name: "The Thaiger", url: "https://thethaiger.com/news/phuket/phuket-tightens-motorcycle-rental-rules-targets-tourist-infractions" }, prices.rental.sources[1]!],
  taxi: [],
  bus: [
    { name: "Thansettakij", url: "https://www.thansettakij.com/motor/ev/571679" },
    { name: "ChillPaiNai", url: "https://chillpainai.com/scoop/15383" },
  ],
};
function Hidden({ t }: { t: ArriveText }) {
  return (
    <section className="ar-hidden">
      <h3>{t.hiddenTitle}</h3>
      {(Object.keys(ROADS) as (keyof typeof ROADS)[]).map((k) => (
        <p key={k}><b>{t.hidden[k][0]}</b> {t.hidden[k][1]} {links(ROADS[k])}</p>
      ))}
    </section>
  );
}

/** One line of time for each way of getting there. They all start at the kerb and share one scale. */
function Lines({ t, lang, ready, buses, car, people }: { t: ArriveText; lang: RiderLang; ready: number; buses: BusTrip[]; car: Answer["car"]; people: number }) {
  // A bus tomorrow would flatten every other line, so it is said in words.
  const drawn = buses.filter((b) => b.waitMin <= 180);
  const end = Math.max(car.rentEndMin[1], ...drawn.map((b) => b.endMin));
  const at = (min: number) => `${(100 * (min - ready)) / (end - ready)}%`;
  const span = (a: number, b: number) => ({ left: at(a), width: `calc(${at(b)} - ${at(a)})` });
  const each = (all: Range) => range(perHead(all, people));
  const drive = (key: string, name: string, all: Range, [from, to]: Range, wait: number, note = "", about = "") => {
    const small = [note, people > 1 ? t.together(car.cars, range(all).replace("–", "\u2060–\u2060")) : ""].filter(Boolean).join(STOP[lang]);
    return (
      <li key={key}>
        <span>{name}</span><b>{about}{each(all)}</b>
        <div className="ar-line" aria-hidden="true">
          <i className="is-wait" style={span(ready, ready + wait)} />
          <i className="is-ride" style={span(ready + wait, from)} />
          <i className="is-maybe" style={span(from, to)} />
        </div>
        <time>{clock(from)}–{clock(to)}</time>
        {small && <small>{small}</small>}
      </li>
    );
  };
  return (
    <ul className="ar-lines">
      {buses.map((b) => {
        const off = b.departMin + b.rideMin;
        const today = drawn.includes(b);
        return (
          <li key={b.kind} className={`is-bus is-${b.kind}`}>
            <span>{{ smart: t.smart, town: t.orange, inland: t.inland }[b.kind]}</span><b>{each(b.fare)}</b>
            {today && (
              <div className="ar-line" aria-hidden="true">
                <i className="is-wait" style={span(ready, b.departMin)} />
                <i className="is-ride" style={span(b.departMin, off)} />
                {b.walkMin !== null ? <i className="is-walk" style={span(off, b.endMin)} /> : b.hop && <i className="is-hop" style={span(off, b.endMin)} />}
              </div>
            )}
            <time>{b.kind === "inland" && "≈ "}{today ? clock(b.endMin) : when(b.endMin, t)}</time>
            <small>{b.walkMin !== null ? t.walkNote(waitText(RIDER_TEXT[lang], b.walkMin)) : b.hop ? t.hopNote(waitText(RIDER_TEXT[lang], b.hop.minutes)) : t.toStop}{people > 1 && `${STOP[lang]}${t.together(1, range(b.fare))}`}{b.kind !== "smart" && `${STOP[lang]}${t.notTracked}`}</small>
          </li>
        );
      })}
      {car.van && <li className="is-plain"><span>{t.van}</span><b>{each(car.van)}</b><small>{t.vanWhen}</small></li>}
      {car.app && drive("app", t.app, car.app, car.endMin, FIND_CAR_MIN)}
      {drive("taxi", t.taxi, car.taxi, car.endMin, FIND_CAR_MIN, "", car.estimate ? "≈ " : "")}
      {drive("rent", t.rent, car.rent, car.rentEndMin, HIRE_DESK_MIN, t.rentNote)}
    </ul>
  );
}

function WalkLink({ t, to, result: { bus } }: { t: ArriveText; to: Destination; result: Answer }) {
  if (!to.name || !bus || bus.walkMin === null) return null;
  const s = stopOf(bus);
  return <p className="ar-walk"><a className="pa-link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=${s.lat},${s.lng}&destination=${to.lat},${to.lng}`}>{t.openWalk}</a></p>;
}

// ── what to do at the airport, and where it all comes from ─────────────────
const AT_AIRPORT_KM = 1;
const ELECTRIC = [
  { name: "Phuket Smart Bus", url: "https://phuketsmartbus.com/about" },
  { name: "Mastercard", url: "https://newsroom.mastercard.com/news/ap/en/newsroom/press-releases/en/2026/phuket-smart-bus-launches-tap-go-contactless-payments-with-mastercard-and-krungthai-bank/" },
];
const links = (sources: { name: string; url: string }[]) => sources.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></span>);
/** In the order of `all`, after the Smart Bus, whose timetable is the operator's own page. */
const FLEET = [prices.townBus.sources, prices.inlandBus.sources, prices.expressBus.sources];
function About({ t, lang, board, result, ready, count }: { t: ArriveText; lang: RiderLang; board: RiderBoard; result: Answer | null; ready: number; count: number }) {
  const r = RIDER_TEXT[lang];
  const kind = result && result.take !== "car" ? result.bus!.kind : "smart";
  // The three after the one the answer is about.
  const next = useMemo(() => {
    const patong = areaOf("patong")!;
    const out: number[] = [];
    for (let from = ready; out.length < 4;) {
      const b = smartBus(patong, from, 1);
      if (!b) break;
      out.push(b.departMin);
      from = b.departMin + 1;
    }
    return out.slice(1);
  }, [ready]);
  const here = AIRPORT_LINE.stops[0]!;
  const waiting = board.buses.filter((b) => board.onLine.has(b.plate) && board.now - Date.parse(b.updatedAt) < 5 * 60_000
    && Math.hypot((b.lat - here.lat) * 110.57, (b.lng - here.lng) * 110.25) < AT_AIRPORT_KM)[0];
  const checked = new Date(`${prices.checked}T12:00:00Z`).toLocaleDateString({ en: "en-GB", th: "th-TH", zh: "zh-CN" }[lang], { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="ar-about">
      {result?.take === "car" && <section><h2>{t.carTitle}</h2><p>{t.carBoard}</p></section>}
      {kind === "town" && <section><h2>{t.orangeTitle}</h2><p>{t.orangeBoard}</p></section>}
      {kind === "inland" && <section><h2>{t.inlandTitle}</h2><p>{t.inlandBoard} <a href={`tel:${prices.inlandBus.phone.replace("-", "")}`}>{prices.inlandBus.phone}</a></p></section>}
      {kind === "smart" && (
        <>
          <section>
            <h2>{t.boardTitle}</h2>
            <p>{t.board}</p>
            {waiting && <p>{t.busStands(agoText(r, Date.parse(waiting.updatedAt), board.now))}</p>}
          </section>
          <section><h2>{t.payTitle}</h2><p>{t.pay}</p></section>
          <section><h2>{t.nextTitle}</h2><p>{t.next(next.map((m, i) => (m >= 1440 && (i === 0 || next[i - 1]! < 1440) ? when(m, t) : clock(m))).join(lang === "zh" ? "、" : ", "))}</p></section>
        </>
      )}
      <section className="ar-fleet">
        <h2>{t.allTitle}</h2>
        {t.all.map(([name, about], i) => <p key={name}><b>{name}</b> {about}{i > 0 && <> {links(FLEET[i - 1]!)}</>}</p>)}
      </section>
      <p><a className="pa-link" href={appPath("/stops")}>{t.already}</a></p>
      <section>
        <h2>{t.sourcesTitle}</h2>
        <p>{t.ruleText}</p>
        <p>{t.timesText}</p>
        <p>{t.pricesText(checked)}{" "}
          {links(prices.sources)}
          {"."}
        </p>
        <p>{t.rideText} {links(prices.shortRide.sources)}. {t.hireText} {links(prices.rental.sources)}. {t.electricText} {links(ELECTRIC)}.</p>
        {count > 0 && <p>{t.hotelsText(count.toLocaleString("en-US"))}</p>}
      </section>
      <footer>
        <p>{r.prototype}</p>
        <nav><a className="pa-link" href={appPath("/ops")}>{r.operators}</a><a className="pa-link" href="https://depa-usdot.nonarkara.org/">{r.research}</a></nav>
        <div lang="en"><VisitorPrivacyNotice compact /></div>
      </footer>
    </div>
  );
}

export default Arrive;
