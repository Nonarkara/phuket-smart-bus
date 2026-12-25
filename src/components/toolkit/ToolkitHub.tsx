/**
 * The depa · USDOT research site: one bus ticket, and the sheets it stands on.
 *
 * The first tab opens the ticket; each of the others opens a room of the
 * research. All of it stands on the same drawn island as the live console, in
 * its own blue. The address keeps the open tab, and every old link into a section still lands on its sheet.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { SlimDay } from "@shared/insights";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-500.css";
import "@fontsource/kanit/thai-600.css";
import { VisitorPrivacyNotice } from "../VisitorPrivacyNotice";
import { loadPaperManifest, PaperTab, type PaperManifest } from "./PaperTab";
import { Build } from "./rooms/Build";
import { Evidence } from "./rooms/Evidence";
import { FieldNotes } from "./rooms/FieldNotes";
import { Phuket } from "./rooms/Phuket";
import { sheetOf, tabOf, TABS, type TabId } from "./rooms/tabs";
import { BUS, usePage } from "./ticket/parts";
import { TicketPage } from "./ticket/TicketPage";
import "./ticket/ticket.css";
import "./rooms/rooms.css";
import "./rooms/paper.css";

const TITLE = "How to Build a Public Transit System · The Case of Phuket Smart Bus";
const base = import.meta.env.BASE_URL;

/** Bring the sheet named in the address to the top. False when it names none. */
function toSheet(): boolean {
  const sheet = sheetOf(window.location.hash);
  if (sheet) document.getElementById(sheet)?.scrollIntoView?.({ block: "start", behavior: "instant" });
  return sheet !== null;
}

export default function ToolkitHub({ record }: { record?: SlimDay[] }) {
  const [tab, setTab] = useState<TabId>(() => tabOf(window.location.hash));
  const [focused, setFocused] = useState<TabId | null>(null);
  // The Paper tab exists only once a paper has been built from the real record:
  // undefined while we ask, null when there is none.
  const [paper, setPaper] = useState<PaperManifest | null | undefined>(undefined);
  const { zoom, room, first } = usePage();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    void loadPaperManifest().then((m) => live && setPaper(m));
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const old = document.title;
    document.title = TITLE;
    const on = () => {
      setTab(tabOf(window.location.hash));
      toSheet();
    };
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => {
      document.title = old;
      window.removeEventListener("hashchange", on);
      window.removeEventListener("popstate", on);
    };
  }, []);

  // A link to a sheet inside another tab has nothing to scroll to until that tab is on the page.
  const opened = useRef(false);
  useEffect(() => {
    const hash = window.location.hash;
    if (!opened.current && !hash) { opened.current = true; return; }
    opened.current = true;
    if (!toSheet() && (tab !== "overview" || hash === "#overview")) window.scrollTo({ top: 0, behavior: "instant" });
  }, [tab]);

  const tabs = TABS.filter((t) => t.id !== "paper" || paper);
  const stop = focused ?? (tabs.some((t) => t.id === tab) ? tab : "overview");
  const open = (id: TabId) => {
    setTab(id);
    window.history.pushState({}, "", `#${id}`);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const i = tabs.findIndex((t) => t.id === stop);
    const last = tabs.length - 1;
    const next = ({ ArrowLeft: i <= 0 ? last : i - 1, ArrowRight: i >= last ? 0 : i + 1, Home: 0, End: last } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLButtonElement>(`#tab-${tabs[next]!.id}`)?.focus();
  };

  return (
    <div className={`tkt is-room-${tab}`} style={{ zoom }}>
      <a className="tkt-skip" href={`#panel-${tab}`} onClick={(e) => { e.preventDefault(); panel.current?.focus(); }}>Skip to the page</a>
      <header className="tkt-mast">
      <a href={BUS}>Phuket Smart Bus</a>
      <nav className="tkt-tabs" role="tablist" aria-label="Research sections" onKeyDown={move}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); }}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} className={`is-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`}
            aria-label={t.label} tabIndex={stop === t.id ? 0 : -1} onFocus={() => setFocused(t.id)} onClick={() => open(t.id)}>
            <span>{t.label}</span><span>{t.short}</span>
          </button>
        ))}
      </nav>
      </header>
      <main id={`panel-${tab}`} role="tabpanel" aria-labelledby={tabs.some((t) => t.id === tab) ? `tab-${tab}` : undefined}
        aria-busy={tab === "paper" && paper === undefined ? true : undefined} ref={panel} tabIndex={-1}>
        {tab === "overview" && <TicketPage record={record} room={room} first={first} />}
        {tab === "phuket" && <Phuket />}
        {tab === "evidence" && <Evidence />}
        {tab === "build" && <Build />}
        {tab === "fieldnotes" && <FieldNotes />}
        {tab === "paper" && (paper ? <PaperTab manifest={paper} /> : (
          <section className="tkt-none">
            <h1>Research paper</h1>
            <p role="status">{paper === undefined ? "Checking for the published paper…" : "The paper is unavailable on this site."}</p>
            {paper === null && <a href="#overview">Return to the toolkit overview</a>}
          </section>
        ))}
      </main>
      <Foot next={tabs[tabs.findIndex((t) => t.id === tab) + 1]} />
    </div>
  );
}

function Foot({ next }: { next?: (typeof TABS)[number] }) {
  return (
    <footer className="tkt-foot">
      <p className="tkt-foot__go">
        {next && <a href={`#${next.id}`}>Next: {next.label}</a>}
        <a href={BUS}>See the live buses</a>
      </p>
      <div className="tkt-hosts">
        <img src={`${base}brand/depa.jpg`} alt="Digital Economy Promotion Agency (depa)" />
        <img src={`${base}brand/smart-city-thailand.jpg`} alt="Smart City Thailand Office" />
        <img src={`${base}brand/usdot.svg`} alt="U.S. Department of Transportation" />
      </div>
      <p>Hosted by depa, the Smart City Thailand Office and the U.S. Department of Transportation, with the Volpe Center, USC and Chulalongkorn University.</p>
      <VisitorPrivacyNotice />
    </footer>
  );
}
