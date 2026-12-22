/**
 * The one writer for the real-bus archive, called only by
 * `/api/collect/tick` (the minute cron). The wall screen reads the
 * tracker but does not write: two writers read-modify-writing one KV
 * key from different edge locations lose each other's updates. A
 * second call inside the gap is dropped, so a double-fired cron
 * cannot double-count.
 */
import type { LiveBus } from "./pksbFeed.js";
import {
  applyBusesToDay,
  emptyGpsDay,
  gpsBatchKey,
  gpsDayKey,
  GPS_HISTORY_TTL_S,
  summarizeGpsDay,
  type GpsBusPing,
  type GpsDay,
} from "./gpsBatch.js";

/** Two samples a minute. A stop is longer than this; a double-fired cron is not. */
export const RECORD_MIN_GAP_MS = 25_000;

export type FleetKv = {
  get(key: string, type: "json"): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<unknown>;
  list?(options: { prefix: string }): Promise<{ keys: Array<{ name: string; expiration?: number }> }>;
};

export type RecordResult = {
  recorded: boolean;
  reason?: "recent" | "no-vehicles";
  date: string;
  vehicles: number;
  totalKmTracked: number;
  /** Null when no counter has reported: riders unknown, not zero. */
  totalPaxServed: number | null;
  totalRevenueThb: number | null;
  countersReporting: number;
  updatedAt: number | null;
};

export function liveBusesToPings(vehicles: LiveBus[]): GpsBusPing[] {
  const pings: GpsBusPing[] = [];
  for (const v of vehicles) {
    if (!v?.plate || !Number.isFinite(v.lat) || !Number.isFinite(v.lng)) continue;
    const ping: GpsBusPing = {
      vehicleId: v.plate,
      licensePlate: v.plate,
      coordinates: [v.lat, v.lng],
      speedKph: v.speedKph,
      heading: v.heading,
      timestamp: v.updatedAt,
    };
    if (v.routeId) ping.routeId = v.routeId;
    if (v.destination) ping.destinationHint = v.destination;
    if (v.paxOnBoard != null) ping.paxCount = v.paxOnBoard;
    if (v.paxUp != null) ping.paxUp = v.paxUp;
    if (v.paxDown != null) ping.paxDown = v.paxDown;
    if (v.odometerM != null) ping.odometerM = v.odometerM;
    if (v.online != null) ping.online = v.online;
    pings.push(ping);
  }
  return pings;
}

function totalsOf(day: GpsDay): Pick<RecordResult, "vehicles" | "totalKmTracked" | "totalPaxServed" | "totalRevenueThb" | "countersReporting" | "updatedAt"> {
  const summary = summarizeGpsDay(day);
  return {
    vehicles: summary.totalTrackedVehicles,
    totalKmTracked: summary.totalKmTracked,
    totalPaxServed: summary.totalPaxServed,
    totalRevenueThb: summary.totalRevenueThb,
    countersReporting: summary.countersReporting,
    updatedAt: day.updatedAt,
  };
}

/** Once a day, take the expiry off every day ledger still carrying one. Never fails the sample. */
async function keepDayLedgers(kv: FleetKv): Promise<void> {
  try {
    const { keys } = (await kv.list?.({ prefix: "day:" })) ?? { keys: [] };
    await Promise.all(keys.filter((k) => k.expiration).map(async ({ name }) => {
      const day = await kv.get(name, "json");
      if (day) await kv.put(name, JSON.stringify(day));
    }));
  } catch { /* tried again tomorrow */ }
}

export async function recordFleetSample(kv: FleetKv, buses: GpsBusPing[], nowMs: number): Promise<RecordResult> {
  const dayKey = gpsDayKey(nowMs);
  const raw = (await kv.get(dayKey, "json")) as GpsDay | null;
  const prev = raw && typeof raw === "object" && raw.vehicles ? raw : null;

  if (prev && nowMs - prev.updatedAt < RECORD_MIN_GAP_MS) {
    return { recorded: false, reason: "recent", date: prev.date, ...totalsOf(prev) };
  }
  if (buses.length === 0) {
    const date = prev?.date ?? emptyGpsDay(nowMs).date;
    const totals = prev
      ? totalsOf(prev)
      : { vehicles: 0, totalKmTracked: 0, totalPaxServed: null, totalRevenueThb: null, countersReporting: 0, updatedAt: null };
    return { recorded: false, reason: "no-vehicles", date, ...totals };
  }

  const batch = { fetchedAt: nowMs, storedAt: nowMs, source: "pksb-tracker", buses };
  await kv.put(gpsBatchKey(nowMs), JSON.stringify(batch), { expirationTtl: GPS_HISTORY_TTL_S });
  const next = applyBusesToDay(prev ?? emptyGpsDay(nowMs), buses, nowMs);
  // The raw samples expire; the day's totals are the study's record and do not.
  // They carried the same 45 days until 2026-12-22, and October was already gone.
  await kv.put(dayKey, JSON.stringify(next));
  if (!prev) await keepDayLedgers(kv);
  return { recorded: true, date: next.date, ...totalsOf(next) };
}
