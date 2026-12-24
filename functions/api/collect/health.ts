/**
 * GET /api/collect/health — is the archive saving, and if not, why.
 *
 * Public and secret-free: it reports ages and reasons, never tokens or fixes.
 * The tick writes the heartbeat on every attempt; this judges it against the
 * clock. A collector that stopped calling at all (no tick, so no outcome to
 * blame) reads "silent" with because "collector-not-calling" — the case the
 * cron used to hide.
 */
import { HEALTH_KEY, judgeHealth, type CollectorHealth } from "../../../shared/collectorHealth";

type Env = { GPS_HISTORY?: { get(key: string, type: "json"): Promise<unknown> } };

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  // Short enough that "saved 2 min ago" is true, long enough that a wall of screens costs one read.
  "cache-control": "public, max-age=15",
};

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const kv = context.env.GPS_HISTORY;
  const now = Date.now();
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, state: "silent", because: "ledger-missing", serverTime: now }), {
      status: 503,
      headers: { ...HEADERS, "cache-control": "no-store" },
    });
  }
  let health: CollectorHealth | null = null;
  try {
    health = (await kv.get(HEALTH_KEY, "json")) as CollectorHealth | null;
  } catch {
    return new Response(JSON.stringify({ ok: false, state: "unknown", because: null, serverTime: now }), {
      status: 503,
      headers: { ...HEADERS, "cache-control": "no-store" },
    });
  }
  const { health: _raw, ...verdict } = judgeHealth(health, now);
  return new Response(
    JSON.stringify({
      ok: verdict.state === "ok",
      ...verdict,
      lastRecordedAt: health?.lastRecordedMs ? new Date(health.lastRecordedMs).toISOString() : null,
      lastAttemptAt: health?.lastAttemptMs ? new Date(health.lastAttemptMs).toISOString() : null,
      consecutiveMisses: health?.consecutiveMisses ?? 0,
      serverTime: now,
    }),
    { status: 200, headers: HEADERS },
  );
}
