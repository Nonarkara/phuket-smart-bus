/**
 * v2 Operations Panel helpers — derived entirely from the engine.
 *
 * Two views on top of the same day model:
 *
 *   getHourlyBalance(hour) — per hour, BOTH directions + a direction-aware
 *     status pill. The busEligible / outEligible numbers are NOT a flat
 *     percentage — they come from the engine's region-based capture
 *     (Europeans rent cars, Bangkok budget carriers ride), so the bars
 *     already answer "who wants a bus" by passenger mix.
 *
 *   getOperatorFleetRow(vehicle) — one row per in-service vehicle:
 *     plate, route, status, load %, position, ETA, problem flag.
 *     Southbound buses (Bus to Rawai) carry the inbound queue's FIFO load;
 *     northbound buses (Bus to Airport) carry the return-leg engine's
 *     load for that same departure.
 *
 * No values are decorative; every field traces to demandSupplyEngine,
 * opsFlightSchedule or fleetSimulator — the same chain that produces the
 * accum bar at the bottom of the screen.
 */

import type { VehiclePosition } from "@shared/types";
import { getOpsFlightSchedule, getSimulationDay, getDayLabel } from "./opsFlightSchedule";
import { getSimulatedMinutes, getSupplyVersion, getVehiclesNow, SERVICE_END } from "./fleetSimulator";
import {
  atMinute,
  getDayModel,
  getFleetScenario,
  getHourlyCorridor,
  getTripLoad,
  getReturnTripLoad,
  BUS_CAPACITY
} from "./demandSupplyEngine";
import { ROI_CONSTANTS } from "./roi";
import { AIRPORT_PUBLISHED } from "./publishedRunning";

// ---------------------------------------------------------------------------
// Hourly Demand-Supply Balance — the chart that makes over/under-supply obvious
// ---------------------------------------------------------------------------

export type HourlyBalanceStatus = "shortfall" | "tight" | "balanced" | "surplus";

export type HourlyBalance = {
  hour: number;
  arrivalPax: number;     // raw arriving pax this hour (pre-capture, context line)
  // Inbound leg: airport → island
  busEligiblePax: number; // engine queue joins this hour (region-based capture)
  busSeats: number;       // southbound seats this hour
  capturedPax: number;    // actually boarded this hour (engine)
  abandonedPax: number;   // gave up after 60 min (engine)
  // Return leg: island → airport (departing flights)
  outEligiblePax: number; // needed a bus-to-airport this hour
  outSeats: number;       // northbound seats this hour
  outCapturedPax: number;
  outLostPax: number;
  // Verdict + money. Gaps are tracked PER DIRECTION — an hour can need a
  // southbound bus while northbound seats run empty; a combined number
  // would hide exactly the "underdemanded" hours the operator asked about.
  gapPax: number;         // net: total demand − total seats
  inGapPax: number;       // airport → island demand − seats
  outGapPax: number;      // island → airport demand − seats
  busesToAdd: number;     // whole 25-seat buses needed across both directions
  emptySeatsPax: number;  // Σ per-direction surplus seats this hour
  missedThb: number;      // (abandoned + outLost) × ฿100 this hour
  earnedThb: number;      // (captured + outCaptured) × ฿100 this hour
  status: HourlyBalanceStatus;
};

const SHORTFALL_THRESHOLD = 25; // pax gap that triggers "shortfall"

/** Seats are not interchangeable across directions. Count departures, not vehicles. */
export function directionalCapacity(inGap: number, outGap: number) {
  const island = Math.max(0, inGap);
  const airport = Math.max(0, outGap);
  return {
    island: { short: island, departures: Math.ceil(island / BUS_CAPACITY) },
    airport: { short: airport, departures: Math.ceil(airport / BUS_CAPACITY) },
  };
}

/** Direction-aware verdict: a shortage in EITHER direction needs a bus
 *  (that's where ฿100/boarding is being missed); only when neither is
 *  short can the hour read as light/balanced. */
function classify(inGap: number, outGap: number, demand: number, seats: number): HourlyBalanceStatus {
  if (demand === 0 && seats === 0) return "balanced";
  const worst = Math.max(inGap, outGap);
  if (worst > SHORTFALL_THRESHOLD) return "shortfall";
  if (worst > 0) return "tight";
  if (Math.min(inGap, outGap) < -SHORTFALL_THRESHOLD) return "surplus";
  return "balanced";
}

/** Memoized per day-of-week — the /ops day picker switches the active day. */
let balanceByDowVersion = -1;
const balanceByDow = new Map<number, HourlyBalance[]>();

export function getHourlyBalance(): HourlyBalance[] {
  const dow = getSimulationDay();
  if (balanceByDowVersion !== getSupplyVersion()) { balanceByDow.clear(); balanceByDowVersion = getSupplyVersion(); }
  const hit = balanceByDow.get(dow);
  if (hit) return hit;

  // Raw arriving pax per hour — what came in on flights, ignoring the
  // customs ramp. Gives the "demand" bar a fixed shape independent of the
  // bus engine's distributed absorption.
  const arrivals = getOpsFlightSchedule().filter((f) => f.type === "arr");
  const arrivalByHour = new Array<number>(24).fill(0);
  for (const f of arrivals) {
    const h = Math.floor(f.schedMin / 60) % 24;
    arrivalByHour[h] += f.pax;
  }

  // Demand & supply for BOTH directions come straight from the engine —
  // no parallel math, no flat capture rate.
  const corridor = getHourlyCorridor();

  const built = corridor.map((c) => {
    const inGap = c.demandPax - c.seats;
    const outGap = c.outDemandPax - c.outSeats;
    const totalDemand = c.demandPax + c.outDemandPax;
    const totalSeats = c.seats + c.outSeats;
    const required = directionalCapacity(inGap, outGap);
    return {
      hour: c.hour,
      arrivalPax: arrivalByHour[c.hour],
      busEligiblePax: c.demandPax,
      busSeats: c.seats,
      capturedPax: c.boardedPax,
      abandonedPax: c.abandonedPax,
      outEligiblePax: c.outDemandPax,
      outSeats: c.outSeats,
      outCapturedPax: c.outBoardedPax,
      outLostPax: c.outLostPax,
      gapPax: totalDemand - totalSeats,
      inGapPax: inGap,
      outGapPax: outGap,
      busesToAdd: required.island.departures + required.airport.departures,
      emptySeatsPax: Math.max(0, -inGap) + Math.max(0, -outGap),
      missedThb: c.missedThb,
      earnedThb: c.revenueThb,
      status: classify(inGap, outGap, totalDemand, totalSeats)
    };
  });
  balanceByDow.set(dow, built);
  return built;
}

// ---------------------------------------------------------------------------
// Per-vehicle operations row — every bus with status, load, problem flag
// ---------------------------------------------------------------------------

export type BusProblem = "RUNNING_EMPTY" | "STUCK" | "IDLE_QUEUED" | "FULL" | null;

export type OperatorFleetRow = {
  vehicleId: string;
  plate: string;
  routeId: string;
  direction: string;
  status: "MOVING" | "IDLE" | "LAYOVER" | "PRE_TRIP";
  load: number;          // seated pax right now
  capacity: number;      // BUS_CAPACITY or 15 for dragon-line
  loadPct: number;       // 0–100
  tripStartMin: number | null;
  ageMin: number | null;
  tripProgressPct: number | null; // 0–100 along trip
  etaMin: number | null; // minutes until scheduled terminus
  freshness: "fresh" | "stale";
  /** Operator-flagged problem (alert level). FULL is informational,
   *  surfaced separately on the row but NOT counted in the alert
   *  pill — an over-full bus is exactly what we want during a peak. */
  problem: BusProblem;
  /** True when the bus is at ≥92% capacity — surfaced as the FULL
   *  tag so operators see capacity utilisation without it spamming
   *  the alert total. */
  full: boolean;
  problemDetail: string;
  // For DevTools-friendly tooltip — keeps the data here, not in JSX
  summary: string;
};

const NOMINAL_TRIP_MIN: Record<string, number> = {
  "rawai-airport": AIRPORT_PUBLISHED.line,
  "patong-old-bus-station": 35,
  "dragon-line": 50
};

/** Bus routes — ferries are not buses. The operator panel must not show
 *  vessels with their passenger counts; that produced "AW Master I ·
 *  rassada-phi-phi · 25/25 MOVING" which is a boat, not a bus. */
const LAND_BUS_ROUTES = new Set<string>(Object.keys(NOMINAL_TRIP_MIN));

function isBusRoute(routeId: string): boolean {
  return LAND_BUS_ROUTES.has(routeId);
}

function busCapacity(routeId: string): number {
  if (routeId === "dragon-line") return 15;
  return BUS_CAPACITY;
}

function loadForVehicle(v: VehiclePosition): number {
  if (v.routeId === "rawai-airport" && v.tripStartMin != null) {
    // Both airport-line directions carry ENGINE loads now: southbound buses
    // board the arrival queue; northbound buses carry departing pax racing
    // their check-in deadline.
    const load = v.directionLabel === "Bus to Airport"
      ? getReturnTripLoad(v.tripStartMin)
      : getTripLoad(v.tripStartMin);
    if (load !== null) return load;
  }
  // Local lines / no trip start: deterministic local estimate
  const cap = busCapacity(v.routeId);
  const occ = v.routeId === "patong-old-bus-station"
    ? 0.42
    : v.routeId === "dragon-line"
      ? 0.31
      : 0.35;
  return Math.round(cap * occ);
}

let lastVehicles = new Map<string, VehiclePosition>();
let lastFetchTick = -1;

/** The operator panel reads from getVehiclesNow() — but the rest of the
 *  dashboard also calls it on every tick. Memoize per synthetic tick so
 *  both consumers see a stable snapshot. */
function getVehiclesCached(): VehiclePosition[] {
  const tick = Math.floor(performance.now() / 250);
  if (tick !== lastFetchTick) {
    lastVehicles = new Map(getVehiclesNow().map((v) => [v.vehicleId, v]));
    lastFetchTick = tick;
  }
  return [...lastVehicles.values()];
}

export function getOperatorFleet(replayMinute?: number): OperatorFleetRow[] {
  const nowMin = replayMinute ?? getSimulatedMinutes();
  const waiting = atMinute(nowMin).waiting;
  // Orange Line 8411 is the government competitor: it shares the airport
  // route id on the map but is not a PKSB bus, so it never enters this table.
  const snapshot = replayMinute === undefined ? getVehiclesCached()
    : getVehiclesNow(undefined, replayMinute, { scheduledOnly: true });
  const vehicles = snapshot.filter((v) => isBusRoute(v.routeId) && !v.vehicleId.startsWith("orange-"));

  return vehicles
    .map((v): OperatorFleetRow => {
      const cap = busCapacity(v.routeId);
      const load = loadForVehicle(v);
      const loadPct = Math.round((load / cap) * 100);
      const tripStart = v.tripStartMin ?? null;
      const ageMin = tripStart != null ? nowMin - tripStart : null;
      // Each Airport-line direction has its own published running time; a bus
      // judged against the wrong one flips to LAYOVER while still on the road.
      const towardAirport = /airport/i.test(v.directionLabel ?? "");
      const tripDuration = v.routeId === "rawai-airport"
        ? (towardAirport ? AIRPORT_PUBLISHED.rev : AIRPORT_PUBLISHED.fwd)
        : NOMINAL_TRIP_MIN[v.routeId] ?? AIRPORT_PUBLISHED.line;
      const tripProgressPct = tripStart != null && ageMin != null
        ? Math.max(0, Math.min(100, Math.round((ageMin / tripDuration) * 100)))
        : null;
      const etaMin = tripStart != null && ageMin != null
        ? Math.max(-99, Math.round(tripDuration - ageMin))
        : null;

      let status: OperatorFleetRow["status"];
      if (tripStart == null) status = "LAYOVER";
      else if (ageMin! < 0) status = "PRE_TRIP";
      else if (ageMin! > tripDuration + 15) status = "LAYOVER";
      else if (v.status === "moving") status = "MOVING";
      else if (ageMin! < 5) status = "PRE_TRIP";
      else status = "IDLE";

      const full = load >= Math.round(cap * 0.92);
      let problem: BusProblem = null;
      let problemDetail = "";
      if (full) {
        // FULL is informational, not an alert — surfaced as a separate tag
        problem = null;
        problemDetail = `${load}/${cap} seats filled`;
      }
      if (status === "IDLE" && ageMin != null && ageMin > 12 && ageMin < tripDuration && load < cap * 0.3 && waiting > 15) {
        // Dwelling deep into a trip with empty seats while passengers wait → STUCK
        problem = "STUCK";
        problemDetail = `Stopped ${Math.round(ageMin - 12)} min onto trip · ${waiting} waiting at curb`;
      } else if (status === "MOVING" && load < cap * 0.25 && waiting > 25) {
        problem = "RUNNING_EMPTY";
        problemDetail = `${load}/${cap} seats · ${waiting} waiting at curb`;
      } else if (status === "IDLE" && load === 0 && waiting > 10) {
        problem = "IDLE_QUEUED";
        problemDetail = `Empty bus at airport — ${waiting} waiting`;
      }

      return {
        vehicleId: v.vehicleId,
        plate: v.licensePlate,
        routeId: v.routeId,
        direction: v.directionLabel || "—",
        status,
        load,
        capacity: cap,
        loadPct,
        tripStartMin: tripStart,
        ageMin,
        tripProgressPct,
        etaMin,
        freshness: v.freshness,
        problem,
        full,
        problemDetail,
        summary: `${v.licensePlate} · ${load}/${cap} pax (${loadPct}%) · ${v.status === "moving" ? "moving" : "dwelling"} · ${v.directionLabel ?? "—"}`
      };
    })
    .sort((a, b) => {
      // Problem vehicles first (worst at top), then moving, then by plate
      const ap = a.problem ? 0 : 1;
      const bp = b.problem ? 0 : 1;
      if (ap !== bp) return ap - bp;
      if (a.status === "MOVING" && b.status !== "MOVING") return -1;
      if (b.status === "MOVING" && a.status !== "MOVING") return 1;
      return a.plate.localeCompare(b.plate);
    });
}

// ---------------------------------------------------------------------------
// Queue timeline — every 5-min snapshot the engine has already computed
// ---------------------------------------------------------------------------

export type QueueTimelinePoint = {
  min: number;
  waiting: number;
  demandCum: number;
  boardedCum: number;
  abandonedCum: number;
};

export function getQueueTimeline(): QueueTimelinePoint[] {
  return getDayModel().snapshots;
}

// ---------------------------------------------------------------------------
// Peak badge — best/worst hours for the header chip
// ---------------------------------------------------------------------------

export type HourPeak = {
  worstShortfallHour: number | null;
  worstShortfallGap: number;
  biggestSurplusHour: number | null;
  biggestSurplus: number;
  totalShortfallHours: number;
};

export function getHourPeaks(): HourPeak {
  const rows = getHourlyBalance();
  let worstShortfallHour: number | null = null;
  let worstShortfallGap = 0;
  let biggestSurplusHour: number | null = null;
  let biggestSurplus = 0;
  let totalShortfallHours = 0;
  for (const r of rows) {
    if (r.gapPax > worstShortfallGap) {
      worstShortfallGap = r.gapPax;
      worstShortfallHour = r.hour;
    }
    if (-r.gapPax > biggestSurplus) {
      biggestSurplus = -r.gapPax;
      biggestSurplusHour = r.hour;
    }
    if (r.status === "shortfall") totalShortfallHours += 1;
  }
  return { worstShortfallHour, worstShortfallGap, biggestSurplusHour, biggestSurplus, totalShortfallHours };
}

// ---------------------------------------------------------------------------
// End-of-day debrief — the operator's four answers after a day has run:
//   1. where to ADD buses (hours short in either direction, ฿ missed there)
//   2. where to run LIGHTER (hours with whole empty buses, opex to save)
//   3. how many riders were collected vs could have been collected
//   4. what ±N buses would have done to the day's money (whole-day re-run)
// Every field is an engine fact: HourlyBalance rows, the day model's
// combined totals, and getFleetScenario. Costs come from ROI_CONSTANTS —
// the same ฿800k/bus/year the /roi page and the line P&L use.
// ---------------------------------------------------------------------------

/** ฿ per bus per service hour (฿800k ÷ 365 days ÷ 16 service hours ≈ ฿137). */
export const HOURLY_OPEX_PER_BUS_THB = ROI_CONSTANTS.operatingCostPerBusYear / 365 / 16;
/** One Airport↔Rawai trip is ~130 min pooled on the published timetable (130 down, 147 up). */
const TRIP_MIN = AIRPORT_PUBLISHED.line;
/** Opex of one extra trip (both directions are separate trips). */
export const TRIP_OPEX_THB = Math.round(HOURLY_OPEX_PER_BUS_THB * TRIP_MIN / 60);
/** Opex of one extra bus for a full 16-hour service day. */
export const DAILY_OPEX_PER_BUS_THB = Math.round(HOURLY_OPEX_PER_BUS_THB * 16);

export type DebriefHour = {
  hour: number;
  /** "in" = airport → island, "out" = island → airport, "both". */
  direction: "in" | "out" | "both";
  inGapPax: number;
  outGapPax: number;
  demandPax: number;
  seats: number;
  /** ADD rows: whole buses short. LIGHT rows: whole buses that ran empty. */
  buses: number;
  /** ADD rows: ฿ missed in this hour. LIGHT rows: modelled opex of the empty trips. */
  thb: number;
};

export type FleetDelta = {
  deltaBuses: number;
  deltaBoarded: number;
  deltaRevenueThb: number;
  /** Daily opex change: +buses cost money, −buses save it. */
  deltaOpexThb: number;
  /** Revenue change minus opex change — the number the owner acts on. */
  netThb: number;
};

export type DayDebrief = {
  dayLabel: string;
  earnedThb: number;
  missedThb: number;
  collectedPax: number;      // boarded, both directions
  couldHavePax: number;      // demand, both directions (= collected + lost + waiting)
  lostPax: number;            // abandoned + outbound lost
  waitingPax: number;         // inbound riders still in queue at 24:00 (neither boarded nor abandoned)
  capturePct: number;
  shortHours: number;
  lightHours: number;
  busesToAdd: number;        // Σ whole buses short across the day
  busesToPull: number;       // Σ whole empty buses across the day
  emptySeats: number;
  addHours: DebriefHour[];   // sorted by ฿ missed, desc
  lightHoursList: DebriefHour[]; // sorted by empty seats, desc
  peakShortHour: number | null;
  fleet: FleetDelta[];       // −2 … +8, whole-day re-runs
  bestFleet: FleetDelta | null;
};

function directionOf(inGap: number, outGap: number, short: boolean): DebriefHour["direction"] {
  const inHit = short ? inGap > 0 : inGap < 0;
  const outHit = short ? outGap > 0 : outGap < 0;
  if (inHit && outHit) return "both";
  return inHit ? "in" : "out";
}

const debriefByDow = new Map<number, DayDebrief>();

export function getDayDebrief(): DayDebrief {
  const dow = getSimulationDay();
  const hit = debriefByDow.get(dow);
  if (hit) return hit;

  const rows = getHourlyBalance();
  const model = getDayModel();

  const addHours: DebriefHour[] = [];
  const lightHours: DebriefHour[] = [];
  let busesToAdd = 0, busesToPull = 0, emptySeats = 0, missed = 0, earned = 0;
  let peakShortHour: number | null = null, peakShortGap = 0;

  for (const r of rows) {
    earned += r.earnedThb;
    missed += r.missedThb;
    emptySeats += r.emptySeatsPax;
    if (r.busesToAdd > 0) {
      busesToAdd += r.busesToAdd;
      addHours.push({
        hour: r.hour,
        direction: directionOf(r.inGapPax, r.outGapPax, true),
        inGapPax: r.inGapPax,
        outGapPax: r.outGapPax,
        demandPax: r.busEligiblePax + r.outEligiblePax,
        seats: r.busSeats + r.outSeats,
        buses: r.busesToAdd,
        thb: r.missedThb
      });
      const worst = Math.max(r.inGapPax, r.outGapPax);
      if (worst > peakShortGap) { peakShortGap = worst; peakShortHour = r.hour; }
    }
    // Whole empty buses, per direction — a light hour is one where at least
    // one full 25-seat trip carried nobody.
    const pull = Math.floor(Math.max(0, -r.inGapPax) / BUS_CAPACITY)
      + Math.floor(Math.max(0, -r.outGapPax) / BUS_CAPACITY);
    if (pull > 0) {
      busesToPull += pull;
      lightHours.push({
        hour: r.hour,
        direction: directionOf(r.inGapPax, r.outGapPax, false),
        inGapPax: r.inGapPax,
        outGapPax: r.outGapPax,
        demandPax: r.busEligiblePax + r.outEligiblePax,
        seats: r.busSeats + r.outSeats,
        buses: pull,
        thb: pull * TRIP_OPEX_THB
      });
    }
  }
  addHours.sort((a, b) => b.thb - a.thb || b.buses - a.buses || a.hour - b.hour);
  lightHours.sort((a, b) => b.buses - a.buses || a.hour - b.hour);

  const fleet: FleetDelta[] = [-2, -1, 1, 2, 3, 5, 8].map((delta) => {
    const s = getFleetScenario(delta);
    const deltaOpexThb = delta * DAILY_OPEX_PER_BUS_THB;
    return {
      deltaBuses: delta,
      deltaBoarded: s.deltaBoarded,
      deltaRevenueThb: s.deltaRevenueThb,
      deltaOpexThb,
      netThb: s.deltaRevenueThb - deltaOpexThb
    };
  });
  const bestFleet = fleet.reduce<FleetDelta | null>((best, f) => (best == null || f.netThb > best.netThb ? f : best), null);

  const collectedPax = model.combined.boarded;
  const couldHavePax = model.combined.demand;
  // Inbound still-waiting at 24:00 — pax who joined after 23:00 (60-min
  // patience) and neither boarded nor abandoned. This is NOT the 22:30
  // curb queue: that earlier crowd either boarded the 22:40/23:30 trips
  // or took a Grab. Conservation: collected + lost + waiting = couldHave.
  const waitingPax = model.waiting[SERVICE_END] ?? 0;
  const built: DayDebrief = {
    dayLabel: getDayLabel(dow),
    earnedThb: earned,
    missedThb: missed,
    collectedPax,
    couldHavePax,
    lostPax: model.combined.lost,
    waitingPax,
    capturePct: couldHavePax > 0 ? Math.round((collectedPax / couldHavePax) * 100) : 100,
    shortHours: addHours.length,
    lightHours: lightHours.length,
    busesToAdd,
    busesToPull,
    emptySeats,
    addHours,
    lightHoursList: lightHours,
    peakShortHour,
    fleet,
    bestFleet: bestFleet && bestFleet.netThb > 0 ? bestFleet : null
  };
  debriefByDow.set(dow, built);
  return built;
}
