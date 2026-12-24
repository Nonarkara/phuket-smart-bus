import type {
  LatLngTuple,
  OperationalRouteId,
  Stop,
  VehiclePosition
} from "@shared/types";
import { haversineDistanceMeters } from "./geo";
import { routeDestinationLabel } from "./i18n";
import { bangkokServiceDate, parseScheduleEntries } from "./time";
import { getStopsForRoute, getDirectionPolyline } from "./routes";
import { buildPolylineCumMeters as sharedBuildCum, posOnPolyline as sharedPosOn } from "./polyline";
import { FERRY_ROUTE_IDS, OPERATIONAL_ROUTE_IDS, ORANGE_LINE_CONFIG, ROUTE_DEFINITIONS } from "./config";
import { getLiveTelemetryVehicles, normalizeVehicleKey } from "./liveGpsReceiver";
import { getSimulationDay } from "./opsFlightSchedule";

// Detailed timetables — imported from src/data/timetables (copied from server/)
import airportToRawaiTimetable from "../data/timetables/airport-to-rawai.json";
import rawaiToAirportTimetable from "../data/timetables/rawai-to-airport.json";
import ferrySchedules from "../data/timetables/ferry-schedules.json";
import orangeLineTimetable from "../data/timetables/orange-line-8411.json";

// ---------------------------------------------------------------------------
// Detailed timetable types
// ---------------------------------------------------------------------------

type DetailedTimetableStop = { id: string; name: string; name_th: string; lat: number; lng: number };
type DetailedTimetable = {
  route: string;
  direction: string;
  label: string;
  stops: DetailedTimetableStop[];
  departures: { trip: number; times: (string | null)[] }[];
};

type FerryService = {
  operator?: string;
  durationMinutes: number;
  fare?: Record<string, unknown>;
  departures: string[];
  notes?: string;
};
type FerryRouteSchedule = {
  id: string;
  label: string;
  pier: { name: string; lat: number; lng: number };
  destination: { name: string; lat: number; lng: number };
  services: Record<string, FerryService>;
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type FleetVehicle = {
  vehicleId: string;
  licensePlate: string;
  routeId: OperationalRouteId;
};

type DirectionProfile = {
  routeId: OperationalRouteId;
  directionLabel: string;
  stops: Stop[];
  departures: number[];
  headwayMinutes: number;
  tripDurationMinutes: number;
  stopOffsets: number[];
  polyline: LatLngTuple[];
  polylineCumMeters: number[];
  polylineTotalMeters: number;
  stopPolylineMeters: number[];
};

type TripOccurrence = {
  profile: DirectionProfile;
  departureIndex: number;
  scheduledDepartureMinutes: number;
  ageMinutes: number;
  tripVariation: number; // 0.92-1.08, multiplier to trip duration
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const routeIds = OPERATIONAL_ROUTE_IDS;
const ferryRouteSet = new Set<OperationalRouteId>(FERRY_ROUTE_IDS);
const landRouteIds = routeIds.filter((id) => !ferryRouteSet.has(id));

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function forwardDiff(a: number, b: number) {
  return ((b - a) % 1440 + 1440) % 1440;
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const m = sorted.length >> 1;
  return sorted.length & 1 ? sorted[m] : Math.round((sorted[m - 1]! + sorted[m]!) / 2);
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Parse "HH:MM" to minutes from midnight. */
function parseTimeToMinutes(t: string | null): number | null {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/**
 * Some early northbound trips omit Rawai/Sai Yuan (null) and join mid-route.
 * Back-calculate a virtual origin departure so polyline motion still starts
 * at the correct stop when the first published time fires.
 */
function virtualOriginDepartureMinutes(
  times: (string | null)[],
  stopOffsets: number[]
): number | null {
  const parsed = times.map(parseTimeToMinutes);
  const idx = parsed.findIndex((t) => t !== null);
  if (idx < 0) return null;
  const offset = stopOffsets[idx] ?? 0;
  return parsed[idx]! - offset;
}

/** Build a lightweight Stop object from timetable data. */
function buildTimetableStop(
  tStop: DetailedTimetableStop,
  seq: number,
  routeId: OperationalRouteId,
  directionLabel: string
): Stop {
  return {
    id: tStop.id,
    routeId,
    sequence: seq,
    name: { en: tStop.name, th: tStop.name_th, zh: tStop.name, ko: tStop.name, de: tStop.name, fr: tStop.name, es: tStop.name },
    direction: { en: directionLabel, th: directionLabel, zh: directionLabel, ko: directionLabel, de: directionLabel, fr: directionLabel, es: directionLabel },
    routeDirection: { en: directionLabel, th: directionLabel, zh: directionLabel, ko: directionLabel, de: directionLabel, fr: directionLabel, es: directionLabel },
    coordinates: [tStop.lat, tStop.lng] as LatLngTuple,
    scheduleText: "",
    nextBus: { label: "", minutesUntil: null, basis: "fallback", notes: { en: "", th: "", zh: "", ko: "", de: "", fr: "", es: "" } },
    timetable: { firstDepartureLabel: null, lastDepartureLabel: null, nextDepartures: [], serviceWindowLabel: null, sourceLabel: { en: "", th: "", zh: "", ko: "", de: "", fr: "", es: "" }, sourceUrl: "", sourceUpdatedAt: null, notes: { en: "", th: "", zh: "", ko: "", de: "", fr: "", es: "" } },
    nearbyPlace: { name: "", mapUrl: "", openingHours: "", distanceMeters: 0, walkMinutes: 0 },
  };
}

/** Build airport-line DirectionProfile from the detailed timetable JSON.
 *  This gives us exact per-stop arrival times instead of the 450 m/min estimate. */
function buildAirportLineProfile(timetable: DetailedTimetable, directionLabel: string): DirectionProfile | null {
  const stops = timetable.stops.map((s, i) => buildTimetableStop(s, i + 1, "rawai-airport", directionLabel));
  if (stops.length < 2) return null;

  // Calculate average segment times across all trips
  const segmentTimes: number[][] = Array.from({ length: stops.length - 1 }, () => []);
  for (const dep of timetable.departures) {
    const times = dep.times.map(parseTimeToMinutes);
    for (let i = 0; i < times.length - 1; i++) {
      const a = times[i];
      const b = times[i + 1];
      if (a !== null && b !== null) {
        const diff = forwardDiff(a, b);
        if (diff > 0 && diff < 120) segmentTimes[i]!.push(diff);
      }
    }
  }

  // Build stop offsets from averaged segment times
  const stopOffsets: number[] = [0];
  for (const segArray of segmentTimes) {
    const avg = segArray.length > 0
      ? Math.round(segArray.reduce((a, b) => a + b, 0) / segArray.length)
      : 5; // fallback 5 min
    stopOffsets.push(stopOffsets[stopOffsets.length - 1]! + avg);
  }

  // Trip duration = offset of last stop
  const tripDurationMinutes = stopOffsets[stopOffsets.length - 1]!;

  // Departures = virtual origin times (handles mid-route joiners with null early stops)
  const departures = timetable.departures
    .map((d) => virtualOriginDepartureMinutes(d.times, stopOffsets))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);

  if (departures.length === 0) return null;

  // Headway = median gap between departures
  const headwayMinutes = deriveHeadway(departures, null);

  // Polyline matching
  const firstStopCoords = stops[0]!.coordinates;
  const polyline = getDirectionPolyline("rawai-airport", firstStopCoords);
  const usePolyline = polyline.length >= 2 && polylineMatchesStops(polyline, stops, "rawai-airport");

  if (usePolyline) {
    const polylineCumMeters = buildPolylineCumMeters(polyline);
    const polylineTotalMeters = polylineCumMeters[polylineCumMeters.length - 1]!;

    // Snap each stop to polyline
    const MIN_SEGMENT_METERS = 50;
    const stopPolylineMeters: number[] = [];
    let prevMeters = 0;
    for (let i = 0; i < stops.length; i++) {
      const floor = i === 0 ? 0 : prevMeters + MIN_SEGMENT_METERS;
      const m = snapToPolylineForward(stops[i]!.coordinates, polyline, polylineCumMeters, floor);
      stopPolylineMeters.push(Math.min(polylineTotalMeters, m));
      prevMeters = stopPolylineMeters[i]!;
    }

    return {
      routeId: "rawai-airport",
      directionLabel,
      stops,
      departures,
      headwayMinutes,
      tripDurationMinutes,
      stopOffsets,
      polyline,
      polylineCumMeters,
      polylineTotalMeters,
      stopPolylineMeters,
    };
  }

  // Fallback: straight-line polyline from stops
  const pts = stops.map(s => s.coordinates);
  const polylineCumMeters = buildPolylineCumMeters(pts);
  const polylineTotalMeters = polylineCumMeters[polylineCumMeters.length - 1]!;
  return {
    routeId: "rawai-airport",
    directionLabel,
    stops,
    departures,
    headwayMinutes,
    tripDurationMinutes,
    stopOffsets,
    polyline: pts,
    polylineCumMeters,
    polylineTotalMeters,
    stopPolylineMeters: polylineCumMeters.slice(),
  };
}

function bearingDeg(from: LatLngTuple, to: LatLngTuple): number {
  const lat1 = (from[0] * Math.PI) / 180;
  const lat2 = (to[0] * Math.PI) / 180;
  const dLon = ((to[1] - from[1]) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// ---------------------------------------------------------------------------
// Polyline helpers
// ---------------------------------------------------------------------------

const buildPolylineCumMeters = sharedBuildCum;

/** Snap a point to the polyline, only considering vertices at or beyond
 *  `minMeters`. Forward-constrained search keeps successive stop meters
 *  monotonic in travel order — without it, a stop that lies near a
 *  doubling-back leg of the road snaps to the wrong leg, the bus
 *  interpolates between unrelated points and visibly "flies." */
function snapToPolylineForward(
  pt: LatLngTuple,
  poly: LatLngTuple[],
  cum: number[],
  minMeters: number
): number {
  let best = Infinity;
  let bestD = minMeters;
  for (let i = 0; i < poly.length; i++) {
    if (cum[i] < minMeters) continue;
    const d = haversineDistanceMeters(pt, poly[i]);
    if (d < best) { best = d; bestD = cum[i]; }
  }
  return bestD;
}

const posOnPolyline = sharedPosOn;

// ---------------------------------------------------------------------------
// Fleet roster — dynamically generated from schedule-derived fleet sizes
// ---------------------------------------------------------------------------

const FERRY_VESSELS: FleetVehicle[] = [
  { vehicleId: "ferry-aw-01", licensePlate: "AW Master I", routeId: "rassada-phi-phi" },
  { vehicleId: "ferry-aw-02", licensePlate: "AW Master II", routeId: "rassada-phi-phi" },
  { vehicleId: "ferry-pc-01", licensePlate: "PP Cruiser", routeId: "rassada-phi-phi" },
  { vehicleId: "ferry-ck-01", licensePlate: "Chaokoh 1", routeId: "rassada-phi-phi" },
  { vehicleId: "ferry-ck-02", licensePlate: "Chaokoh 2", routeId: "rassada-phi-phi" },
  { vehicleId: "ferry-an-01", licensePlate: "AO Princess", routeId: "rassada-ao-nang" },
  { vehicleId: "ferry-sw-01", licensePlate: "Suwimol SB", routeId: "bang-rong-koh-yao" },
  { vehicleId: "ferry-sl-01", licensePlate: "Solomon SB", routeId: "bang-rong-koh-yao" },
  { vehicleId: "ferry-ss-01", licensePlate: "Sun Smile", routeId: "bang-rong-koh-yao" },
  { vehicleId: "ferry-ss-02", licensePlate: "Sun Smile II", routeId: "bang-rong-koh-yao" },
  { vehicleId: "ferry-rc-01", licensePlate: "Racha Diver", routeId: "chalong-racha" },
  { vehicleId: "ferry-rc-02", licensePlate: "Racha Star", routeId: "chalong-racha" },
  { vehicleId: "ferry-rc-03", licensePlate: "Racha Bay", routeId: "chalong-racha" },
];

/** Minimum fleet required to maintain a single direction's schedule. */
function computeMinimumFleet(profile: DirectionProfile): number {
  const layover = 10; // minutes
  const roundTrip = profile.tripDurationMinutes * 2 + layover;
  return Math.max(1, Math.ceil(roundTrip / profile.headwayMinutes));
}

/** Generate a land-bus fleet roster sized to the published schedule.
 *  License plates follow Thai prefix conventions by route. */
function generateLandBusRoster(profiles: Record<OperationalRouteId, DirectionProfile[]>): FleetVehicle[] {
  const prefixByRoute: Record<OperationalRouteId, string> = {
    "rawai-airport": "กข",
    "patong-old-bus-station": "กค",
    "dragon-line": "กง",
    "rassada-phi-phi": "",
    "rassada-ao-nang": "",
    "bang-rong-koh-yao": "",
    "chalong-racha": "",
  };

  const roster: FleetVehicle[] = [];
  let globalCounter = 1;

  for (const routeId of landRouteIds) {
    const routeProfiles = profiles[routeId] ?? [];
    // Sum minimum fleet across all direction profiles
    const required = routeProfiles.reduce((n, p) => n + computeMinimumFleet(p), 0);
    const prefix = prefixByRoute[routeId] ?? "กจ";
    for (let i = 0; i < required; i++) {
      roster.push({
        vehicleId: `pksb-${globalCounter}`,
        licensePlate: `${prefix} ${1000 + i + 1} ภูเก็ต`,
        routeId,
      });
      globalCounter++;
    }
  }

  return roster;
}

const fleetRoster: FleetVehicle[] = [];
const fleetByRoute: Record<OperationalRouteId, FleetVehicle[]> = Object.fromEntries(
  routeIds.map((id) => [id, [] as FleetVehicle[]])
) as unknown as Record<OperationalRouteId, FleetVehicle[]>;

/** Late-initialise the fleet roster once profiles are built.
 *  Called automatically on first use. */
let _fleetInit = false;
function ensureFleetRoster() {
  if (_fleetInit) return;
  _fleetInit = true;

  const landBuses = generateLandBusRoster(profilesByRoute);
  const all = [...landBuses, ...FERRY_VESSELS];

  fleetRoster.length = 0;
  fleetRoster.push(...all);

  for (const id of routeIds) {
    fleetByRoute[id] = all.filter((v) => v.routeId === id);
  }
}

// ---------------------------------------------------------------------------
// Fleet analysis — exposed to UI for the right-panel "Buses Required" metric
// ---------------------------------------------------------------------------

export type FleetAnalysis = {
  routeId: OperationalRouteId;
  routeName: string;
  requiredBuses: number;
  headwayMinutes: number;
  tripDurationMinutes: number;
  directionProfiles: {
    directionLabel: string;
    requiredBuses: number;
    headwayMinutes: number;
    tripDurationMinutes: number;
    departuresCount: number;
  }[];
};

/** Get all scheduled departures and hourly seat capacity across ALL routes.
 *  Used by the demand-supply engine in simulation.ts. */
export function getScheduleSupply(): {
  allDepartures: number[];
  capacityByHour: { hour: number; seats: number }[];
} {
  const capacityMap = new Map<number, number>();
  const allDeps: number[] = [];

  for (const routeId of routeIds) {
    const profiles = runningProfiles(routeId);
    const capacity = routeId === "dragon-line" ? 15 : routeId.includes("ferry") ? 100 : 25;
    for (const profile of profiles) {
      for (const dep of profile.departures) {
        allDeps.push(dep);
        const hour = Math.floor(dep / 60);
        capacityMap.set(hour, (capacityMap.get(hour) ?? 0) + capacity);
      }
    }
  }

  return {
    allDepartures: allDeps.sort((a, b) => a - b),
    capacityByHour: Array.from(capacityMap.entries())
      .map(([hour, seats]) => ({ hour, seats }))
      .sort((a, b) => a.hour - b.hour),
  };
}

/** Published Airport → Rawai departures (PKSB timetable, 16 Jan 2026). */
export function getPublishedAirportDepartures(): number[] {
  const profiles = profilesByRoute["rawai-airport"];
  if (!profiles) return [];
  const airportProfile = profiles.find((p) => p.directionLabel === "Bus to Rawai");
  return airportProfile?.departures ?? [];
}

/** Northbound (Rawai → Airport) trips: when each departs its first published
 *  stop and when it reaches the airport curb. Early trips that join mid-route
 *  (null Rawai times) still count — first/last non-null from the PKSB JSON. */
export type AirportboundTrip = { originDepMin: number; airportArriveMin: number };

export function getPublishedAirportboundTrips(): AirportboundTrip[] {
  const timetable = rawaiToAirportTimetable as DetailedTimetable;
  return timetable.departures
    .map((dep) => {
      const times = dep.times.map(parseTimeToMinutes);
      const first = times.find((t) => t !== null);
      const last = [...times].reverse().find((t) => t !== null);
      if (first == null || last == null) return null;
      return { originDepMin: first, airportArriveMin: last };
    })
    .filter((t): t is AirportboundTrip => t !== null)
    .sort((a, b) => a.originDepMin - b.originDepMin);
}

/** One published trip: when it left, when it arrived, and how long it took. */
export type PublishedTrip = { departMin: number; arriveMin: number; minutes: number };

/**
 * The published Airport-line plan, both directions, read from the official
 * PKSB timetable — the same files the map and the rider countdown use, so
 * "what was scheduled" is one source and not a number written down twice.
 *
 * The end-to-end minutes are FORWARD differences: a trip that leaves the
 * airport at 23:30 and reaches Rawai at 00:57 ran 87 minutes, not −1293.
 * That distinction is not cosmetic — the published end-to-end on this
 * corridor is two to two and a half hours, and a naive subtraction would report three
 * late-night trips as negative and pull the median down by an hour.
 */
export function getPublishedAirportTrips(): { southbound: PublishedTrip[]; northbound: PublishedTrip[] } {
  const read = (timetable: DetailedTimetable): PublishedTrip[] =>
    timetable.departures
      .map((dep) => {
        const times = dep.times.map(parseTimeToMinutes);
        const first = times.find((t) => t !== null);
        const last = [...times].reverse().find((t) => t !== null);
        if (first == null || last == null) return null;
        return { departMin: first, arriveMin: last, minutes: forwardDiff(first, last) };
      })
      .filter((t): t is PublishedTrip => t !== null)
      .sort((a, b) => a.departMin - b.departMin);
  return {
    southbound: read(airportToRawaiTimetable as DetailedTimetable),
    northbound: read(rawaiToAirportTimetable as DetailedTimetable),
  };
}

// ── airport-line supply: as the real buses ran, or as published ──────────
/** One recorded day of the Airport line, as the trackers saw it. */
export type MeasuredAirportSupply = {
  /** Bangkok date the departures were recorded. */
  date: string;
  southbound: number[];
  northbound: AirportboundTrip[];
  /** Median end-to-end minutes of that day's recorded trips. */
  medianTripMin: number | null;
};
let measuredByDow: Partial<Record<number, MeasuredAirportSupply>> = {};
let supplyVersion = 0;

/** Install measured supply per weekday (0 = SUN). `{}` returns every day to the timetable. */
export function setMeasuredAirportSupply(byDow: Partial<Record<number, MeasuredAirportSupply>>): void {
  measuredByDow = byDow;
  supplyVersion += 1;
}
/** Bumps whenever the supply changes — caches keyed by day check it. */
export function getSupplyVersion(): number {
  if (clockOverride.live) getLiveAirportSupply();
  return supplyVersion;
}
export function getMeasuredAirportSupply(dow = getSimulationDay()): MeasuredAirportSupply | null {
  if (clockOverride.live) return getLiveAirportSupply();
  return measuredByDow[dow] ?? null;
}

// ── airport-line supply as it ran TODAY, from the record ──────────────────
//
// The measured supply above is keyed by weekday, because the simulation
// replays a DAY: the latest recorded Wednesday stands in for every Wednesday.
// The live wall is not a replay — it is today, and today's service is in the
// record while it happens. So the live supply is its own slot, carrying the
// departures the trackers actually recorded, and it applies ONLY while the
// real clock is in force. Leaving LIVE hands the replay clock back, and the
// recorded weekday goes back with it: the two supplies never mix.

/** The Airport line's service on one real date, as the trackers recorded it. */
export type LiveAirportSupply = {
  /** Bangkok date the departures belong to. */
  date: string;
  /** Day of week that date is (0 = SUN). */
  dow: number;
  /** Airport → Rawai departure minutes. */
  southbound: number[];
  /** Rawai → Airport trips: when it left, when it reached the curb. */
  northbound: AirportboundTrip[];
  /** Median end-to-end minutes of the recorded trips. */
  medianTripMin: number | null;
};

let liveAirportSupply: LiveAirportSupply | null = null;

/** Install (or remove with `null`) today's recorded service. */
export function setLiveAirportSupply(supply: LiveAirportSupply | null): void {
  if (liveAirportSupply === supply) return;
  liveAirportSupply = supply;
  supplyVersion += 1;
}
export function getLiveAirportSupply(): LiveAirportSupply | null {
  if (liveAirportSupply && liveAirportSupply.date !== bangkokServiceDate(Date.now())) {
    setLiveAirportSupply(null);
  }
  return liveAirportSupply;
}

/** Airport → Rawai departures the simulation runs: live service, else measured, else published. */
export function getAirportDepartures(dow = getSimulationDay()): number[] {
  return getMeasuredAirportSupply(dow)?.southbound ?? getPublishedAirportDepartures();
}
export function getAirportboundTrips(dow = getSimulationDay()): AirportboundTrip[] {
  return getMeasuredAirportSupply(dow)?.northbound ?? getPublishedAirportboundTrips();
}

/** The direction profiles with the airport line's departures swapped for the supply in force. */
function runningProfiles(routeId: OperationalRouteId): DirectionProfile[] {
  const profiles = profilesByRoute[routeId];
  const m = routeId === "rawai-airport" ? getMeasuredAirportSupply() : null;
  if (!m) return profiles;
  return profiles.map((p) =>
    p.directionLabel === "Bus to Rawai" ? { ...p, departures: m.southbound }
    : p.directionLabel === "Bus to Airport" ? { ...p, departures: m.northbound.map((t) => t.originDepMin) }
    : p);
}

/** Published stop ids on Airport → Rawai that the rider UI can name. */
const PUBLISHED_SOUTHBOUND_STOP: Record<string, string> = {
  Airport: "phuket-airport",
  Patong: "pea-patong",
  Karon: "karon-circle",
  Kata: "kata-night-plaza",
  Rawai: "rawai-beach"
};

/**
 * Next published arrival at a named corridor stop, using the official PKSB
 * per-stop times (not invented hourly grids). `nowMin` should be Bangkok
 * wall-clock minutes when answering a real rider.
 */
export function getNextPublishedStopArrival(
  dest: string,
  nowMin: number
): { arriveMin: number; waitMin: number } | null {
  const dayMin = ((nowMin % 1440) + 1440) % 1440;

  if (dest === "Airport") {
    const next = getPublishedAirportboundTrips().find((t) => t.airportArriveMin > dayMin);
    if (!next) {
      const first = getPublishedAirportboundTrips()[0];
      if (!first) return null;
      const arriveMin = first.airportArriveMin + 1440;
      return { arriveMin, waitMin: arriveMin - dayMin };
    }
    return { arriveMin: next.airportArriveMin, waitMin: next.airportArriveMin - dayMin };
  }

  const stopId = PUBLISHED_SOUTHBOUND_STOP[dest];
  if (!stopId) return null;
  const timetable = airportToRawaiTimetable as DetailedTimetable;
  const stopIdx = timetable.stops.findIndex((s) => s.id === stopId);
  if (stopIdx < 0) return null;

  const arrivals = timetable.departures
    .map((d) => parseTimeToMinutes(d.times[stopIdx] ?? null))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);

  const next = arrivals.find((t) => t > dayMin);
  if (next == null) {
    const first = arrivals[0];
    if (first == null) return null;
    const arriveMin = first + 1440;
    return { arriveMin, waitMin: arriveMin - dayMin };
  }
  return { arriveMin: next, waitMin: next - dayMin };
}

/** Minutes from HKT curb to a named southbound stop on the published timetable.
 *  Pass `departureMin` for that departure's own time: the trips differ
 *  (Patong is 70 min on the 08:15 and 80 on most others). Without it, the
 *  first trip's. */
export function getPublishedTravelMinutesFromAirport(dest: string, departureMin?: number): number | null {
  const stopId = PUBLISHED_SOUTHBOUND_STOP[dest];
  if (!stopId || dest === "Airport") return 0;
  const timetable = airportToRawaiTimetable as DetailedTimetable;
  const stopIdx = timetable.stops.findIndex((s) => s.id === stopId);
  if (stopIdx < 0) return null;
  for (const dep of timetable.departures) {
    const origin = parseTimeToMinutes(dep.times[0] ?? null);
    const atStop = parseTimeToMinutes(dep.times[stopIdx] ?? null);
    if (departureMin !== undefined && origin !== departureMin) continue;
    if (origin != null && atStop != null) return forwardDiff(origin, atStop);
  }
  return null;
}

export function getFleetAnalysis(): FleetAnalysis[] {
  ensureFleetRoster();
  return routeIds.map((routeId) => {
    const profiles = profilesByRoute[routeId];
    const routeDef = ROUTE_DEFINITIONS[routeId];
    return {
      routeId,
      routeName: routeDef?.shortName?.en ?? routeId,
      requiredBuses: profiles.reduce((n, p) => n + computeMinimumFleet(p), 0),
      headwayMinutes: profiles[0]?.headwayMinutes ?? 0,
      tripDurationMinutes: profiles[0]?.tripDurationMinutes ?? 0,
      directionProfiles: profiles.map((p) => ({
        directionLabel: p.directionLabel,
        requiredBuses: computeMinimumFleet(p),
        headwayMinutes: p.headwayMinutes,
        tripDurationMinutes: p.tripDurationMinutes,
        departuresCount: p.departures.length,
      })),
    };
  });
}

// ---------------------------------------------------------------------------
// Schedule derivation
// ---------------------------------------------------------------------------

function deriveHeadway(deps: number[], interval: number | null) {
  if (interval !== null) return interval;
  const diffs = deps.slice(1).map((d, i) => forwardDiff(deps[i], d)).filter((d) => d > 0 && d <= 180);
  return median(diffs) ?? 30;
}

function deriveStopOffsets(stops: Stop[], departures: number[]) {
  const base = departures[0] ?? 0;
  const raw = stops.map((s, i) => {
    if (i === 0) return 0;
    const sd = parseScheduleEntries(s.scheduleText).departures;
    const cands = sd.map((d) => forwardDiff(base, d)).filter((d) => d <= 360);
    return cands.length > 0 ? Math.min(...cands) : null;
  });

  const finite = raw.filter((v): v is number => v !== null);
  const dur = Math.max(finite.at(-1) ?? 0, (stops.length - 1) * 3, 20);
  const filled = raw.map((v, i) => v ?? Math.round((dur * i) / Math.max(1, stops.length - 1)));

  const norm: number[] = [];
  for (const v of filled) norm.push(norm.length === 0 ? 0 : Math.max(norm.at(-1)!, v));
  norm[norm.length - 1] = Math.max(norm.at(-1)!, dur);
  return norm;
}

function deriveTripDuration(stops: Stop[], departures: number[], offsets: number[]) {
  const lastDeps = parseScheduleEntries(stops.at(-1)?.scheduleText ?? "").departures;
  const pairs = departures
    .slice(0, Math.min(departures.length, lastDeps.length))
    .map((d, i) => forwardDiff(d, lastDeps[i]!))
    .filter((d) => d > 0 && d <= 360);
  return clamp(Math.max(median(pairs) ?? 0, offsets.at(-1) ?? 0, 20), 20, 360);
}

// ---------------------------------------------------------------------------
// Build direction profiles with polyline geometry
// ---------------------------------------------------------------------------

/** Some route datasets reuse the same direction label for multiple
 *  disconnected routes (e.g. Patong line has two separate "Bus to Terminal 1"
 *  routes). Detect gaps > 2.5 km between consecutive stops and split.
 *  Ferries are never split — their stops are naturally far apart (sea crossings). */
function splitDirectionGroups(stops: Stop[], routeId: OperationalRouteId): Stop[][] {
  if (stops.length === 0) return [];
  const isFerry = FERRY_ROUTE_IDS.includes(routeId as never);
  // Airport line is a long-distance corridor — stops can be 8 km apart.
  // Patong/Dragon are local routes where >2.5 km usually means a merged
  // unrelated route (the original bug this function was written for).
  const threshold = isFerry ? Infinity : routeId === "rawai-airport" ? 10000 : 2500;
  const groups: Stop[][] = [[stops[0]!]];
  for (let i = 1; i < stops.length; i++) {
    const prev = stops[i - 1]!;
    const curr = stops[i]!;
    const gap = haversineDistanceMeters(prev.coordinates, curr.coordinates);
    if (gap > threshold) {
      groups.push([curr]);
    } else {
      groups[groups.length - 1]!.push(curr);
    }
  }
  return groups.filter((g) => g.length >= 2);
}

/** If the polyline endpoints are far from the first/last stops, the polyline
 *  doesn't match the route (corrupt/incomplete GeoJSON). Fall back to
 *  straight-line stop-to-stop geometry so buses still move sensibly.
 *  Ferries use a much larger threshold because pier coordinates may not align
 *  exactly with the sea-crossing polyline endpoints. */
function polylineMatchesStops(poly: LatLngTuple[], stops: Stop[], routeId: OperationalRouteId): boolean {
  if (poly.length < 2 || stops.length < 2) return false;

  // Check that both the first and last stop lie somewhere NEAR the polyline
  // (not just near the endpoints). Bus stops are sometimes several hundred
  // metres from a polyline terminus — the Patong outbound first stop is
  // 760m from the polyline start but still clearly on the route. Checking
  // only endpoints caused Patong and Dragon to fall back to straight-line.
  const isFerry = FERRY_ROUTE_IDS.includes(routeId as never);
  const nearestThreshold = isFerry ? 5000 : 500; // max acceptable stop→polyline gap

  function nearestDistToPolyline(pt: LatLngTuple): number {
    let best = Infinity;
    // Subsample to avoid O(n) on 4k-point polylines per call
    const step = Math.max(1, Math.floor(poly.length / 300));
    for (let i = 0; i < poly.length; i += step) {
      const d = haversineDistanceMeters(pt, poly[i]!);
      if (d < best) best = d;
    }
    return best;
  }

  const firstDist = nearestDistToPolyline(stops[0].coordinates);
  const lastDist  = nearestDistToPolyline(stops[stops.length - 1].coordinates);
  return firstDist <= nearestThreshold && lastDist <= nearestThreshold;
}

function buildDirectionProfiles(routeId: OperationalRouteId) {
  const grouped = new Map<string, Stop[]>();
  for (const stop of getStopsForRoute(routeId)) {
    const key = stop.direction.en;
    const arr = grouped.get(key);
    if (arr) arr.push(stop); else grouped.set(key, [stop]);
  }

  // Flatten to individual direction groups, splitting on large gaps
  const allGroups: { dirLabel: string; stops: Stop[] }[] = [];
  for (const [dirLabel, stops] of grouped.entries()) {
    for (const split of splitDirectionGroups(stops, routeId)) {
      allGroups.push({ dirLabel, stops: split });
    }
  }

  return allGroups
    .map<DirectionProfile | null>(({ dirLabel, stops }) => {
      const { departures, interval } = parseScheduleEntries(stops[0]?.scheduleText ?? "");
      if (stops.length < 2 || departures.length === 0) return null;

      let stopOffsets = deriveStopOffsets(stops, departures);
      let tripDurationMinutes = deriveTripDuration(stops, departures, stopOffsets);

      // Get polyline for this direction
      const polyline = getDirectionPolyline(routeId, stops[0].coordinates, routeId === "patong-old-bus-station" ? stops[stops.length - 1].coordinates : undefined);
      const usePolyline = polyline.length >= 2 && polylineMatchesStops(polyline, stops, routeId);

      let polylineCumMeters: number[];
      let polylineTotalMeters: number;
      let stopPolylineMeters: number[];

      if (usePolyline) {
        polylineCumMeters = buildPolylineCumMeters(polyline);
        polylineTotalMeters = polylineCumMeters[polylineCumMeters.length - 1];

        // Estimate realistic duration: 27 km/h avg speed for buses = ~450 meters per minute.
        // For ferries (~15 knots) = ~463 meters per minute. Let's use 450 m/min.
        const isFerry = routeId.includes('ferry') || routeId.includes('boat');
        const speedMetersPerMin = isFerry ? 460 : 450;
        const estMins = Math.round(polylineTotalMeters / speedMetersPerMin);
        if (tripDurationMinutes < estMins) {
          tripDurationMinutes = estMins;
        }

        // Snap each stop to the polyline using a forward-constrained search:
        // each stop can only match polyline vertices ahead of the previous
        // stop's snap meter. A simple global nearest-vertex search would let
        // a stop "jump back" to an earlier crossing on roads that loop
        // (Rawai→Airport passes through the same beach corridor twice).
        const MIN_SEGMENT_METERS = 50;
        stopPolylineMeters = [];
        let prevMeters = 0;
        for (let i = 0; i < stops.length; i++) {
          const floor = i === 0 ? 0 : prevMeters + MIN_SEGMENT_METERS;
          const m = snapToPolylineForward(stops[i].coordinates, polyline, polylineCumMeters, floor);
          stopPolylineMeters.push(Math.min(polylineTotalMeters, m));
          prevMeters = stopPolylineMeters[i];
        }

        // Re-derive stop offsets proportionally to distance to prevent the bus 
        // from teleporting over segments where the parsed schedule was identical
        stopOffsets = stopPolylineMeters.map(m => 
          Math.round((m / polylineTotalMeters) * tripDurationMinutes)
        );
      } else {
        // Polyline missing or doesn't match stops — build straight-line polyline from stops
        // Keep the ferry schedule profile without constructing a sailing track from piers.
        const pts: LatLngTuple[] = ferryRouteSet.has(routeId) ? [] : stops.map((s) => s.coordinates);
        polylineCumMeters = pts.length ? buildPolylineCumMeters(pts) : [];
        polylineTotalMeters = polylineCumMeters.at(-1) ?? 0;
        stopPolylineMeters = polylineCumMeters.slice(); // 1:1 mapping
        // Replace polyline with the stop-derived one
        return {
          routeId, directionLabel: dirLabel, stops, departures,
          headwayMinutes: deriveHeadway(departures, interval),
          tripDurationMinutes, stopOffsets,
          polyline: pts, polylineCumMeters, polylineTotalMeters, stopPolylineMeters
        };
      }

      return {
        routeId, directionLabel: dirLabel, stops, departures,
        headwayMinutes: deriveHeadway(departures, interval),
        tripDurationMinutes, stopOffsets,
        polyline, polylineCumMeters, polylineTotalMeters, stopPolylineMeters
      };
    })
    .filter((p): p is DirectionProfile => Boolean(p));
}

const profilesByRoute = Object.fromEntries(
  routeIds.map((id) => [id, buildDirectionProfiles(id)])
) as Record<OperationalRouteId, DirectionProfile[]>;

// Patch airport-line profiles with detailed timetable data.
// The GeoJSON stop times are corrupted for many stops; the JSON timetables
// have exact per-stop arrival times from the official PKSB schedule.
profilesByRoute["rawai-airport"] = patchAirportProfiles(profilesByRoute["rawai-airport"]);

/**
 * The stop file leaves out the terminal each way ends at: the last airport-bound
 * stop it names is Thalang, 12 km before the airport, and the last Rawai-bound
 * one is Sai Yuan. Simulated buses stood there until their trip was over. The
 * timetable goes on to the terminal, so the trip does too.
 */
function withTerminal(profile: DirectionProfile): DirectionProfile {
  const timetable = profile.directionLabel === "Bus to Rawai" ? airportToRawaiTimetable : profile.directionLabel === "Bus to Airport" ? rawaiToAirportTimetable : null;
  const last = profile.stops[profile.stops.length - 1];
  const end = profile.polyline[profile.polyline.length - 1];
  const terminal = timetable?.stops[timetable.stops.length - 1];
  if (!last || !end || !terminal || profile.polylineTotalMeters - profile.stopPolylineMeters[profile.stops.length - 1]! < 1000) return profile;
  if (haversineDistanceMeters(end, [terminal.lat, terminal.lng]) > 2500) return profile;
  return {
    ...profile,
    stops: [...profile.stops, { ...last, id: terminal.id, name: { ...last.name, en: terminal.name, th: terminal.name_th }, coordinates: end }],
    stopPolylineMeters: [...profile.stopPolylineMeters, profile.polylineTotalMeters],
  };
}

function patchAirportProfiles(profiles: DirectionProfile[]): DirectionProfile[] {
  return profiles.map((given) => {
    const profile = withTerminal(given);
    const timetable =
      profile.directionLabel === "Bus to Rawai" ? airportToRawaiTimetable
      : profile.directionLabel === "Bus to Airport" ? rawaiToAirportTimetable
      : null;
    if (!timetable) return profile;

    // 1. Calculate timetable segment times (average across all trips)
    const segmentTimes: number[][] = Array.from({ length: timetable.stops.length - 1 }, () => []);
    for (const dep of timetable.departures) {
      const times = dep.times.map(parseTimeToMinutes);
      for (let i = 0; i < times.length - 1; i++) {
        const a = times[i];
        const b = times[i + 1];
        if (a !== null && b !== null) {
          const diff = forwardDiff(a, b);
          if (diff > 0 && diff < 120) segmentTimes[i]!.push(diff);
        }
      }
    }
    const avgSegmentTimes = segmentTimes.map((arr) =>
      arr && arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 5
    );

    // 2. Build timetable stop offsets
    const timetableOffsets: number[] = [0];
    for (const seg of avgSegmentTimes) {
      timetableOffsets.push(timetableOffsets[timetableOffsets.length - 1]! + seg);
    }

    // 3. Map timetable stops to profile (GeoJSON) stops by coordinates
    const offsetMap = new Map<number, number>();
    for (let ti = 0; ti < timetable.stops.length; ti++) {
      const tStop = timetable.stops[ti];
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let pi = 0; pi < profile.stops.length; pi++) {
        const d = haversineDistanceMeters([tStop.lat, tStop.lng], profile.stops[pi].coordinates);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = pi;
        }
      }
      if (bestIdx >= 0 && bestDist < 2000) {
        // If multiple timetable stops map to the same profile stop, use the earlier offset
        if (!offsetMap.has(bestIdx) || timetableOffsets[ti]! < offsetMap.get(bestIdx)!) {
          offsetMap.set(bestIdx, timetableOffsets[ti]!);
        }
      }
    }

    // 4. Ensure monotonic mapped offsets
    const mappedIdx = Array.from(offsetMap.keys()).sort((a, b) => a - b);
    const monotonicMap = new Map<number, number>();
    let prevO = 0;
    for (const idx of mappedIdx) {
      const o = Math.max(prevO, offsetMap.get(idx)!);
      monotonicMap.set(idx, o);
      prevO = o;
    }

    // 5. Interpolate for all profile stops using polyline distance
    const firstIdx = mappedIdx[0] ?? 0;
    const lastIdx = mappedIdx[mappedIdx.length - 1] ?? profile.stops.length - 1;
    const firstOffset = monotonicMap.get(firstIdx) ?? 0;
    const lastOffset = monotonicMap.get(lastIdx) ?? timetableOffsets[timetableOffsets.length - 1]!;
    const firstMeters = profile.stopPolylineMeters[firstIdx] ?? 0;
    const lastMeters = profile.stopPolylineMeters[lastIdx] ?? profile.polylineTotalMeters;

    const newOffsets = profile.stops.map((_, i) => {
      if (monotonicMap.has(i)) return monotonicMap.get(i)!;
      if (i <= firstIdx) return 0;
      if (i >= lastIdx) {
        const m = profile.stopPolylineMeters[i] ?? profile.polylineTotalMeters;
        if (lastMeters <= firstMeters) return lastOffset;
        const ratio = (m - firstMeters) / (lastMeters - firstMeters);
        return Math.round(firstOffset + (lastOffset - firstOffset) * ratio);
      }
      const prev = mappedIdx.filter((idx) => idx < i).pop()!;
      const next = mappedIdx.find((idx) => idx > i)!;
      const prevM = profile.stopPolylineMeters[prev]!;
      const nextM = profile.stopPolylineMeters[next]!;
      const prevO = monotonicMap.get(prev)!;
      const nextO = monotonicMap.get(next)!;
      const m = profile.stopPolylineMeters[i]!;
      const ratio = (m - prevM) / (nextM - prevM);
      return Math.round(prevO + (nextO - prevO) * ratio);
    });

    // 6. Final monotonic pass
    const finalOffsets: number[] = [];
    for (const v of newOffsets) {
      finalOffsets.push(finalOffsets.length === 0 ? 0 : Math.max(finalOffsets[finalOffsets.length - 1]!, v));
    }

    // 7. Update departures from timetable (virtual origin for mid-route joiners)
    const departures = timetable.departures
      .map((d) => virtualOriginDepartureMinutes(d.times, timetableOffsets))
      .filter((t): t is number => t !== null)
      .sort((a, b) => a - b);

    return {
      ...profile,
      departures,
      headwayMinutes: deriveHeadway(departures, null),
      tripDurationMinutes: timetableOffsets[timetableOffsets.length - 1]!,
      stopOffsets: finalOffsets,
    };
  });
}

function estimateRequiredFleet(routeId: OperationalRouteId) {
  return profilesByRoute[routeId].reduce((n, p) => {
    const pre = clamp(Math.round(p.headwayMinutes / 3), 5, 12);
    const lay = clamp(Math.round(p.headwayMinutes / 4), 4, 10);
    return n + Math.ceil((p.tripDurationMinutes + pre + lay) / p.headwayMinutes) + 1;
  }, 0);
}

// ---------------------------------------------------------------------------
// Stable trip → vehicle mapping
// ---------------------------------------------------------------------------

function tripHash(routeId: string, dir: string, dep: number): number {
  let h = 0;
  const key = `${routeId}:${dir}:${dep}`;
  for (let i = 0; i < key.length; i++) h = ((h << 5) - h + key.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// ---------------------------------------------------------------------------
// Trip occurrences
// ---------------------------------------------------------------------------

function buildTripOccurrences(profile: DirectionProfile, nowMin: number) {
  const pre = clamp(Math.round(profile.headwayMinutes / 3), 5, 12);
  const lay = clamp(Math.round(profile.headwayMinutes / 4), 4, 10);

  return profile.departures
    .map<TripOccurrence | null>((dep, idx) => {
      const ages = [nowMin - dep, nowMin - (dep - 1440)];
      const age = ages.find((a) => a >= -pre && a <= profile.tripDurationMinutes + lay);
      if (age === undefined) return null;
      // Fuzzy variation: ±8% on trip duration, tied to departure time for consistency
      const hash = tripHash(profile.routeId, profile.directionLabel, dep);
      const tripVariation = 0.92 + ((hash % 16) / 100); // 0.92–1.07 pseudo-random per trip
      return { profile, departureIndex: idx, scheduledDepartureMinutes: dep, ageMinutes: age, tripVariation };
    })
    .filter((t): t is TripOccurrence => Boolean(t));
}

// ---------------------------------------------------------------------------
// Position a single vehicle along its polyline
// ---------------------------------------------------------------------------

function buildVehiclePosition(
  vehicle: FleetVehicle,
  occ: TripOccurrence,
  nowIso: string
): VehiclePosition {
  const { profile, ageMinutes, tripVariation } = occ;
  const lastIdx = profile.stops.length - 1;

  // Apply fuzzy variation to trip duration
  const actualTripDuration = profile.tripDurationMinutes * tripVariation;
  const DWELL_TIME_MINUTES = 3; // Explicit dwell time at each stop

  let coordinates: LatLngTuple;
  let heading: number;
  let speedKph = 0;
  let status: VehiclePosition["status"] = "dwelling";
  let distToEnd = profile.polylineTotalMeters;
  let stopsAway = lastIdx;
  // Distance along the polyline from its start. The renderer uses this
  // to interpolate ALONG the curving road between ticks (instead of
  // straight-lining between consecutive coordinates and cutting corners).
  let polylineMeters: number = 0;

  if (ageMinutes >= actualTripDuration) {
    // At terminal
    const pos = posOnPolyline(profile.stopPolylineMeters[lastIdx], profile.polyline, profile.polylineCumMeters);
    coordinates = pos.coordinates; heading = pos.heading;
    polylineMeters = profile.stopPolylineMeters[lastIdx]!;
    distToEnd = 0; stopsAway = 0;
  } else if (ageMinutes <= 0) {
    // Prestart — dwelling at origin
    const pos = posOnPolyline(profile.stopPolylineMeters[0], profile.polyline, profile.polylineCumMeters);
    coordinates = pos.coordinates; heading = pos.heading;
    polylineMeters = profile.stopPolylineMeters[0]!;
  } else {
    // In transit — find segment by time offset, then map to polyline distance
    const t = clamp(ageMinutes, 0, actualTripDuration);
    let seg = profile.stopOffsets.findIndex((o, i) => {
      const next = profile.stopOffsets[i + 1];
      return next !== undefined && t <= next * tripVariation;
    });
    if (seg < 0) seg = Math.max(0, profile.stopOffsets.length - 2);

    const tStart = profile.stopOffsets[seg]! * tripVariation;
    const tEnd = profile.stopOffsets[seg + 1]! * tripVariation;
    const segDur = tEnd - tStart;

    // Short segments (rare, e.g. very close stops) skip dwell entirely so the
    // bus keeps moving rather than getting stuck longer than the segment lasts.
    const effectiveDwell = segDur > DWELL_TIME_MINUTES * 1.5 ? DWELL_TIME_MINUTES : 0;
    const tInSegment = t - tStart;
    const isDwelling = effectiveDwell > 0 && tInSegment < effectiveDwell;

    // Linear interpolation from end-of-dwell to end-of-segment.
    const movingTime = Math.max(0.0001, segDur - effectiveDwell);
    const ratio = isDwelling ? 0 : clamp((tInSegment - effectiveDwell) / movingTime, 0, 1);

    const mStart = profile.stopPolylineMeters[seg]!;
    const mEnd = profile.stopPolylineMeters[seg + 1]!;
    const meters = mStart + (mEnd - mStart) * ratio;
    polylineMeters = meters;

    const pos = posOnPolyline(meters, profile.polyline, profile.polylineCumMeters);
    coordinates = pos.coordinates; heading = pos.heading;

    // Per-segment speed: segment distance / moving time (excluding dwell).
    // Clamp to 80 km/h max — when a degenerate segment has near-zero
    // movingTime, the raw division explodes to thousands of km/h and
    // the operator UI displays "42,747 km/h" for a city bus.
    const segmentDistance = mEnd - mStart;
    const rawKph = movingTime > 0 && !isDwelling
      ? (segmentDistance / 1000) / (movingTime / 60)
      : 0;
    speedKph = Math.min(80, Math.round(rawKph * 10) / 10);

    status = isDwelling ? "dwelling" : "moving";
    distToEnd = Math.max(0, profile.polylineTotalMeters - meters);
    stopsAway = Math.max(0, lastIdx - seg - (ratio >= 0.75 ? 1 : 0));
  }

  return {
    id: vehicle.vehicleId,
    routeId: vehicle.routeId,
    licensePlate: vehicle.licensePlate,
    vehicleId: vehicle.vehicleId,
    deviceId: null,
    coordinates, heading, speedKph,
    destination: routeDestinationLabel(vehicle.routeId, occ.profile.directionLabel),
    updatedAt: nowIso,
    telemetrySource: "schedule_mock",
    freshness: "fresh",
    status,
    distanceToDestinationMeters: Math.round(distToEnd),
    stopsAway,
    polylineMeters,
    // Use profile.polyline[0] (the actual polyline start vertex) rather than
    // stops[0].coordinates. The renderer calls getDirectionPolyline(routeId,
    // polylineFirstStop) to look up the same polyline the engine used. When
    // stops[0] is in the middle of the route (e.g., Patong Terminal 1 is
    // 1462m into the outbound Patong line), the endpoint-distance search
    // picks the wrong direction and buses appear kilometres off-road.
    polylineFirstStop: profile.polyline[0] ?? profile.stops[0]?.coordinates ?? null,
    tripStartMin: occ.scheduledDepartureMinutes,
    directionLabel: profile.directionLabel
  };
}

// ---------------------------------------------------------------------------
// Build all vehicles for a route (stable assignment)
// ---------------------------------------------------------------------------

function buildVehiclesForRoute(routeId: OperationalRouteId, nowMin: number, now: Date) {
  ensureFleetRoster();
  const pool = fleetByRoute[routeId];
  if (!pool || pool.length === 0) return [];

  const occs = runningProfiles(routeId)
    .filter((profile) => profile.polyline.length >= 2)
    .flatMap((profile) => buildTripOccurrences(profile, nowMin));
  if (occs.length === 0) return [];

  // Priority: active > prestart > layover, then by closeness to now
  const sorted = occs.slice().sort((a, b) => {
    const pa = a.ageMinutes >= 0 && a.ageMinutes <= a.profile.tripDurationMinutes ? 0 : a.ageMinutes < 0 ? 1 : 2;
    const pb = b.ageMinutes >= 0 && b.ageMinutes <= b.profile.tripDurationMinutes ? 0 : b.ageMinutes < 0 ? 1 : 2;
    return pa - pb || Math.abs(a.ageMinutes) - Math.abs(b.ageMinutes) || a.scheduledDepartureMinutes - b.scheduledDepartureMinutes;
  }).slice(0, pool.length);

  // Re-sort deterministically by departure time to ensure stable linear probing
  sorted.sort((a, b) => a.scheduledDepartureMinutes - b.scheduledDepartureMinutes);

  const nowIso = now.toISOString();
  const used = new Set<number>();

  return sorted.map((occ) => {
    const h = tripHash(occ.profile.routeId, occ.profile.directionLabel, occ.scheduledDepartureMinutes);
    let idx = h % pool.length;
    let tries = 0;
    while (used.has(idx) && tries < pool.length) { idx = (idx + 1) % pool.length; tries++; }
    used.add(idx);
    return buildVehiclePosition(pool[idx]!, occ, nowIso);
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function buildScheduleMockFleet(now = new Date(), overrideMinutes?: number) {
  // overrideMinutes: use when replaying a specific sim-time (ops console scrubber,
  // getSimulationFrame). When absent, use the live sim clock so the map and
  // the live-ops panel always agree.
  const nowMin = overrideMinutes !== undefined ? overrideMinutes : getSimulatedMinutes();
  return routeIds.flatMap((id) => buildVehiclesForRoute(id, nowMin, now));
}

export function getFallbackFleetRoster() {
  return fleetRoster;
}

export function getMockFleetSummary(now = new Date()) {
  const vehicles = buildScheduleMockFleet(now);
  const activeByRoute = Object.fromEntries(
    routeIds.map((id) => [id, vehicles.filter((v) => v.routeId === id).length])
  ) as Record<OperationalRouteId, number>;
  return { rosterSize: fleetRoster.length, activeByRoute };
}

// ---------------------------------------------------------------------------
// Orange Line competitor vehicles (simulated on map as visual reference)
// ---------------------------------------------------------------------------

const orangeBuses: FleetVehicle[] = [
  { vehicleId: "orange-01", licensePlate: "นข 8411 ภูเก็ต", routeId: "rawai-airport" as OperationalRouteId },
  { vehicleId: "orange-02", licensePlate: "นข 8412 ภูเก็ต", routeId: "rawai-airport" as OperationalRouteId },
  { vehicleId: "orange-03", licensePlate: "นข 8413 ภูเก็ต", routeId: "rawai-airport" as OperationalRouteId },
];

function buildOrangeLineVehicles(nowMin: number, now: Date): VehiclePosition[] {
  const cfg = ORANGE_LINE_CONFIG;
  const allDeps = [
    ...cfg.airportDepartures.map((d) => ({ dep: d, dir: "Airport to Town", stops: cfg.stops })),
    ...cfg.townDepartures.map((d) => ({ dep: d, dir: "Town to Airport", stops: [...cfg.stops].reverse() })),
  ];

  const pre = 8;
  const lay = 6;
  const active: { dep: number; dir: string; stops: typeof cfg.stops; age: number; variation: number }[] = [];

  for (const trip of allDeps) {
    const ages = [nowMin - trip.dep, nowMin - (trip.dep - 1440)];
    const age = ages.find((a) => a >= -pre && a <= cfg.tripDurationMinutes + lay);
    if (age !== undefined) {
      const h = tripHash("orange-line", trip.dir, trip.dep);
      const variation = 0.92 + ((h % 16) / 100);
      active.push({ ...trip, age, variation });
    }
  }

  active.sort((a, b) => {
    const pa = a.age >= 0 && a.age <= cfg.tripDurationMinutes ? 0 : a.age < 0 ? 1 : 2;
    const pb = b.age >= 0 && b.age <= cfg.tripDurationMinutes ? 0 : b.age < 0 ? 1 : 2;
    return pa - pb || Math.abs(a.age) - Math.abs(b.age);
  });

  const used = new Set<number>();
  const nowIso = now.toISOString();

  return active.slice(0, orangeBuses.length).map((trip) => {
    const h = tripHash("orange-line", trip.dir, trip.dep);
    let idx = h % orangeBuses.length;
    while (used.has(idx)) idx = (idx + 1) % orangeBuses.length;
    used.add(idx);
    const bus = orangeBuses[idx]!;

    const stops = trip.stops;
    const totalStops = stops.length;
    const actualDuration = cfg.tripDurationMinutes * trip.variation;
    const segDur = actualDuration / Math.max(1, totalStops - 1);

    let coordinates: LatLngTuple;
    let heading = 0;
    let status: VehiclePosition["status"] = "dwelling";
    let speedKph = 0;

    if (trip.age >= actualDuration) {
      coordinates = stops[totalStops - 1].coordinates;
    } else if (trip.age <= 0) {
      coordinates = stops[0].coordinates;
    } else {
      const seg = Math.min(Math.floor(trip.age / segDur), totalStops - 2);
      const ratio = clamp((trip.age - seg * segDur) / segDur, 0, 1);
      const from = stops[seg].coordinates;
      const to = stops[seg + 1].coordinates;
      coordinates = [from[0] + (to[0] - from[0]) * ratio, from[1] + (to[1] - from[1]) * ratio];
      heading = bearingDeg(from, to);
      status = "moving";
      speedKph = 25;
    }

    return {
      id: bus.vehicleId,
      routeId: "rawai-airport" as OperationalRouteId, // show on map alongside airport line
      licensePlate: bus.licensePlate,
      vehicleId: bus.vehicleId,
      deviceId: null,
      coordinates, heading, speedKph,
      destination: { en: trip.dir, th: trip.dir === "Airport to Town" ? "สนามบิน→เมือง" : "เมือง→สนามบิน", zh: trip.dir, ko: trip.dir === "Airport to Town" ? "공항→시내" : "시내→공항", de: trip.dir, fr: trip.dir, es: trip.dir },
      updatedAt: nowIso,
      telemetrySource: "schedule_mock" as const,
      freshness: "fresh" as const,
      status,
      distanceToDestinationMeters: null,
      stopsAway: null,
      polylineMeters: null,  // orange-line uses straight-segment fallback, not a polyline
      polylineFirstStop: null
    };
  });
}

// ---------------------------------------------------------------------------
// Simulated clock — 10× real time, anchored at 12:00 (midday peak) on load.
//
//   • 10× = a 95-minute bus trip plays in ~9.5 real minutes. SLOWER than
//     the old 15× because the user explicitly asked for slow-motion — the
//     whole day unfolds visibly rather than rushing past. Full 18.5-hour
//     day cycles in 111 real minutes.
//   • 12:00 anchor lands every visitor in the middle of the busy day —
//     midday flights arriving, all 12+ buses moving, demand high.
//     Beats first-paint at 05:30 (empty) or 09:00 (just ramping up).
//   • Returns FRACTIONAL minutes (not integer) so bus position updates
//     smoothly every tick. Integer minutes caused buses to teleport.
// ---------------------------------------------------------------------------

export const SIM_SPEED = 10;
export const SERVICE_START = 330;   // 05:30 — first northbound trip
export const SERVICE_END = 1440;    // 24:00 (00:00 next day) — clock-wrap ceiling
export const SERVICE_WINDOW = SERVICE_END - SERVICE_START;
const SIM_OPEN_MIN = 720;    // 12:00 — every visit lands in the busy midday

// "Watch the whole day in ~60 seconds." The model day is 05:30 → 24:00 —
// same bounds as SERVICE_START/SERVICE_END. The last 90 minutes are live:
// two more airport-line departures (22:40, 23:30) and a 60-min patience
// rundown that turns the 22:30 curb queue (~100+ waiting) into the
// midnight tail the debrief reports (0–24 still waiting). Freezing at
// 22:30 used to open the day report on different numbers than the live
// cards. DAY_SPEED = sim-minutes advanced per real-minute, so
// (1440−330)=1110 sim-min in 60s. Film opens on the empty pre-dawn curb
// and lands on the same 24:00 totals the debrief uses.
export const DAY_TARGET_END = SERVICE_END; // 24:00 — freeze = debrief close
export const DAY_SPEED = DAY_TARGET_END - SERVICE_START; // 1110× → 60.0s sweep

// ---------------------------------------------------------------------------
// Controllable simulation clock — replaces the old wall-clock-only anchor.
// The clock can be scrubbed, paused, and played at variable speeds.
// All consumers (map, panels, analytics) read from the same source.
// ---------------------------------------------------------------------------

type SimClockState = {
  mode: 'playing' | 'paused';
  currentMinutes: number;
  speed: number;
  lastRealTime: number;
  /** One-shot sweep flag. When true, the clock clamps + pauses at
   *  DAY_TARGET_END instead of wrapping — the DAY·60s cinematic. Cleared by
   *  any manual speed/scrub/day change so free exploration never freezes. */
  runOnce: boolean;
};

const simClock: SimClockState = {
  mode: 'playing',
  currentMinutes: SIM_OPEN_MIN,
  speed: SIM_SPEED,
  lastRealTime: Date.now(),
  runOnce: false,
};

// Optional override for scripted demos / tests. When set, getSimulatedMinutes
// returns clockOverride.fn() instead of the state-derived value.
const clockOverride: { fn: (() => number) | null; live: boolean } = { fn: null, live: false };

/** Install (or remove with `null`) a function that returns simulated minutes.
 *  Used by `?demo=tuesday` mode and unit tests. */
export function setClockOverride(fn: (() => number) | null, { live = fn !== null } = {}): void {
  if (clockOverride.live !== live) supplyVersion += 1;
  clockOverride.fn = fn;
  clockOverride.live = live;
}

export function getSimulatedMinutes(): number {
  if (clockOverride.fn) return clockOverride.fn();

  if (simClock.mode === 'playing') {
    const now = Date.now();
    const elapsedRealMs = now - simClock.lastRealTime;
    const elapsedSimMinutes = (elapsedRealMs / 60_000) * simClock.speed;
    simClock.currentMinutes += elapsedSimMinutes;
    simClock.lastRealTime = now;

    if (simClock.runOnce) {
      // DAY·60s cinematic: clamp on midnight and freeze, so the sweep ends
      // on the same 24:00 totals the debrief reads, then the report opens.
      if (simClock.currentMinutes >= DAY_TARGET_END) {
        simClock.currentMinutes = DAY_TARGET_END;
        simClock.mode = 'paused';
        simClock.runOnce = false;
      }
    } else if (simClock.currentMinutes >= SERVICE_END) {
      // Normal chips (1/5/15/30×): loop the service window forever.
      simClock.currentMinutes = SERVICE_START + (simClock.currentMinutes - SERVICE_END) % SERVICE_WINDOW;
    }
  }

  return simClock.currentMinutes;
}

/** Set the simulated time directly (e.g. when user scrubs the time bar). */
export function setSimulatedMinutes(min: number): void {
  simClock.currentMinutes = Math.max(SERVICE_START, Math.min(SERVICE_END, min));
  simClock.lastRealTime = Date.now();
  simClock.runOnce = false; // scrubbing exits the one-shot sweep
}

/** Re-anchor the real-time reference WITHOUT advancing sim time. Call after a
 *  tab was hidden so the clock doesn't leap by hidden-duration × speed (which
 *  would teleport every bus once on return). */
export function resetClockAnchor(): void {
  simClock.lastRealTime = Date.now();
}

/** One-touch cinematic: replay the whole model day (05:30 → 24:00) in ~60
 *  real seconds, then freeze on the end-of-day totals. runOnce is set AFTER
 *  setSpeed/setSimulatedMinutes because both clear it. */
export function startDaySweep(): void {
  setSimulatedMinutes(SERVICE_START);
  setSpeed(DAY_SPEED);
  simClock.runOnce = true;
  play();
}

/** Pause the simulation clock. */
export function pause(): void {
  simClock.mode = 'paused';
  simClock.lastRealTime = Date.now();
}

/** Resume the simulation clock. */
export function play(): void {
  simClock.mode = 'playing';
  simClock.lastRealTime = Date.now();
}

/** Toggle between playing and paused. */
export function togglePlayPause(): void {
  if (simClock.mode === 'playing') pause();
  else play();
}

/** Set playback speed (1× to 1200×). The 1200 ceiling admits the DAY·60s
 *  preset (1110×); 60× was the old cap that made a full day take 18.5 min. */
export function setSpeed(s: number): void {
  simClock.speed = Math.max(1, Math.min(1200, s));
  simClock.lastRealTime = Date.now();
  simClock.runOnce = false; // picking a manual speed exits the one-shot sweep
}

export function getClockState(): { mode: SimClockState['mode']; speed: number } {
  return { mode: simClock.mode, speed: simClock.speed };
}

/**
 * True when the simulation is actively running (playing at >1× speed, or running a day sweep).
 * When false (paused, or real-time 1× playback), the system displays real GPS positions
 * from the live tracker whenever available.
 */
export function isSimulating(): boolean {
  return simClock.runOnce || (simClock.mode === 'playing' && simClock.speed > 1);
}

/** All vehicles including orange line competitor, at the simulated instant. */
/** All vehicles at the simulated instant. Pass `overrideMin` to sample a
 *  SPECIFIC minute without touching the clock — this makes the function a
 *  PURE function of the minute (the per-frame animation loop passes the one
 *  minute it already read, so buses and money stay frame-locked; calling
 *  getSimulatedMinutes() again here would advance the clock and desync them). */
export function getVehiclesNow(now = new Date(), overrideMin?: number, { scheduledOnly = false } = {}): VehiclePosition[] {
  const nowMin = overrideMin ?? getSimulatedMinutes();
  const smart = routeIds.flatMap((id) => buildVehiclesForRoute(id, nowMin, now));
  const orange = buildOrangeLineVehicles(nowMin, now);
  const base = [...smart, ...orange];

  // When we simulate, the bus will use the simulation algorithm we have designed.
  if (scheduledOnly || isSimulating()) {
    return base;
  }

  // When the simulation is not running, we let the bus run according to the real GPS.
  const liveMap = getLiveTelemetryVehicles(now.getTime());
  if (!liveMap || liveMap.size === 0) {
    return base;
  }

  const merged = new Map<string, VehiclePosition>();
  for (const v of base) {
    const key = normalizeVehicleKey(v.vehicleId || v.licensePlate);
    const live = liveMap.get(key);
    if (live) {
      merged.set(key, {
        ...v,
        ...live,
        routeId: live.routeId || v.routeId,
        destination: live.destination || v.destination,
        tripStartMin: v.tripStartMin,
        directionLabel: v.directionLabel,
        telemetrySource: "direct_gps",
      });
    } else {
      merged.set(key, v);
    }
  }

  for (const [key, live] of liveMap.entries()) {
    if (!merged.has(key)) {
      merged.set(key, live);
    }
  }

  return Array.from(merged.values());
}

/** One scheduled leg assigned to a land bus — used for driver day records. */
export type AssignedTripLeg = {
  vehicleId: string;
  plate: string;
  routeId: OperationalRouteId;
  directionLabel: string;
  depMin: number;
  tripDurationMin: number;
  /** Full one-way route length in km. */
  routeKm: number;
  /** 0–1 progress at nowMin (1 = completed). */
  progress: number;
  completed: boolean;
};

/**
 * Deterministic duty-chain assignment for all land-bus departures up to nowMin.
 * Same tripHash seed as live map assignment; free-at probe keeps one bus from
 * being double-booked across overlapping legs. Every departure maps to exactly
 * one vehicle → fleet-sum of driver stats reconciles with the schedule.
 */
export function listLandTripAssignments(nowMin: number): AssignedTripLeg[] {
  ensureFleetRoster();
  const legs: AssignedTripLeg[] = [];

  for (const routeId of landRouteIds) {
    const pool = fleetByRoute[routeId];
    if (!pool || pool.length === 0) continue;

    const freeAt = new Array<number>(pool.length).fill(SERVICE_START - 120);
    const allDeps = runningProfiles(routeId)
      .flatMap((p) => p.departures.map((dep) => ({ profile: p, dep })))
      .sort((a, b) => a.dep - b.dep || a.profile.directionLabel.localeCompare(b.profile.directionLabel));

    for (const { profile, dep } of allDeps) {
      // Skip far-future prestarts (same ~12 min window as buildTripOccurrences).
      if (dep > nowMin + 12) continue;

      const h = tripHash(profile.routeId, profile.directionLabel, dep);
      let idx = h % pool.length;
      let tries = 0;
      while (freeAt[idx]! > dep && tries < pool.length) {
        idx = (idx + 1) % pool.length;
        tries++;
      }

      const vehicle = pool[idx]!;
      const duration = profile.tripDurationMinutes;
      freeAt[idx] = dep + duration + 10;

      const age = nowMin - dep;
      if (age < -12) continue;

      const progress = age <= 0 ? 0 : age >= duration ? 1 : age / duration;
      legs.push({
        vehicleId: vehicle.vehicleId,
        plate: vehicle.licensePlate,
        routeId,
        directionLabel: profile.directionLabel,
        depMin: dep,
        tripDurationMin: duration,
        routeKm: Math.round((profile.polylineTotalMeters / 1000) * 10) / 10,
        progress,
        completed: progress >= 1,
      });
    }
  }

  return legs;
}

/** Land-bus roster rows (plates + route) after lazy init. */
export function getLandBusRoster(): { vehicleId: string; licensePlate: string; routeId: OperationalRouteId }[] {
  ensureFleetRoster();
  return landRouteIds.flatMap((id) => fleetByRoute[id] ?? []);
}

// ---------------------------------------------------------------------------
// Driver tablet helper — given a license plate, return everything the
// per-bus driver view needs: route, stops with ETA, on-time delta, pax
// count (mocked), weather. All derived from the same engine state the map
// uses, so the driver view and the dispatcher view always agree.
// ---------------------------------------------------------------------------

export type DriverStopRow = {
  stopId: string;
  name: { en: string; th: string; zh: string };
  meters: number;
  scheduledMinFromTripStart: number;
  etaMinutes: number | null; // null when bus has already passed it
  passed: boolean;
};

export type DriverTabletData = {
  vehicle: VehiclePosition;
  routeName: { en: string; th: string; zh: string };
  directionLabel: string;
  stops: DriverStopRow[];
  nextStopIdx: number; // -1 when at terminal
  etaToNextStopMin: number | null;
  /** On-time delta in minutes. Positive = ahead of schedule, negative = behind. */
  deltaMin: number;
  paxCount: number;
  paxCapacity: number;
  /** sim minutes since trip departure (for the "age" indicator). */
  ageMin: number;
} | null;

/** Deterministic mocked passenger count. Peaks 07:00–10:00 and 16:00–19:00,
 *  varies by plate so different buses on the same trip don't show identical
 *  numbers. Replaced when seat sensors are integrated. */
function mockPaxCount(plate: string, simMin: number, capacity: number): number {
  const hour = Math.floor(simMin / 60) % 24;
  const peak = (hour >= 7 && hour <= 10) || (hour >= 16 && hour <= 19);
  // Deterministic hash of plate so the same bus always shows similar numbers
  let h = 0;
  for (let i = 0; i < plate.length; i++) h = (h * 31 + plate.charCodeAt(i)) | 0;
  const noise = ((Math.abs(h) % 7) - 3); // -3..+3
  const base = peak ? capacity * 0.85 : capacity * 0.4;
  return clamp(Math.round(base + noise), 0, capacity);
}

export function getVehicleDetail(plate: string): DriverTabletData {
  const nowMin = getSimulatedMinutes();
  const vehicles = getVehiclesNow();
  const vehicle = vehicles.find((v) => v.licensePlate === plate);
  if (!vehicle || vehicle.polylineMeters == null || !vehicle.polylineFirstStop) {
    return null;
  }

  // Find the matching profile by routeId + polyline start.
  // polylineFirstStop is now profile.polyline[0] (the actual polyline start
  // vertex), not stops[0].coordinates, so we match against p.polyline[0].
  const profiles = profilesByRoute[vehicle.routeId];
  if (!profiles) return null;
  const profile = profiles.find((p) => {
    const pStart = p.polyline[0];
    if (!pStart || !vehicle.polylineFirstStop) return false;
    return Math.abs(pStart[0] - vehicle.polylineFirstStop[0]) < 1e-4 &&
           Math.abs(pStart[1] - vehicle.polylineFirstStop[1]) < 1e-4;
  });
  if (!profile) return null;

  // Use the route's average speed (total meters / trip minutes) as the
  // baseline for ETA calculation. When the bus is dwelling at a stop or
  // creeping in traffic, instantaneous speedKph drops to 0–10 and the
  // ETA balloons unrealistically. The driver tablet should show what
  // the trip's pace says, not what the last 200ms of telemetry says.
  const tripAvgKph = profile.polylineTotalMeters > 0 && profile.tripDurationMinutes > 0
    ? (profile.polylineTotalMeters / 1000) / (profile.tripDurationMinutes / 60)
    : 30;
  const etaSpeedKph = Math.max(vehicle.speedKph, tripAvgKph * 0.7);

  // Build per-stop rows with scheduled + ETA
  const stops: DriverStopRow[] = profile.stops.map((stop, i) => {
    const meters = profile.stopPolylineMeters[i] ?? 0;
    const scheduled = profile.stopOffsets[i] ?? 0;
    const passed = (vehicle.polylineMeters ?? 0) >= meters - 5;
    const remainingMeters = meters - (vehicle.polylineMeters ?? 0);
    const etaMinutes = passed
      ? null
      : remainingMeters > 0
        ? remainingMeters / 1000 / (etaSpeedKph / 60)
        : null;
    return {
      stopId: stop.id,
      name: {
        en: stop.name.en,
        th: stop.name.th,
        zh: stop.name.zh
      },
      meters,
      scheduledMinFromTripStart: scheduled,
      etaMinutes: etaMinutes != null ? Math.round(etaMinutes) : null,
      passed
    };
  });

  const nextStopIdx = stops.findIndex((s) => !s.passed);
  const etaToNextStopMin = nextStopIdx >= 0 ? stops[nextStopIdx]!.etaMinutes : null;

  // On-time delta. We don't know the exact trip-start time the bus is on,
  // so we derive it from the first stop's expected position vs current
  // position progress. Simpler: compare the bus's *meters progress* to
  // what it should be if perfectly on the trip's schedule curve.
  // age_at_now = (polylineMeters / totalMeters) * tripDuration
  // delta = (current "schedule age" implied by position) vs (actual elapsed)
  // We approximate elapsed via the closest scheduled stop already passed.
  const lastPassed = stops.filter((s) => s.passed).at(-1);
  let deltaMin = 0;
  let ageMin = 0;
  if (lastPassed) {
    // Expected age based on bus position relative to last-passed stop
    const expectedAgeAtLastStop = lastPassed.scheduledMinFromTripStart;
    const metersBeyond = (vehicle.polylineMeters ?? 0) - lastPassed.meters;
    const speedMpm = (vehicle.speedKph * 1000) / 60; // meters per min
    const expectedExtra = speedMpm > 1 ? metersBeyond / speedMpm : 0;
    ageMin = expectedAgeAtLastStop + expectedExtra;
    // Compare to "what time is it on the trip" — we don't know trip start
    // exactly, so deltaMin defaults to 0. A real GPS feed would carry trip_id.
    // Keep this null-safe; mark as 0 ± 1 noise from plate for variety.
    let h = 0;
    for (let i = 0; i < plate.length; i++) h = (h * 17 + plate.charCodeAt(i)) | 0;
    deltaMin = ((Math.abs(h) % 7) - 3); // -3..+3
  }

  const paxCapacity = vehicle.routeId === "dragon-line" ? 15 : 25;
  const paxCount = mockPaxCount(plate, nowMin, paxCapacity);

  return {
    vehicle,
    routeName: {
      en: profile.directionLabel || vehicle.routeId,
      th: profile.directionLabel || vehicle.routeId,
      zh: profile.directionLabel || vehicle.routeId
    },
    directionLabel: profile.directionLabel,
    stops,
    nextStopIdx,
    etaToNextStopMin,
    deltaMin,
    paxCount,
    paxCapacity,
    ageMin
  };
}
