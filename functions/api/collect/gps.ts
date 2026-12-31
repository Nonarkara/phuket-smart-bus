/**
 * Cloudflare Pages Function: POST /api/collect/gps
 *
 * The edge relay (`/api/live-buses`) is the writer. It already parsed
 * the tracker. This endpoint accepts the same batch shape for anything
 * else that has a normalised ping, and folds it into the same
 * Bangkok-day ledger. Keys sort newest-first (`gps:`), not oldest-first
 * (`batch:`), because KV list is lexicographic.
 *
 * GET returns the last N batches so the operator can see that fixes
 * are landing, plus the revenue rollup of those batches only.
 */

import { hasSecret } from "../../../shared/secret";
import { gpsBatchKey, gpsDayKey, GPS_HISTORY_TTL_S, applyBusesToDay, emptyGpsDay, type GpsBatch, type GpsDay } from "../../../shared/gpsBatch";
import { withEdgeCache } from "../../../shared/edgeCache";
import { storeFixes, type D1Like } from "../../../shared/fixStore";
import { cleanText, plateKey, type LiveBus } from "../../../shared/pksbFeed";
import { computeRevenueFromBatches } from "./revenue";

interface PagesEventContext {
  request: Request;
  waitUntil?: (p: Promise<unknown>) => void;
  env: Record<string, string> & {
    /** Cloudflare KV namespace bound as `GPS_HISTORY` in wrangler.toml.
     * Typed via `any` so this file compiles under both Pages' tsconfig
     * (which doesn't ship @cloudflare/workers-types) and Workers' tsconfig. */
    GPS_HISTORY?: any;
    /** The research record (D1), which /research and /ops/dispatch read. */
    FIXES?: any;
  };
}

interface CollectedBusPing {
  vehicleId: string;
  licensePlate?: string;
  coordinates: [number, number];
  speedKph: number;
  heading?: number;
  timestamp: string;
  routeId?: string;
  destinationHint?: string;
  satellites?: number;
  paxCount?: number;
}

interface CollectPayload {
  fetchedAt: number;
  source: string;
  buses: CollectedBusPing[];
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Cache-Control": "no-store",
};

const MAX_BUSES_PER_BATCH = 200;
const MAX_BATCH_BYTES = 90_000; // stay well under KV's 25 MB hard cap
/** Open to anyone, and each batch is a KV read: 100 took 9 s and 1.2 MB (2026-12-22). */
const RECENT_MAX_LIMIT = 20;
const RECENT_TTL_S = 30;

/**
 * Reject obviously-bogus batches early so KV doesn't fill with
 * garbage from a misconfigured producer. Validates shape only —
 * domain correctness is the producer's job.
 */
function isCollectPayload(value: unknown): value is CollectPayload {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (typeof v.fetchedAt !== "number" || !Number.isFinite(v.fetchedAt)) return false;
  if (typeof v.source !== "string" || v.source.length === 0 || v.source.length > 64) return false;
  if (!Array.isArray(v.buses)) return false;
  if (v.buses.length > MAX_BUSES_PER_BATCH) return false;
  for (const b of v.buses) {
    if (!b || typeof b !== "object") return false;
    const bus = b as Record<string, unknown>;
    if (typeof bus.vehicleId !== "string" || bus.vehicleId.length === 0) return false;
    if (!Array.isArray(bus.coordinates) || bus.coordinates.length !== 2) return false;
    const [lat, lon] = bus.coordinates;
    if (typeof lat !== "number" || typeof lon !== "number") return false;
    if (typeof bus.timestamp !== "string") return false;
  }
  return true;
}


const LINES = new Set(["rawai-airport", "patong-old-bus-station", "dragon-line"]);
/** A device's own ping as the record keeps it. `feed` says it did not come from the operator's trackers. */
function directFix(b: CollectedBusPing): LiveBus {
  const plate = plateKey(b.licensePlate ?? b.vehicleId);
  return {
    id: plate, plate, vehicleId: cleanText(b.vehicleId, 40), lat: b.coordinates[0], lng: b.coordinates[1],
    heading: b.heading ?? 0, speedKph: b.speedKph, routeId: (LINES.has(b.routeId ?? "") ? b.routeId : null) as LiveBus["routeId"],
    destination: cleanText(b.destinationHint ?? "", 60), paxOnBoard: b.paxCount ?? null, updatedAt: b.timestamp, feed: "direct",
  };
}

/** How far a posted batch's own clock may sit from ours. Stops back-dating into a study day. */
const MAX_CLOCK_SKEW_MS = 10 * 60_000;

export async function onRequestPost(context: PagesEventContext): Promise<Response> {
  // This feeds the same day ledger as the study. Without a secret, anyone
  // could post a bus with a rising counter into any date. Unset = closed.
  if (!hasSecret(context.request, context.env.INGEST_TOKEN)) {
    return new Response(JSON.stringify({ error: "ingest is closed without the INGEST_TOKEN secret" }), {
      status: 403,
      headers: { "Content-Type": "application/json", ...CORS },
    });
  }

  const kv = context.env.GPS_HISTORY;
  if (!kv) {
    return new Response(
      JSON.stringify({ error: "KV binding GPS_HISTORY is not configured on this Pages project" }),
      { status: 503, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }

  let body: unknown;
  try {
    const raw = await context.request.text();
    if (raw.length > MAX_BATCH_BYTES) {
      return new Response(
        JSON.stringify({ error: `Batch too large (${raw.length} > ${MAX_BATCH_BYTES} bytes)` }),
        { status: 413, headers: { "Content-Type": "application/json", ...CORS } }
      );
    }
    body = JSON.parse(raw);
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "Invalid JSON body", details: err instanceof Error ? err.message : String(err) }),
      { status: 400, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }

  if (!isCollectPayload(body)) {
    return new Response(
      JSON.stringify({
        error: "Payload shape invalid",
        expected: {
          fetchedAt: "number (ms since epoch)",
          source: "string",
          buses: "array of {vehicleId, coordinates:[lat,lon], speedKph, timestamp}",
        },
      }),
      { status: 422, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }

  const payload: CollectPayload = body;
  const storedAt = Date.now();
  if (Math.abs(payload.fetchedAt - storedAt) > MAX_CLOCK_SKEW_MS) {
    return new Response(
      JSON.stringify({ error: "fetchedAt is more than 10 minutes from server time" }),
      { status: 422, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }
  const record: GpsBatch = { ...payload, storedAt };
  const key = gpsBatchKey(payload.fetchedAt, payload.source);
  try {
    await kv.put(key, JSON.stringify(record), { expirationTtl: GPS_HISTORY_TTL_S });
    const dayKey = gpsDayKey(payload.fetchedAt);
    const prev = (await kv.get(dayKey, "json")) as GpsDay | null;
    const next = applyBusesToDay(prev?.vehicles ? prev : emptyGpsDay(payload.fetchedAt), payload.buses, payload.fetchedAt);
    await kv.put(dayKey, JSON.stringify(next)); // the study's record: no expiry
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "KV write failed", details: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }

  // The same record the operator's trackers are kept in, so every page that reads
  // it works from our own devices too. Reported, never allowed to lose the KV write.
  const research = context.env.FIXES
    ? await storeFixes(context.env.FIXES as D1Like, payload.buses.map(directFix), storedAt).then((stored) => ({ stored })).catch((e: Error) => ({ error: e.message }))
    : null;

  // Track per-source ingest count for the dashboard "DEVICES → telemetry console"
  const counterKey = `counter:${payload.source}`;
  try {
    const prior = await kv.get(counterKey, "json");
    const next = { count: (prior?.count ?? 0) + 1, lastBatchAt: payload.fetchedAt };
    await kv.put(counterKey, JSON.stringify(next), { expirationTtl: 60 * 60 * 24 * 30 });
  } catch {
    // Counter is best-effort; ingest already succeeded.
  }

  return new Response(
    JSON.stringify({
      ok: true,
      key,
      buses: payload.buses.length,
      research,
      storedAt,
    }),
    { status: 200, headers: { "Content-Type": "application/json", ...CORS } }
  );
}

/**
 * GET /api/collect/gps?limit=20
 *
 * The last N batches, newest first; at most 20, read once per half minute.
 */
export async function onRequestGet(context: PagesEventContext): Promise<Response> {
  const kv = context.env.GPS_HISTORY;
  if (!kv) {
    return new Response(
      JSON.stringify({ error: "KV binding GPS_HISTORY is not configured on this Pages project" }),
      { status: 503, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }

  const url = new URL(context.request.url);
  const requestedLimit = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, RECENT_MAX_LIMIT)
    : RECENT_MAX_LIMIT;

  return withEdgeCache(context, `collect-gps/${limit}`, RECENT_TTL_S, () => readRecent(kv, limit));
}

async function readRecent(kv: any, limit: number): Promise<Response> {
  try {
    const listed = await kv.list({ prefix: "gps:", limit });
    const read = await Promise.all(listed.keys.map(async (entry: { name: string }) => ({ key: entry.name, value: await kv.get(entry.name, "json") })));
    const records = read.filter((r) => r.value) as Array<{ key: string; value: CollectPayload & { storedAt: number } }>;

    // Sort by storedAt descending (newest first)
    records.sort((a, b) => b.value.storedAt - a.value.storedAt);

    // Also surface the per-source counter so the operator can see ingest is flowing
    const counters = await kv.list({ prefix: "counter:" });
    const counterSummary: Record<string, { count: number; lastBatchAt: number | null }> = {};
    for (const entry of counters.keys) {
      const v = await kv.get(entry.name, "json");
      if (v) counterSummary[entry.name.replace(/^counter:/, "")] = v;
    }

    const revenue = computeRevenueFromBatches(records.map((r) => r.value));

    return new Response(
      JSON.stringify({
        ok: true,
        count: records.length,
        limit,
        revenue,
        batches: records.map((r) => ({ key: r.key, ...r.value })),
        counters: counterSummary,
        serverTime: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json", ...CORS } }
    );
  } catch {
    return new Response(
      JSON.stringify({ error: "KV read failed" }),
      { status: 500, headers: { "Content-Type": "application/json", ...CORS } }
    );
  }
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Accept, Content-Type",
      "Access-Control-Max-Age": "600",
    },
  });
}
