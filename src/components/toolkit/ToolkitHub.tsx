/**
 * ToolkitHub — the tabbed research hub.
 *
 * A small number of reading paths keeps the research deep without turning
 * the page into a document archive. URL hashes remain deep-linkable.
 *
 * Tabs:
 *   1. Overview   — "How to Build a Public Transit System" (LandingPage + live proof + brief)
 *   2. Phuket     — island context + bus systems + regulatory landscape
 *   3. Evidence   — Vegas case + global benchmarks
 *   4. Build      — method + prototype + feasibility + law
 *   5. Field notes — one chronological chronicle (journey, toolkit, system, people) + sources
 *   6. Paper      — the preprint: the PDF, its abstract, its data, its citation
 */

import { VisitorPrivacyNotice } from "../VisitorPrivacyNotice";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { LandingPage } from "./LandingPage";
import { PhuketContext } from "./PhuketContext";
import { PhuketBusSystems } from "./PhuketBusSystems";
import { VegasDemandCase } from "./VegasDemandCase";
import { ComparativeResearch } from "./ComparativeResearch";
import { FieldChronicle } from "./FieldChronicle";
import { LegalFramework } from "./LegalFramework";
import { FeasibilityStudy, DesignThinkingStudy, TryLiveSystem } from "./ToolkitStudy";
import { AbcdefFramework } from "./ProgramArchive";
import { ReferencesTab } from "./ReferencesTab";
import { PaperTab, loadPaperManifest, type PaperManifest } from "./PaperTab";
import { LiveSystemTicker } from "./LiveSystemTicker";
import { DataProvenance } from "./DataProvenance";
import { CriticalReading } from "./CriticalReading";
import { Glossary } from "./Glossary";
import { RejectedAlternatives } from "./RejectedAlternatives";
import { TravelerJourneySimulator } from "./TravelerJourneySimulator";
import { PolicyConcessionSandbox } from "./PolicyConcessionSandbox";
import "./toolkit-showcase.css";
import "./toolkit-study.css";
import "./toolkit-hub.css";

const BUS_URL = "https://bus.nonarkara.org/";

const PARTNERS = ["Volpe Center", "USC", "Chulalongkorn University"];

type TabId = "overview" | "phuket" | "evidence" | "build" | "fieldnotes" | "paper";

const TABS: { id: TabId; label: string; short: string; kicker: string }[] = [
  { id: "overview", label: "Overview", short: "Home", kicker: "The argument in 5 minutes" },
  { id: "phuket", label: "Phuket", short: "Phuket", kicker: "The island + the bus systems" },
  { id: "evidence", label: "Evidence", short: "Proof", kicker: "Vegas + global benchmarks" },
  { id: "build", label: "Build & Finance", short: "Build", kicker: "Method + prototype + deal" },
  { id: "fieldnotes", label: "Field Notes", short: "Notes", kicker: "People + history + sources" },
  { id: "paper", label: "Paper", short: "Paper", kicker: "The preprint, as a PDF" }
];

function getTabFromHash(): TabId {
  if (typeof window === "undefined") return "overview";
  const hash = window.location.hash.replace("#", "");
  const validTabs = TABS.map((t) => t.id);
  // Direct tab match
  if (validTabs.includes(hash as TabId)) return hash as TabId;
  // Section anchors that belong to specific tabs
  if (hash === "phuket" || hash === "bus-systems" || hash === "system-map") return "phuket";
  if (hash === "evidence" || hash === "comparative" || hash === "vegas-demand") return "evidence";
  if (hash === "build" || hash === "brief" || hash === "method" || hash === "try-system" || hash === "proof" || hash === "pain-map" || hash === "abcdef" || hash === "feasibility" || hash === "legal" || hash === "deal" || hash === "finance") return "build";
  if (hash === "fieldnotes" || hash === "history" || hash === "programme" || hash === "field-notes" || hash === "references" || hash === "toolkit-document") return "fieldnotes";
  return "overview";
}

export default function ToolkitHub() {
  const [activeTab, setActiveTab] = useState<TabId>(() => getTabFromHash());
  const [focusedTab, setFocusedTab] = useState<TabId | null>(null);
  // The Paper tab exists only once a paper has been built from the real
  // record and published beside the site: undefined while we ask, null when
  // there is none (no tab, not an empty one), the manifest when there is.
  const [paper, setPaper] = useState<PaperManifest | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadPaperManifest().then((m) => live && setPaper(m));
    return () => {
      live = false;
    };
  }, []);
  const paperReady = !!paper;
  const tabs = paperReady ? TABS : TABS.filter((t) => t.id !== "paper");
  const tabStop = focusedTab ?? (tabs.some((tab) => tab.id === activeTab) ? activeTab : "overview");
  // The sticky nav's real height, for anything that must sit just below it.
  const navRef = useRef<HTMLElement>(null);
  const [navH, setNavH] = useState(0);
  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setNavH(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shownTab = activeTab;

  useEffect(() => {
    document.documentElement.classList.add("toolkit-site-mode");
    document.body.classList.add("toolkit-site-mode");
    const oldTitle = document.title;
    document.title = "How to Build a Public Transit System · The Case of Phuket Smart Bus";
    return () => {
      document.documentElement.classList.remove("toolkit-site-mode");
      document.body.classList.remove("toolkit-site-mode");
      document.title = oldTitle;
    };
  }, []);

  useEffect(() => {
    const onHashChange = () => setActiveTab(getTabFromHash());
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("popstate", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("popstate", onHashChange);
    };
  }, []);

  useEffect(() => {
    const hash = window.location.hash.replace("#", "");
    if (!hash || hash === "overview") return;
    if (hash === activeTab) {
      const frame = requestAnimationFrame(() => window.scrollTo(0, 0));
      return () => cancelAnimationFrame(frame);
    }
    const frame = requestAnimationFrame(() => {
      document.getElementById(hash)?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTab]);

  function selectTab(tabId: TabId) {
    setActiveTab(tabId);
    if (typeof window !== "undefined") {
      window.history.pushState({}, "", `#${tabId}`);
      window.scrollTo(0, 0);
    }
  }

  function moveTabFocus(event: KeyboardEvent<HTMLElement>) {
    const index = tabs.findIndex((tab) => tab.id === tabStop);
    const last = tabs.length - 1;
    const movement: Record<string, number> = {
      ArrowLeft: index <= 0 ? last : index - 1,
      ArrowRight: index >= last ? 0 : index + 1,
      Home: 0,
      End: last
    };
    const next = movement[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.currentTarget.querySelector<HTMLButtonElement>(`#tab-${tabs[next]!.id}`)?.focus();
  }

  return (
    <div className="toolkit-site toolkit-hub" style={navH ? ({ "--hub-nav-h": `${navH}px` } as CSSProperties) : undefined}>
      {/* Skip-to-content for keyboard / screen-reader users */}
      <a
        className="hub-skip"
        href={`#panel-${shownTab}`}
        onClick={(e) => {
          // Move focus, not the hash: the hash names the tab, and a skip link
          // that rewrote it would send the reader back to Overview.
          e.preventDefault();
          document.getElementById(`panel-${shownTab}`)?.focus();
        }}
      >
        Skip to main content
      </a>

      {/* Top navigation — brand + tab bar */}
      <header className="hub-nav" role="banner" ref={navRef}>
        <div className="hub-nav__brand-row">
          <a className="hub-nav__brand" href="#overview" aria-label="Overview — How to Build a Public Transit System, the case of Phuket Smart Bus" onClick={(e) => { e.preventDefault(); selectTab("overview"); }}>
            <span className="hub-nav__hosts" aria-label="Hosted by depa, Smart City Thailand Office and the U.S. Department of Transportation">
              <img
                className="hub-nav__host-logo hub-nav__host-logo--depa"
                src={`${import.meta.env.BASE_URL}brand/depa.jpg`}
                alt="Digital Economy Promotion Agency (depa)"
                width={118}
                height={80}
              />
              <span className="hub-nav__hosts-rule" aria-hidden="true" />
              <img
                className="hub-nav__host-logo hub-nav__host-logo--sct"
                src={`${import.meta.env.BASE_URL}brand/smart-city-thailand.jpg`}
                alt="Smart City Thailand Office"
                width={80}
                height={80}
              />
              <span className="hub-nav__hosts-rule" aria-hidden="true" />
              <img
                className="hub-nav__host-logo hub-nav__host-logo--usdot"
                src={`${import.meta.env.BASE_URL}brand/usdot.svg`}
                alt="U.S. Department of Transportation"
                width={80}
                height={80}
              />
            </span>
            <div className="hub-nav__title-group">
              <strong>How to Build a Public Transit System</strong>
              <small>The Case of Phuket Smart Bus</small>
            </div>
          </a>
          <a className="hub-nav__live" href={BUS_URL}>Live system ↗</a>
        </div>
        <nav className="hub-tabs" role="tablist" aria-label="Research sections" onKeyDown={moveTabFocus}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null); }}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={shownTab === tab.id}
              aria-controls={`panel-${tab.id}`}
              tabIndex={tabStop === tab.id ? 0 : -1}
              className={`hub-tab ${shownTab === tab.id ? "is-active" : ""}`}
              onFocus={() => setFocusedTab(tab.id)}
              onClick={() => selectTab(tab.id)}
            >
              <span className="hub-tab__label">{tab.label}</span>
              <span className="hub-tab__short">{tab.short}</span>
            </button>
          ))}
        </nav>
      </header>

      {/* Active panel */}
      <main
        id={`panel-${shownTab}`}
        role="tabpanel"
        aria-labelledby={tabs.some((t) => t.id === shownTab) ? `tab-${shownTab}` : undefined}
        aria-busy={shownTab === "paper" && paper === undefined ? true : undefined}
        className="hub-panel"
        tabIndex={-1}
      >
        <TabContent tabId={shownTab} paper={paper} />
      </main>

      {/* Persistent live-system ticker (bottom-right) — keeps the research
          page tied to the actual running engine. */}
      <LiveSystemTicker />

      {/* Footer */}
      <footer className="hub-footer">
        <div className="hub-footer__inner">
          <p>
            <strong>The City Systems Toolkit</strong> · hosted by depa, Smart City Thailand Office and the U.S. Department of Transportation<br />
            With {PARTNERS.join(", ")}
          </p>
          <p>
            Research asks why. Building finds out.{" "}
            <a href={BUS_URL}>See what is already running <span>↗</span></a>
          </p>
        </div>
        <div className="hub-footer__legal">
          <VisitorPrivacyNotice />
        </div>
      </footer>
    </div>
  );
}

function TabContent({ tabId, paper }: { tabId: TabId; paper: PaperManifest | null | undefined }): ReactNode {
  const paperReady = !!paper;
  switch (tabId) {
    case "overview":
      return <OverviewTab paperReady={paperReady} />;
    case "phuket":
      return <PhuketTab />;
    case "evidence":
      return <EvidenceTab />;
    case "build":
      return <BuildTab />;
    case "fieldnotes":
      return <FieldNotesTab />;
    case "paper":
      return paper ? <PaperTab manifest={paper} /> : (
        <section className="hub-section">
          <h1>Research paper</h1>
          <p role="status">{paper === undefined ? "Checking for the published paper…" : "The paper is unavailable on this site."}</p>
          {paper === null && <a href="#overview">Return to the toolkit overview</a>}
        </section>
      );
    default:
      return <OverviewTab paperReady={paperReady} />;
  }
}

/* ── OVERVIEW ─────────────────────────────────────────────────────────── */
function OverviewTab({ paperReady }: { paperReady: boolean }) {
  return (
    <>
      <LandingPage />
      <DataProvenance />
      <CriticalReading />
      <section className="hub-section hub-section--intro">
        <div className="hub-section__intro-pad">
          <p className="tk-kicker">Start here · use the tabs above to go deeper</p>
          <h2>This is a research hub, not a slide deck.</h2>
          <p>
            The overview is the five-minute argument. {paperReady ? "Five" : "Four"} reading paths take it deeper: the island and its transport
            system; the evidence and comparisons; the method, prototype and deal;{paperReady ? " the people and sources behind the work; and the research paper, with its data." : " and the people and sources behind the work."} Every number traces back to a source or a calculation.
          </p>
        </div>
        <nav className={`hub-tab-nav${paperReady ? " hub-tab-nav--five" : ""}`} aria-label="Jump to section">
          <button onClick={() => window.location.hash = "phuket"}><span>01</span><strong>Phuket</strong><small>The island + bus systems</small></button>
          <button onClick={() => window.location.hash = "evidence"}><span>02</span><strong>Evidence</strong><small>Vegas + global benchmarks</small></button>
          <button onClick={() => window.location.hash = "build"}><span>03</span><strong>Build & Finance</strong><small>Method + prototype + deal</small></button>
          <button onClick={() => window.location.hash = "fieldnotes"}><span>04</span><strong>Field Notes</strong><small>People + history + sources</small></button>
          {paperReady && <button onClick={() => window.location.hash = "paper"}><span>05</span><strong>Paper</strong><small>The preprint, as a PDF</small></button>}
        </nav>
      </section>
    </>
  );
}

/* ── PHUKET ──────────────────────────────────────────────────────────── */
function PhuketTab() {
  return (
    <>
      <TravelerJourneySimulator />
      <PhuketContext />
      <PhuketBusSystems />
    </>
  );
}

/* ── COMPARATIVE ─────────────────────────────────────────────────────── */
function EvidenceTab() {
  return (
    <>
      <VegasDemandCase />
      <ComparativeResearch />
    </>
  );
}

/* ── METHOD ──────────────────────────────────────────────────────────── */
function BuildTab() {
  return (
    <>
      <PolicyConcessionSandbox />
      <section className="hub-section">
        <div className="hub-section__intro-pad">
          <p className="tk-kicker">Method · how findings become instruments</p>
          <h2>Observe → Frame → Trace → Build → Operate → Learn.</h2>
          <p>
            The toolkit's method is a loop, not a line. Each step produces evidence the next step uses. The
            sections below trace the full chain: from the pain map through personas, causal tests, the working
            system and the feasibility study.
          </p>
        </div>
      </section>
      <RejectedAlternatives />
      <DesignThinkingStudy />
      <AbcdefFramework />
      <TryLiveSystem busUrl={BUS_URL} />
      <FeasibilityStudy />
      <LegalFramework />
    </>
  );
}

/* ── HISTORY ─────────────────────────────────────────────────────────── */
function FieldNotesTab() {
  return (
    <>
      <FieldChronicle />
      <Glossary />
      <ReferencesTab />
    </>
  );
}
