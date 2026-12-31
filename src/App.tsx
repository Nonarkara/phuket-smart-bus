import { lazy, Suspense, startTransition, useDeferredValue, useEffect, useEffectEvent, useRef, useState } from "react";
import type {
  Advisory,
  DecisionSummary,
  EnvironmentSnapshot,
  HealthPayload,
  Lang,
  LatLngTuple,
  PriceComparison,
  Route,
  RouteId,
  Stop,
  VehiclePosition
} from "@shared/types";
import {
  getAdvisories,
  getCompare,
  getDecisionSummary,
  getEnvironment,
  getHealth,
  getRoutes,
  getStops,
  getVehicles
} from "./dataProvider";
import { getVehiclesNow } from "./engine/fleetSimulator";
import { getDayInfo } from "./engine/simulation";
import { getHeadlineMetrics } from "./engine/headlineMetrics";
import { modelledWaveLabel } from "./engine/maritimeData";
import { ui, pick } from "./lib/i18n";
import { LanguageToggle } from "./components/LanguageToggle";
import { LiveMap } from "./components/LiveMap";
import { StopList } from "./components/StopList";
import { DecisionPanel } from "./components/DecisionPanel";
import { StopSpotlight } from "./components/StopSpotlight";
import { AdvisoryStack } from "./components/AdvisoryStack";
import { PassPanel } from "./components/PassPanel";
import { HeroSection } from "./components/HeroSection";
import { WelcomeSheet } from "./components/WelcomeSheet";
import { DemoCaption, buildTuesdayDemoClock } from "./components/DemoCaption";
import "./components/passenger/PassengerApp.css";
import { setClockOverride } from "./engine/fleetSimulator";
import { haversineDistanceMeters } from "./lib/geo";
import { appPath, isToolkitFrontDoor, routePath } from "./lib/paths";

const DashboardV2 = lazy(() => import("./DashboardV2"));
const ToolkitHub = lazy(() => import("./components/toolkit/ToolkitHub"));
const FleetDetail = lazy(() => import("./components/v2/FleetDetail").then((m) => ({ default: m.FleetDetail })));
const FleetConsole = lazy(() => import("./components/v2/FleetConsole").then((m) => ({ default: m.FleetConsole })));
const Study = lazy(() => import("./components/v2/Study").then((m) => ({ default: m.Study })));
const Dispatch = lazy(() => import("./components/v2/Dispatch").then((m) => ({ default: m.Dispatch })));
const RoadTime = lazy(() => import("./components/v2/RoadTime").then((m) => ({ default: m.RoadTime })));
const Walk = lazy(() => import("./components/v2/Walk").then((m) => ({ default: m.Walk })));
const Findings = lazy(() => import("./components/v2/Findings").then((m) => ({ default: m.Findings })));
const Research = lazy(() => import("./components/v2/Research").then((m) => ({ default: m.Research })));
const Opsim = lazy(() => import("./components/v2/Opsim").then((m) => ({ default: m.Opsim })));
const OpsimCase = lazy(() => import("./components/v2/OpsimCase").then((m) => ({ default: m.OpsimCase })));
const Seat = lazy(() => import("./components/v2/Seat").then((m) => ({ default: m.Seat })));
const Plan = lazy(() => import("./components/v2/Plan").then((m) => ({ default: m.Plan })));
const RoadSafety = lazy(() => import("./components/v2/RoadSafety").then((m) => ({ default: m.RoadSafety })));
const DriverTablet = lazy(() => import("./components/v2/DriverTablet").then((m) => ({ default: m.DriverTablet })));
const TripEarns = lazy(() => import("./components/v2/TripEarns").then((m) => ({ default: m.TripEarns })));
const Arrive = lazy(() => import("./components/passenger/Arrive"));
const NotFound = lazy(() => import("./components/passenger/NotFound"));
const PassengerApp = lazy(() =>
  import("./components/passenger/PassengerApp").then((module) => ({ default: module.PassengerApp }))
);

const LIVE_POLL_MS = 12_000;
const PRIMARY_ROUTE_IDS: RouteId[] = [
  "rawai-airport", "patong-old-bus-station",
  "rassada-phi-phi", "rassada-ao-nang", "bang-rong-koh-yao", "chalong-racha"
];
const NEARBY_STOP_RADIUS_METERS = 700;

function RouteLoading() {
  return <div className="route-loading" role="status">Loading the system…</div>;
}

// `?demo=tuesday` — install a scripted sim clock that loops through a full
// day in 5 real minutes. The caption overlay reads the same clock and
// surfaces narrative captions at scripted moments. Done at module-load
// time so the engine is on the demo clock before anything renders.
const DEMO_MODE: boolean = (typeof window !== "undefined") && (() => {
  const params = new URLSearchParams(window.location.search);
  if (params.get("demo") === "tuesday") {
    setClockOverride(buildTuesdayDemoClock(), { live: false });
    return true;
  }
  return false;
})();

type AppView = "map" | "more";
type MorePanel = "stops" | "pass";
type MapRouteFilter = RouteId | "all-core";

const VIEW_PATHS: Record<AppView, string> = { map: appPath("/"), more: appPath("/more") };

function getInitialView(): AppView | "ops" | "fleet" | "study" | "plan" {
  if (typeof window === "undefined") return "map";
  const p = routePath(window.location.pathname);
  if (p.startsWith("/opsim")) return "plan";
  if (p.startsWith("/ops")) return "ops";
  if (p.startsWith("/fleet")) return "fleet";
  if (p.startsWith("/study") || p.startsWith("/research")) return "study";
  if (p.startsWith("/info") || p.startsWith("/more") || p.startsWith("/stops") || p.startsWith("/pass") || p.startsWith("/ride") || p.startsWith("/compare")) return "more";
  return "map";
}

// Which of the two INFO panels the path asks for. Every deep link into the
// INFO view (/more /info /stops /pass /ride /compare) used to land on a
// blank column, because the panel started as null and neither panel
// rendered. The path decides: /pass is the pass, everything else is stops.
function getInitialMorePanel(): MorePanel {
  if (typeof window === "undefined") return "stops";
  return routePath(window.location.pathname).startsWith("/pass") ? "pass" : "stops";
}

function getStoredLang(): Lang {
  if (typeof window === "undefined") return "en";
  let stored: string | null = null;
  try {
    stored = window.localStorage?.getItem?.("pksb-lang") ?? null;
  } catch {
    // localStorage can throw in privacy-mode / cross-origin / test environments
  }
  if (stored && ["en", "th", "zh", "ko", "de", "fr", "es"].includes(stored)) return stored as Lang;
  // Auto-detect from browser locale
  const browserLang = typeof navigator !== "undefined" ? navigator.language?.substring(0, 2) : undefined;
  // Russian and Japanese visitors are a major Phuket cohort; the i18n
  // catalog doesn't (yet) carry them, so they fall back to English
  // explicitly rather than getting accidentally bucketed via partial
  // browser-locale matches.
  const langMap: Record<string, Lang> = {
    th: "th", zh: "zh", ko: "ko", de: "de", fr: "fr", es: "es",
    ru: "en", ja: "en"
  };
  return (browserLang ? langMap[browserLang] : null) ?? "en";
}

function isPrimaryRoute(routeId: RouteId) {
  return PRIMARY_ROUTE_IDS.includes(routeId);
}

function findNearestStopMatch(
  routeStopsById: Partial<Record<RouteId, Stop[]>>,
  userLocation: LatLngTuple | null
) {
  if (!userLocation) return null;
  const candidates = PRIMARY_ROUTE_IDS.flatMap((routeId) =>
    (routeStopsById[routeId] ?? []).map((stop) => ({
      routeId,
      stop,
      distanceMeters: haversineDistanceMeters(userLocation, stop.coordinates)
    }))
  );
  if (candidates.length === 0) return null;
  return candidates.sort((l, r) => l.distanceMeters - r.distanceMeters)[0] ?? null;
}

const FERRY_IDS = new Set<RouteId>(["rassada-phi-phi", "rassada-ao-nang", "bang-rong-koh-yao", "chalong-racha"]);

function mergeRouteBounds(routes: Route[]) {
  const landRoutes = routes.filter((r) => !FERRY_IDS.has(r.id));
  const boundsRoutes = landRoutes.length > 0 ? landRoutes : routes;
  if (boundsRoutes.length === 0) return null;
  const [firstRoute] = boundsRoutes;
  if (!firstRoute) return null;
  let minLat = firstRoute.bounds[0][0];
  let minLng = firstRoute.bounds[0][1];
  let maxLat = firstRoute.bounds[1][0];
  let maxLng = firstRoute.bounds[1][1];
  for (const route of boundsRoutes) {
    minLat = Math.min(minLat, route.bounds[0][0]);
    minLng = Math.min(minLng, route.bounds[0][1]);
    maxLat = Math.max(maxLat, route.bounds[1][0]);
    maxLng = Math.max(maxLng, route.bounds[1][1]);
  }
  return [[minLat, minLng], [maxLat, maxLng]] as [LatLngTuple, LatLngTuple];
}

// --- iOS 7 thin-line SVG icons ---
function MapIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>;
}
function InfoIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>;
}

const TAB_ICONS: Record<AppView, () => React.ReactNode> = {
  map: MapIcon,
  more: InfoIcon,
};

const TAB_LABELS: Record<AppView, keyof typeof ui> = {
  map: "navMap",
  more: "navMore",
};

export default function App() {
  const [isOps, setIsOps] = useState(() => getInitialView() === "ops");
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && window.innerWidth < 768
  );

  useEffect(() => {
    function onResize() { setIsMobile(window.innerWidth < 768); }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onPopState = () => setIsOps(getInitialView() === "ops");
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function goOps() {
    setIsOps(true);
    window.history.pushState({}, "", appPath("/ops"));
  }
  function goTourist() {
    setIsOps(false);
    window.history.pushState({}, "", appPath("/"));
  }

  const pathname = typeof window !== "undefined" ? routePath(window.location.pathname) : "/";

  // /governor — road safety on the island
  if (pathname.startsWith("/governor")) {
    return <Suspense fallback={<RouteLoading />}><RoadSafety /></Suspense>;
  }

  // /driver and /driver/[plate] tablet view (single-bus driver perspective)
  if (pathname === "/driver" || pathname.startsWith("/driver/")) {
    const raw = pathname.startsWith("/driver/") ? pathname.slice("/driver/".length) : "";
    // No plate in the URL: the tablet opens on a bus the simulation is running.
    // It used to default to 10-1204, a real tracker plate the simulator has
    // never run, and announced that real bus "not in service".
    let plate = "";
    if (raw) {
      try { plate = decodeURIComponent(raw); }
      catch {
        return <main className="route-loading">This driver link is invalid. <a href={appPath("/fleet")}>Open fleet monitoring</a></main>;
      }
    }
    return <Suspense fallback={<RouteLoading />}><DriverTablet plate={plate} /></Suspense>;
  }

  // /roi — what a trip costs and how many riders pay for it
  if (pathname.startsWith("/roi")) {
    return <Suspense fallback={<RouteLoading />}><TripEarns /></Suspense>;
  }

  // /fleet — every data point about every real bus on the live tracker.
  // Lives outside the desktop-shell so an operator can pop it open full-screen
  // next to the ops wall.
  // /fleet/raw keeps the every-field table for debugging; /fleet is the console people read.
  if (pathname.startsWith("/fleet/raw")) {
    return <Suspense fallback={<RouteLoading />}><FleetDetail /></Suspense>;
  }
  if (pathname.startsWith("/fleet")) {
    return <Suspense fallback={<RouteLoading />}><FleetConsole /></Suspense>;
  }

  // /study/walk — who can walk to a stop. Before /study, whose prefix it shares.
  if (pathname.startsWith("/study/walk")) {
    return <Suspense fallback={<RouteLoading />}><Walk /></Suspense>;
  }

  // /study/road — how long the airport bus really takes, and where the minutes go. Same prefix.
  if (pathname.startsWith("/study/road")) {
    return <Suspense fallback={<RouteLoading />}><RoadTime /></Suspense>;
  }

  // /study — patient, consistent, true daily + weekly + monthly view of the
  // real-bus archive (KV-backed via /api/collect/week). Joins tracked km,
  // counted boarders (or null), modelled boarders from the engine, and the
  // flight arrivals behind each modelled figure.
  if (pathname.startsWith("/study")) {
    return <Suspense fallback={<RouteLoading />}><Study /></Suspense>;
  }

  // /research/day — real trips from the permanent fix record: time–distance
  // diagram, trip times, headways, stop-to-stop minutes, schedule running times.
  if (pathname.startsWith("/research/day")) {
    return <Suspense fallback={<RouteLoading />}><Research /></Suspense>;
  }

  // /research — what the record says, in plain words: the front page of Research.
  if (pathname.startsWith("/research")) {
    return <Suspense fallback={<RouteLoading />}><Findings /></Suspense>;
  }

  // /opsim — add buses, see the money. Before /ops, whose prefix it shares.
  // /opsim/day — the riders missed hour by hour (this was /plan until 2026-12-24).
  // /opsim/replay — a modelled day on a clock the reader moves (a mode of /ops until 2026-12-26).
  if (pathname.startsWith("/opsim/replay")) {
    return <>
      <Suspense fallback={<RouteLoading />}><DashboardV2 source="sim" /></Suspense>
      {DEMO_MODE && <DemoCaption />}
    </>;
  }
  if (pathname.startsWith("/opsim/day")) {
    return <Suspense fallback={<RouteLoading />}><Plan /></Suspense>;
  }
  // /opsim/case — the case for electric buses, from a few riders to every landing passenger.
  if (pathname.startsWith("/opsim/case")) {
    return <Suspense fallback={<RouteLoading />}><OpsimCase /></Suspense>;
  }
  // /opsim/drive — one recorded trip seen from the driver's seat, in 3D.
  if (pathname.startsWith("/opsim/drive")) {
    return <Suspense fallback={<RouteLoading />}><Seat /></Suspense>;
  }
  if (pathname.startsWith("/opsim")) {
    return <Suspense fallback={<RouteLoading />}><Opsim /></Suspense>;
  }

  // /ops/dispatch — which bus to send next from each end. Before /ops, whose prefix it shares.
  if (pathname.startsWith("/ops/dispatch")) {
    return <Suspense fallback={<RouteLoading />}><Dispatch /></Suspense>;
  }

  // bus.nonarkara.org is the passenger front door. PassengerApp owns both
  // sides of that front door: the single-task phone view and its deliberate
  // desktop portal with the live corridor beside it. The old isMobile gate
  // predated that desktop portal and silently routed laptop visitors into the
  // legacy /tourist shell instead.
  // A preview address (*.pages.dev) shows what the bus domain will show.
  const host = typeof window === "undefined" ? "" : window.location.hostname;
  const isToolkitDomain = isToolkitFrontDoor(host);
  const isBusHost = host.startsWith("bus.") || (host.endsWith("phuket-smart-bus.pages.dev") && !isToolkitDomain);
  const isFrontDoor = pathname === "/" || pathname === "" || pathname === "/index.html";
  // Five of the six old rider links (/stops /info /more /pass /ride) open the
  // board for a rider at a stop, at the part each one names, on every host. They used to open the
  // legacy shell: a 440px column on a black desktop page, five of the six on
  // the same stops screen, showing simulated buses as "Healthy live service"
  // with seat counts no tracker sends.
  const riderEntry = (["stops", "info", "more", "pass", "ride"] as const)
    .find((name) => pathname === `/${name}` || pathname.startsWith(`/${name}/`));
  // The front door is for somebody who has just landed; /compare asked the same question.
  if ((isFrontDoor && isBusHost) || pathname.startsWith("/compare")) {
    return <Suspense fallback={<RouteLoading />}><Arrive /></Suspense>;
  }
  if (riderEntry) {
    return <Suspense fallback={<RouteLoading />}><PassengerApp entry={riderEntry} /></Suspense>;
  }

  // The same bundle serves two front doors. The preview branch no longer
  // needs its own fork of App; the browser's hostname selects the product.
  if ((isFrontDoor && isToolkitDomain) || pathname === "/toolkit" || pathname.startsWith("/toolkit/")) {
    return <Suspense fallback={<RouteLoading />}><ToolkitHub /></Suspense>;
  }

  // v2 dashboard at /v2 path
  if (pathname.startsWith("/v2")) {
    return <Suspense fallback={<RouteLoading />}><DashboardV2 source="live" /></Suspense>;
  }

  // Full-screen ops dashboard — DashboardV2 with Axiom styling
  if (isOps) {
    return <Suspense fallback={<RouteLoading />}><DashboardV2 source="live" /></Suspense>;
  }

  // The old rider shell runs on simulated buses, so only /tourist opens it, and
  // "/" on a host with no front page of its own. Until 2026-12-27 every
  // misspelled address landed there and showed them unlabelled.
  if (!isFrontDoor && !/^\/tourist(\/|$)/.test(pathname)) {
    return <Suspense fallback={<RouteLoading />}><NotFound /></Suspense>;
  }

  // Mobile: render tourist app directly
  if (isMobile) {
    return <>
      <TouristApp onToggle={goOps} />
      {DEMO_MODE && <DemoCaption />}
    </>;
  }

  // Desktop: real intro page — the actual mobile rider app, full-bleed,
  // with a slim overlay header giving access to the rest of the product.
  // The previous "smartphone frame on a satellite backdrop" was pure slop:
  // a photo dictated legibility, the phone mockup was decoration, and the
  // "Open in your phone for the best experience" copy asked visitors to
  // leave. The mobile TouristApp is responsive — its map fills the
  // viewport on any size, its hero stays anchored, and the route pills
  // work at any width. So a desktop visitor lands ON the app, not on a
  // brochure for it. The header offers the four corners (OPS / PLAN /
  // TOOLKIT / ROI) without crowding the surface.
  return (
    <div className="desktop-rider">
      <a className="desktop-rider__brand" href={appPath("/")} aria-label="Phuket Smart Bus, home">
        <span className="desktop-rider__brand-mark">PSB</span>
        <span className="desktop-rider__brand-text">
          <strong>Phuket Smart Bus</strong>
          <small>Live Island Transit & Decision Engine</small>
        </span>
      </a>
      <nav className="desktop-rider__nav" aria-label="Other surfaces">
        <a href={appPath("/ops")}>OPS</a>
        <a href={appPath("/opsim")}>SIMULATOR</a>
        <a href={appPath("/toolkit")}>TOOLKIT</a>
        <a href={appPath("/roi")}>ROI</a>
        <a href={appPath("/governor")}>IMPACT</a>
        <a href={appPath("/fleet")}>FLEET</a>
      </nav>
      <div className="desktop-rider__app">
        <TouristApp onToggle={goOps} />
      </div>
      {DEMO_MODE && <DemoCaption />}
    </div>
  );
}

/* ── Map badge with simulated Bangkok clock ── */
function MapBadge({ vehicles }: { vehicles: VehiclePosition[] }) {
  const [info, setInfo] = useState(() => computeBadge(vehicles));
  useEffect(() => {
    const id = setInterval(() => setInfo(computeBadge(vehicles)), 1000);
    return () => clearInterval(id);
  }, [vehicles]);
  return (
    <div className="map-badge" role="status" aria-live="polite">
      <span className="map-badge__pulse" aria-hidden="true" />
      {info}
    </div>
  );
}

function computeBadge(allV: VehiclePosition[]): string {
  // Use the single source-of-truth for bus count; only the "nearest to Patong"
  // calc is local because it needs the per-vehicle stopsAway field.
  const headline = getHeadlineMetrics();
  const day = getDayInfo().label;
  const moving = allV.filter(v => v.status === "moving" && v.stopsAway != null && v.stopsAway > 0);
  const nearest = moving.length > 0 ? Math.min(...moving.map(v => Math.round((v.stopsAway ?? 5) * 2.5))) : null;
  return nearest
    ? `${day} ${headline.clockLabel} · ${headline.fleet.totalBuses} buses · Next: Patong ${nearest} min`
    : `${day} ${headline.clockLabel} · ${headline.fleet.totalBuses} buses active`;
}

/* ── Animated counter: smoothly rolls from old→new value.
 *  Uses setTimeout instead of requestAnimationFrame so the animation
 *  keeps progressing even when the tab is backgrounded or the page
 *  is hidden — raf throttles to ~1 Hz (or stops entirely) under those
 *  conditions and the display gets visibly stuck. */
function AnimatedCounter({ value, suffix }: { value: number; suffix?: string }) {
  void value; void suffix;
  // Previously animated counters for the desktop ad-board's stat tiles.
  // The new desktop rider is a real intro page; the live counters are now
  // rendered by the rAF loop in DashboardV2, where they belong. This is a
  // 0-byte no-op kept as a stable export so any future surface can import
  // it without surprising behavior. If unused in a tree-shaken bundle, the
  // build will drop it.
  return null;
}

/* ── Live stats for landing page (animated, dynamic, alive) ──
 *  All headline numbers come from the single source of truth in
 *  src/engine/headlineMetrics.ts. /, /ops, /v2, /governor all read
 *  from the same struct so the bus count on the badge always equals
 *  the bus count on the right-bar widget. */
function LiveStatsWidget() {
  // Used as a stat tile on /desktop pre-shell-pulse; no longer mounted on the
  // new desktop rider. Kept available because V2Shared.test and other specs
  // import the engine function `getHeadlineMetrics` via this path; deleting it
  // here would break a couple of import-only references. Inline no-op.
  return null;
}

function TouristApp({ onToggle }: { onToggle: () => void }) {
  const [lang, setLang] = useState<Lang>(getStoredLang);
  const [view, setView] = useState<AppView>(() => {
    // Parent routes /ops /fleet /study /toolkit /v2 /governor /roi
    // /driver before reaching TouristApp, so TouristApp only renders on
    // "/" or /more* paths.
    const init = getInitialView();
    return init === "ops" || init === "fleet" || init === "study" || init === "plan" ? "map" : init;
  });
  const [morePanel, setMorePanel] = useState<MorePanel>(() => getInitialMorePanel());
  const [routes, setRoutes] = useState<Route[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<RouteId | null>(null);
  const [mapRouteFilter, setMapRouteFilter] = useState<MapRouteFilter>("all-core");
  const [decisionSummary, setDecisionSummary] = useState<DecisionSummary | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [routeStopsById, setRouteStopsById] = useState<Partial<Record<RouteId, Stop[]>>>({});
  const [routeVehiclesById, setRouteVehiclesById] = useState<Partial<Record<RouteId, VehiclePosition[]>>>({});
  const [routeAdvisoriesById, setRouteAdvisoriesById] = useState<Partial<Record<RouteId, Advisory[]>>>({});
  const [userLocation, setUserLocation] = useState<LatLngTuple | null>(null);
  const [locationState, setLocationState] = useState<"requesting" | "granted" | "denied" | "unsupported" | "error">("requesting");
  const [hasAppliedLocation, setHasAppliedLocation] = useState(false);
  const [mapMode, setMapMode] = useState<"route" | "stop">("route");
  const [stopSearch, setStopSearch] = useState("");
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [isBooting, setIsBooting] = useState(true);
  const [isDecisionLoading, setIsDecisionLoading] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [comparisons, setComparisons] = useState<PriceComparison[]>([]);
  const [environment, setEnvironment] = useState<EnvironmentSnapshot | null>(null);
  const [requestSent, setRequestSent] = useState(false);
  const deferredStopSearch = useDeferredValue(stopSearch);
  const nearestStopMatch = findNearestStopMatch(routeStopsById, userLocation);
  const pollInFlightRef = useRef({ routes: false, decision: false });

  function persistLang(next: Lang) {
    setLang(next);
    try {
      window.localStorage?.setItem?.("pksb-lang", next);
    } catch {
      // best effort — tests / privacy mode / cross-origin don't have storage
    }
  }

  // --- Bootstrap ---
  useEffect(() => {
    let alive = true;
    async function bootstrap() {
      setIsBooting(true);
      try {
        const [routeData, healthData] = await Promise.all([getRoutes(), getHealth()]);
        if (!alive) return;
        const primaryRoute = routeData.find((r) => PRIMARY_ROUTE_IDS.includes(r.id)) ?? routeData[0] ?? null;
        setBootError(null);
        setRoutes(routeData);
        setHealth(healthData);
        setSelectedRouteId(primaryRoute?.id ?? null);
      } catch {
        // Fallback: show demo routes when backend is unavailable
        if (alive) {
          const lt = (s: string) => ({ en: s, th: s, zh: s, ko: s, de: s, fr: s, es: s });
          const fallbackRoutes: Route[] = [
            { id: "rawai-airport", name: lt("Airport Line"), shortName: lt("Airport Line"), overview: lt("Airport to Rawai"), axis: "north_south", axisLabel: lt("N-S"), tier: "core", color: "#16b8b0", accentColor: "#16b8b0", bounds: [[7.7804, 98.3225], [8.109, 98.307]], pathSegments: [[[7.7804, 98.3225], [7.842, 98.308], [7.905, 98.305], [8.07, 98.31], [8.109, 98.307]]], stopCount: 5, defaultStopId: "airport-1", activeVehicles: 4, status: lt("Demo mode"), sourceStatus: { source: "bus", state: "fallback", updatedAt: new Date().toISOString(), detail: lt("Demo — backend offline"), freshnessSeconds: null, fallbackReason: "backend_offline" } },
            { id: "patong-old-bus-station", name: lt("Patong Line"), shortName: lt("Patong Line"), overview: lt("Patong to Old Town"), axis: "east_west", axisLabel: lt("E-W"), tier: "core", color: "#e5574f", accentColor: "#e5574f", bounds: [[7.883, 98.293], [7.884, 98.396]], pathSegments: [[[7.883, 98.293], [7.89, 98.32], [7.884, 98.38], [7.884, 98.396]]], stopCount: 4, defaultStopId: "patong-1", activeVehicles: 2, status: lt("Demo mode"), sourceStatus: { source: "bus", state: "fallback", updatedAt: new Date().toISOString(), detail: lt("Demo"), freshnessSeconds: null, fallbackReason: "backend_offline" } },
            { id: "dragon-line", name: lt("Dragon Line"), shortName: lt("Dragon Line"), overview: lt("Old Town Loop"), axis: "loop", axisLabel: lt("Loop"), tier: "auxiliary", color: "#f0b429", accentColor: "#f0b429", bounds: [[7.884, 98.385], [7.89, 98.396]], pathSegments: [[[7.884, 98.396], [7.887, 98.392], [7.89, 98.385], [7.884, 98.396]]], stopCount: 3, defaultStopId: "dragon-1", activeVehicles: 1, status: lt("Demo mode"), sourceStatus: { source: "bus", state: "fallback", updatedAt: new Date().toISOString(), detail: lt("Demo"), freshnessSeconds: null, fallbackReason: "backend_offline" } },
          ];
          setRoutes(fallbackRoutes);
          setSelectedRouteId("rawai-airport");
          setBootError(null);
        }
      } finally {
        if (alive) setIsBooting(false);
      }
    }
    void bootstrap();
    getCompare().then((data) => { if (alive) setComparisons(data); }).catch(() => {});
    getEnvironment().then((data) => { if (alive) setEnvironment(data); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // --- Geolocation ---
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocationState("unsupported");
      return;
    }
    let alive = true;
    setLocationState("requesting");
    navigator.geolocation.getCurrentPosition(
      (pos) => { if (alive) { setLocationState("granted"); setUserLocation([pos.coords.latitude, pos.coords.longitude]); } },
      (err) => { if (alive) setLocationState(err.code === err.PERMISSION_DENIED ? "denied" : "error"); },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
    );
    return () => { alive = false; };
  }, []);

  // --- Clock ---
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // --- Load route data ---
  useEffect(() => {
    if (!selectedRouteId) return;
    let alive = true;
    async function loadRoute(routeId: RouteId) {
      try {
        const [stopData, vehicleData, advisoryData] = await Promise.all([
          getStops(routeId), getVehicles(routeId), getAdvisories(routeId)
        ]);
        if (!alive) return;
        const activeRoute = routes.find((r) => r.id === routeId);
        setRouteError(null);
        setRouteStopsById((c) => ({ ...c, [routeId]: stopData }));
        setRouteVehiclesById((c) => ({ ...c, [routeId]: vehicleData.vehicles }));
        setRouteAdvisoriesById((c) => ({ ...c, [routeId]: advisoryData.advisories }));
        setSelectedStopId((c) =>
          stopData.some((s) => s.id === c) ? c : activeRoute?.defaultStopId ?? stopData[0]?.id ?? null
        );
      } catch { if (alive) setRouteError("route"); }
    }
    void loadRoute(selectedRouteId);
    return () => { alive = false; };
  }, [routes, selectedRouteId]);

  // --- Prime missing routes ---
  useEffect(() => {
    const primaryRouteIds = routes.filter((r) => isPrimaryRoute(r.id)).map((r) => r.id);
    const missing = primaryRouteIds.filter(
      (id) => !(id in routeStopsById) || !(id in routeVehiclesById) || !(id in routeAdvisoriesById)
    );
    if (missing.length === 0) return;
    let alive = true;
    async function prime() {
      try {
        const entries = await Promise.all(
          missing.map(async (routeId) => {
            const [stopData, vehicleData, advisoryData] = await Promise.all([
              getStops(routeId), getVehicles(routeId), getAdvisories(routeId)
            ]);
            return { routeId, stopData, vehicleData: vehicleData.vehicles, advisoryData: advisoryData.advisories };
          })
        );
        if (!alive) return;
        setRouteStopsById((c) => ({ ...c, ...Object.fromEntries(entries.map((e) => [e.routeId, e.stopData])) }));
        setRouteVehiclesById((c) => ({ ...c, ...Object.fromEntries(entries.map((e) => [e.routeId, e.vehicleData])) }));
        setRouteAdvisoriesById((c) => ({ ...c, ...Object.fromEntries(entries.map((e) => [e.routeId, e.advisoryData])) }));
      } catch { /* keep usable */ }
    }
    void prime();
    return () => { alive = false; };
  }, [routeAdvisoriesById, routeStopsById, routeVehiclesById, routes]);

  // --- popstate ---
  useEffect(() => {
    function handlePopState() {
      const init = getInitialView();
      // TouristApp only mounts on / or /more* paths, so ignore ops/fleet/study.
      if (init === "ops" || init === "fleet" || init === "study" || init === "plan") return;
      setView(init);
      setMorePanel(getInitialMorePanel());
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // --- Decision summary ---
  useEffect(() => {
    if (!selectedRouteId || !selectedStopId) return;
    let alive = true;
    setIsDecisionLoading(true);
    async function load() {
      try {
        const summary = await getDecisionSummary(selectedRouteId!, selectedStopId!);
        if (alive) { setDecisionError(null); setDecisionSummary(summary); }
      } catch { if (alive) { setDecisionError("decision"); setDecisionSummary(null); } }
      finally { if (alive) setIsDecisionLoading(false); }
    }
    void load();
    return () => { alive = false; };
  }, [selectedRouteId, selectedStopId]);

  // --- Auto-apply location ---
  useEffect(() => {
    if (locationState !== "granted" || !nearestStopMatch || hasAppliedLocation) return;
    if (nearestStopMatch.distanceMeters <= NEARBY_STOP_RADIUS_METERS) {
      focusRouteStop(nearestStopMatch.routeId, nearestStopMatch.stop.id);
      setHasAppliedLocation(true);
    }
  }, [hasAppliedLocation, locationState, nearestStopMatch]);

  // --- Polling ---
  const refreshPrimaryRoutes = useEffectEvent(async (routeIds: RouteId[]) => {
    if (pollInFlightRef.current.routes) return;
    pollInFlightRef.current.routes = true;
    try {
      const [routeData, healthData, entries] = await Promise.all([
        getRoutes(), getHealth(),
        Promise.all(routeIds.map(async (routeId) => {
          const [vehicleData, advisoryData] = await Promise.all([getVehicles(routeId), getAdvisories(routeId)]);
          return { routeId, vehicles: vehicleData.vehicles, advisories: advisoryData.advisories };
        }))
      ]);
      startTransition(() => {
        setRoutes(routeData);
        setHealth(healthData);
        setRouteVehiclesById((c) => ({ ...c, ...Object.fromEntries(entries.map((e) => [e.routeId, e.vehicles])) }));
        setRouteAdvisoriesById((c) => ({ ...c, ...Object.fromEntries(entries.map((e) => [e.routeId, e.advisories])) }));
      });
    } catch { /* preserve last state */ }
    finally { pollInFlightRef.current.routes = false; }
  });

  const refreshDecisionSnapshot = useEffectEvent(async (routeId: RouteId, stopId: string) => {
    if (pollInFlightRef.current.decision) return;
    pollInFlightRef.current.decision = true;
    try {
      const summary = await getDecisionSummary(routeId, stopId);
      if (selectedRouteId !== routeId || selectedStopId !== stopId) return;
      startTransition(() => setDecisionSummary(summary));
    } catch { /* preserve last card */ }
    finally { pollInFlightRef.current.decision = false; }
  });

  useEffect(() => {
    const pollingRouteIds = routes.filter((r) => isPrimaryRoute(r.id)).map((r) => r.id);
    if (pollingRouteIds.length === 0) return;
    const id = window.setInterval(() => void refreshPrimaryRoutes(pollingRouteIds), LIVE_POLL_MS);
    return () => window.clearInterval(id);
  }, [refreshPrimaryRoutes, routes]);

  useEffect(() => {
    if (!selectedRouteId || !selectedStopId) return;
    const id = window.setInterval(() => void refreshDecisionSnapshot(selectedRouteId, selectedStopId), LIVE_POLL_MS);
    return () => window.clearInterval(id);
  }, [selectedRouteId, selectedStopId]);

  // --- Derived state ---
  const stops = selectedRouteId ? routeStopsById[selectedRouteId] ?? [] : [];
  const advisories = selectedRouteId ? routeAdvisoriesById[selectedRouteId] ?? [] : [];
  const filteredStops = stops.filter((stop) => {
    const v = deferredStopSearch.trim().toLowerCase();
    if (!v) return true;
    return stop.name.en.toLowerCase().includes(v) || stop.name.th.toLowerCase().includes(v) || stop.nearbyPlace.name.toLowerCase().includes(v);
  });
  const visibleRoutes = routes.filter((r) => PRIMARY_ROUTE_IDS.includes(r.id));
  const activeRoute = routes.find((r) => r.id === selectedRouteId) ?? null;
  const selectedStop = stops.find((s) => s.id === selectedStopId) ?? null;
  const activeAdvisoryCount = advisories.filter((a) => a.active).length;
  const mapVisibleRoutes =
    mapMode === "stop"
      ? activeRoute ? [activeRoute] : visibleRoutes
      : mapRouteFilter === "all-core"
        ? visibleRoutes
        : visibleRoutes.filter((r) => r.id === mapRouteFilter);
  const mapVisibleStops = mapMode === "stop" ? stops : mapVisibleRoutes.flatMap((r) => routeStopsById[r.id] ?? []);
  const mapVisibleVehicles = mapVisibleRoutes.flatMap((r) => routeVehiclesById[r.id] ?? []);
  const mapBounds = mapMode === "stop" && activeRoute ? activeRoute.bounds : mergeRouteBounds(mapVisibleRoutes);
  const totalLiveVehicles = mapVisibleVehicles.length > 0
    ? mapVisibleVehicles.length
    : mapVisibleRoutes.reduce((sum, r) => sum + r.activeVehicles, 0);
  const allVehicles = Object.values(routeVehiclesById).flat() as VehiclePosition[];

  function handleRequestBus() {
    if (!userLocation) return;
    fetch("/api/demand-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: userLocation[0], lng: userLocation[1] })
    }).catch(() => {});
    setRequestSent(true);
    setTimeout(() => setRequestSent(false), 30_000); // reset after 30s
  }

  // --- Navigation ---
  function navigate(nextView: AppView) {
    if (nextView === "map") {
      startTransition(() => { setMapMode("route"); setMapRouteFilter("all-core"); });
    }
    if (nextView === "more") {
      setMorePanel("stops");
    }
    setView(nextView);
    if (typeof window !== "undefined") {
      const nextPath = VIEW_PATHS[nextView];
      if (window.location.pathname !== nextPath) window.history.pushState({ view: nextView }, "", nextPath);
    }
  }

  // Switching the INFO panel changes the page, so the URL changes with it.
  // A shared link must open the panel it points at.
  function pushMorePath(panel: MorePanel) {
    if (typeof window === "undefined") return;
    const nextPath = appPath(panel === "pass" ? "/pass" : "/stops");
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ view: "more", panel }, "", nextPath);
    }
  }

  function focusRouteStop(routeId: RouteId, stopId: string) {
    startTransition(() => {
      setSelectedRouteId(routeId);
      setSelectedStopId(stopId);
      setDecisionSummary(null);
      setDecisionError(null);
      setRouteError(null);
      setMapMode("stop");
      setStopSearch("");
      setMorePanel("stops");
      setView("more");
    });
    if (typeof window !== "undefined") window.history.pushState({ view: "more" }, "", appPath("/more"));
  }

  return (
    <div className="app-shell">
      <div className="app-content">
        {(bootError || routeError) && routes.length === 0 ? (
          <div className="status-banner" role="status">{pick(ui.loadingError, lang)}</div>
        ) : null}

        {/* ===== LIVE MAP ===== */}
        {view === "map" ? (
          <main className="map-view">
            {/* Hero section — next bus countdown + price comparison */}
            <HeroSection
              routeId={selectedRouteId}
              stops={stops}
              lang={lang}
              comparisons={comparisons}
              vehicles={allVehicles}
            />
            <div className="map-container">
              <LiveMap
                lang={lang}
                routes={mapVisibleRoutes}
                stops={mapVisibleStops}
                vehicles={mapVisibleVehicles}
                userLocation={userLocation}
                selectedStop={selectedStop}
                mode={mapMode}
                bounds={mapBounds}
                animationDurationMs={LIVE_POLL_MS}
                onModeChange={setMapMode}
              />
              <div className="map-context">
                <div className="map-lang map-lang--compact">
                  <LanguageToggle lang={lang} onChange={persistLang} />
                </div>
                {environment && (
                  <div className="map-weather">
                    <span>{environment.tempC}°C · AQI {environment.aqi}</span>
                    {environment.rainProb > 20 ? <span> · Rain {environment.rainProb}%</span> : null}
                    <span className={`map-sea-pill is-${environment.maritimeFlag ?? "unknown"}`}>
                      · {modelledWaveLabel(environment.waveHeightM, lang)}
                    </span>
                  </div>
                )}
                <MapBadge vehicles={allVehicles} />
              </div>
              {/* Floating route pills */}
              <div className="map-pills">
                <button
                  className={mapRouteFilter === "all-core" ? "map-pill is-active" : "map-pill"}
                  type="button"
                  onClick={() => startTransition(() => { setMapRouteFilter("all-core"); setMapMode("route"); })}
                >
                  {pick(ui.routeAll, lang)}
                </button>
                {visibleRoutes.map((route) => {
                  const count = routeVehiclesById[route.id]?.length ?? route.activeVehicles;
                  return (
                    <button
                      key={route.id}
                      className={mapRouteFilter === route.id ? "map-pill is-active" : "map-pill"}
                      style={{ "--pill-color": route.color } as React.CSSProperties}
                      type="button"
                      onClick={() => {
                        const next = mapRouteFilter === route.id ? "all-core" : route.id;
                        startTransition(() => {
                          setMapRouteFilter(next);
                          setSelectedRouteId(route.id);
                          setMapMode("route");
                        });
                      }}
                    >
                      <span className="map-pill__dot" />
                      {pick(route.shortName, lang)}
                      <span className="map-pill__count">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {/* Welcome bottom sheet — outside map-container, inside map-view */}
            <WelcomeSheet
              lang={lang}
              routeId={selectedRouteId}
              vehicles={allVehicles}
              allStops={Object.values(routeStopsById).flat() as Stop[]}
              onNavigateToStop={(stopId) => {
                startTransition(() => {
                  setSelectedStopId(stopId);
                  setMapMode("stop");
                });
              }}
            />
            {/* Request bus button */}
            {userLocation && !requestSent ? (
              <button className="request-bus-btn" type="button" onClick={handleRequestBus}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l2 2"/></svg>
                {pick(ui.requestBus, lang)}
              </button>
            ) : requestSent ? (
              <button className="request-bus-btn request-bus-btn--sent" type="button" disabled>
                ✓ {pick(ui.requestSent, lang)}
              </button>
            ) : null}
          </main>
        ) : null}

        {/* ===== INFO (Stops + Pass) ===== */}
        {view === "more" ? (
          <main className="stops-view">
            <div className="stops-view__header">
              <div className="more-tabs">
                <button
                  className={morePanel === "stops" ? "more-tab is-active" : "more-tab"}
                  type="button"
                  onClick={() => { setMorePanel("stops"); pushMorePath("stops"); }}
                >{pick(ui.navStops, lang)}</button>
                <button
                  className={morePanel === "pass" ? "more-tab is-active" : "more-tab"}
                  type="button"
                  onClick={() => { setMorePanel("pass"); pushMorePath("pass"); }}
                >{pick(ui.navPass, lang)}</button>
              </div>
              <LanguageToggle lang={lang} onChange={persistLang} />
            </div>

            {morePanel === "stops" ? (
              <div className="stops-layout">
                <section className="stops-section grouped-section">
                  <StopList
                    lang={lang}
                    stops={filteredStops}
                    selectedStopId={selectedStopId}
                    onSelect={(stopId) =>
                      startTransition(() => {
                        setSelectedStopId(stopId);
                        setDecisionError(null);
                        setMapMode("stop");
                      })
                    }
                    searchValue={stopSearch}
                    onSearchChange={setStopSearch}
                    searchPlaceholder={pick(ui.searchPlaceholder, lang)}
                    openMapsLabel={pick(ui.openMaps, lang)}
                    nearbyLabel={pick(ui.nearby, lang)}
                    emptyState={pick(ui.stopEmpty, lang)}
                  />
                </section>
                <section className="detail-section grouped-section">
                  <DecisionPanel
                    lang={lang}
                    summary={decisionSummary}
                    alertCount={activeAdvisoryCount}
                    loading={isDecisionLoading || isBooting}
                    errorMessage={decisionError ? pick(ui.decisionUnavailableBody, lang) : null}
                  />
                  <StopSpotlight
                    lang={lang}
                    stop={selectedStop}
                    summary={decisionSummary}
                    advisoryCount={activeAdvisoryCount}
                    title={pick(ui.ridePageTitle, lang)}
                    body=""
                    nextBusLabel={pick(ui.nextBusLabel, lang)}
                    liveBusesLabel={pick(ui.liveBusesLabel, lang)}
                    activeAlertsLabel={pick(ui.activeAlertsLabel, lang)}
                    nearbyLabel={pick(ui.nearby, lang)}
                    walkLabel={pick(ui.walkLabel, lang)}
                    routeDirectionLabel={pick(ui.routeDirectionLabel, lang)}
                    openMapsLabel={pick(ui.openMaps, lang)}
                    timetableTitle={pick(ui.timetableTitle, lang)}
                    timetableFirstLabel={pick(ui.timetableFirst, lang)}
                    timetableLastLabel={pick(ui.timetableLast, lang)}
                    timetableWindowLabel={pick(ui.timetableWindow, lang)}
                    timetableNextLabel={pick(ui.timetableNext, lang)}
                    timetableUpdatedLabel={pick(ui.timetableUpdated, lang)}
                    timetableSourceLabel={pick(ui.timetableSource, lang)}
                    timetableOpenSourceLabel={pick(ui.timetableOpenSource, lang)}
                    summaryUnavailableLabel={pick(ui.decisionUnavailableBody, lang)}
                    loading={isDecisionLoading || isBooting}
                  />
                  <AdvisoryStack
                    lang={lang}
                    advisories={advisories}
                    emptyState={pick(ui.advisoryNone, lang)}
                  />
                </section>
              </div>
            ) : null}

            {morePanel === "pass" ? (
              <PassPanel lang={lang} now={clockNow} />
            ) : null}
          </main>
        ) : null}
      </div>

      {/* --- Bottom Navigation — 3 tabs --- */}
      <nav className="bottom-nav" aria-label="Navigation">
        {(["map", "more"] as AppView[]).map((tab) => {
          const Icon = TAB_ICONS[tab];
          return (
            <button
              key={tab}
              className={view === tab ? "bottom-nav__tab is-active" : "bottom-nav__tab"}
              type="button"
              onClick={() => navigate(tab)}
              aria-current={view === tab ? "page" : undefined}
            >
              <span className="bottom-nav__icon"><Icon /></span>
              <span className="bottom-nav__label">{pick(ui[TAB_LABELS[tab]], lang)}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
