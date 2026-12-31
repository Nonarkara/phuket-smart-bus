import { collectTick, onRequestGet as tickGet } from "../../functions/api/collect/tick";
import { onRequestPost } from "../../functions/api/collect/gps";
import { onRequestGet as healthGet } from "../../functions/api/collect/health";
import { HEALTH_KEY } from "../../shared/collectorHealth";
import { GPS_HISTORY_TTL_S } from "../../shared/gpsBatch";
import { recordFleetSample, type FleetKv } from "../../shared/recordFleet";
import type { GpsBusPing } from "../../shared/gpsBatch";

function memoryKv(): FleetKv & { puts: Array<{ key: string; ttl?: number }> } {
  const store = new Map<string, unknown>();
  const puts: Array<{ key: string; ttl?: number }> = [];
  return {
    puts,
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value, options) {
      store.set(key, JSON.parse(value));
      puts.push({ key, ttl: options?.expirationTtl });
    },
  };
}

function ping(over: Partial<GpsBusPing> = {}): GpsBusPing {
  return {
    vehicleId: "10-1230",
    licensePlate: "10-1230",
    coordinates: [7.89, 98.39],
    speedKph: 30,
    timestamp: "2026-09-30T01:00:00.000Z",
    paxCount: 4,
    ...over,
  };
}

describe("fleet archive", () => {
  it("keeps the first sample, drops a second inside the gap, then counts the next boarding", async () => {
    const kv = memoryKv();
    const t0 = Date.parse("2026-09-30T01:00:00.000Z");
    const first = await recordFleetSample(kv, [ping()], t0);
    expect(first.recorded).toBe(true);
    expect(first.date).toBe("2026-09-30");
    expect(first.totalPaxServed).toBe(0);

    const rushed = await recordFleetSample(kv, [ping({ paxCount: 9, coordinates: [7.9, 98.39] })], t0 + 10_000);
    expect(rushed.recorded).toBe(false);
    expect(rushed.reason).toBe("recent");
    expect(rushed.totalPaxServed).toBe(0);

    const next = await recordFleetSample(
      kv,
      [ping({ paxCount: 9, coordinates: [7.9, 98.39], timestamp: new Date(t0 + 60_000).toISOString() })],
      t0 + 60_000,
    );
    expect(next.recorded).toBe(true);
    expect(next.totalPaxServed).toBe(5);
    expect(next.totalRevenueThb).toBe(500);
    expect(next.totalKmTracked).toBeGreaterThan(0);
    // raw samples expire; the day's totals are the record and never do
    expect(kv.puts.every((put) => put.ttl === (put.key.startsWith("gps:") ? GPS_HISTORY_TTL_S : undefined))).toBe(true);
    expect(kv.puts.filter((put) => put.key.startsWith("gps:"))).toHaveLength(2);
  });

  it("on the first sample of a day, takes the expiry off older day ledgers", async () => {
    const kv = memoryKv();
    await kv.put("day:2026-09-01", JSON.stringify({ date: "2026-09-01" }), { expirationTtl: 60 });
    await kv.put("day:2026-09-02", JSON.stringify({ date: "2026-09-02" }));
    kv.puts.length = 0;
    const list = async () => ({ keys: [{ name: "day:2026-09-01", expiration: 1 }, { name: "day:2026-09-02" }] });
    const t0 = Date.parse("2026-09-30T01:00:00.000Z");
    await recordFleetSample({ ...kv, list }, [ping()], t0);
    expect(kv.puts.filter((p) => p.key.startsWith("day:2026-09-0"))).toEqual([{ key: "day:2026-09-01", ttl: undefined }]);
    // a failing list never costs the sample
    const next = await recordFleetSample({ ...memoryKv(), list: async () => { throw new Error("quota"); } }, [ping()], t0);
    expect(next.recorded).toBe(true);
  });

  it("does not invent a sample when the tracker returns no buses", async () => {
    const kv = memoryKv();
    const result = await recordFleetSample(kv, [], Date.parse("2026-09-30T01:00:00.000Z"));
    expect(result.recorded).toBe(false);
    expect(result.reason).toBe("no-vehicles");
    expect(kv.puts).toHaveLength(0);
  });
});

describe("POST /api/collect/gps — the door into the study ledger", () => {
  const body = (fetchedAt: number) => JSON.stringify({
    fetchedAt,
    source: "someone",
    buses: [{ vehicleId: "10-9999", coordinates: [7.89, 98.39], speedKph: 30, timestamp: new Date(fetchedAt).toISOString(), paxCount: 40 }],
  });
  const post = (env: Record<string, unknown>, init: { body: string; token?: string }) =>
    onRequestPost({
      request: new Request("https://bus.nonarkara.org/api/collect/gps", {
        method: "POST",
        body: init.body,
        headers: init.token ? { authorization: `Bearer ${init.token}` } : {},
      }),
      env: env as never,
    });

  it("is closed when no INGEST_TOKEN is set, and to anyone without it", async () => {
    const kv = memoryKv();
    expect((await post({ GPS_HISTORY: kv }, { body: body(Date.now()) })).status).toBe(403);
    expect((await post({ GPS_HISTORY: kv, INGEST_TOKEN: "s3cret" }, { body: body(Date.now()), token: "guess" })).status).toBe(403);
    expect(kv.puts).toHaveLength(0);
  });

  it("with the token, still refuses a batch back-dated into another day", async () => {
    const kv = memoryKv();
    const env = { GPS_HISTORY: kv, INGEST_TOKEN: "s3cret" };
    const lastWeek = Date.now() - 7 * 86_400_000;
    expect((await post(env, { body: body(lastWeek), token: "s3cret" })).status).toBe(422);
    expect(kv.puts).toHaveLength(0);
    expect((await post(env, { body: body(Date.now()), token: "s3cret" })).status).toBe(200);
  });

  it("keeps a device's own fix in the research record, marked as not the operator's", async () => {
    const rows: unknown[][] = [];
    const FIXES = { prepare: () => ({ bind: (...v: unknown[]) => { rows.push(v); return v; } }), batch: async (x: unknown[]) => x };
    const res = await post({ GPS_HISTORY: memoryKv(), INGEST_TOKEN: "s3cret", FIXES }, { body: body(Date.now()), token: "s3cret" });
    expect(((await res.json()) as { research: unknown }).research).toEqual({ stored: 1 });
    expect(rows[0]![0]).toBe("10-9999");
    expect(rows[0]).toContain("direct");
  });
});

describe("GET /api/collect/tick", () => {
  const row = {
    licence: "10-1248ภูเก็ต",
    lat: "7.95",
    lon: "98.35",
    speed: "18",
    data: JSON.stringify({ HangXiang: 90, GPSTime: new Date().toISOString(), PeopleCur: 6 }),
  };

  function router(status = 200) {
    return vi.fn(async () => (status === 200 ? Response.json([row]) : new Response("down", { status })));
  }

  it("awaits a KV write and does not cache the tick", async () => {
    const kv = memoryKv();
    const fetchImpl = router();
    const res = await collectTick({ GPS_HISTORY: kv }, fetchImpl as unknown as typeof fetch);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, recorded: true, vehicles: 1, fresh: 1, totalPaxServed: 0 });
    expect(kv.puts.some((put) => put.key.startsWith("day:"))).toBe(true);

    const again = await collectTick({ GPS_HISTORY: kv }, router() as unknown as typeof fetch);
    const second = await again.json();
    expect(second.recorded).toBe(false);
    expect(second.reason).toBe("recent");
  });

  it("does not write when the tracker is down", async () => {
    const kv = memoryKv();
    const res = await collectTick({ GPS_HISTORY: kv }, router(502) as unknown as typeof fetch);
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.ok).toBe(false);
    // No sample is written, but the miss is: a stopped record must not look like a quiet day.
    expect(kv.puts.map((put) => put.key)).toEqual([HEALTH_KEY]);
    const health = JSON.parse(JSON.stringify(await kv.get(HEALTH_KEY, "json")));
    expect(health).toMatchObject({ lastOutcome: "tracker-down", consecutiveMisses: 1, lastRecordedMs: null });
  });

  it("writes a heartbeat on a save, counts a failed archive write, and /health reads it", async () => {
    const kv = memoryKv();
    const failingDb = {
      prepare: () => ({ bind: () => ({}) }),
      batch: async () => { throw new Error("D1 offline"); },
    };
    const res = await collectTick({ GPS_HISTORY: kv, FIXES: failingDb }, router() as unknown as typeof fetch);
    expect(res.status).toBe(200); // the archive failing never fails the sample
    const health = (await kv.get(HEALTH_KEY, "json")) as Record<string, unknown>;
    expect(health).toMatchObject({ lastOutcome: "recorded", consecutiveMisses: 0, archiveFailures: 1, lastArchiveError: "D1 offline" });
    const verdict = await (await healthGet({ env: { GPS_HISTORY: kv } })).json();
    expect(verdict).toMatchObject({ ok: true, state: "ok", archiveFailures: 1 });
    expect(verdict.minutesSinceSave).toBeLessThanOrEqual(1);
  });

  it("/health says silent, and why, when the ledger is missing", async () => {
    const res = await healthGet({ env: {} });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ state: "silent", because: "ledger-missing" });
  });

  it("/api/collect/tick answers only the collector: no token, a wrong token, or no secret set = 403, nothing fetched", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    try {
      const cases: [Record<string, string>, { TICK_TOKEN?: string }][] = [
        [{}, { TICK_TOKEN: "t0k" }],
        [{ authorization: "Bearer nope" }, { TICK_TOKEN: "t0k" }],
        [{ authorization: "Bearer t0k" }, {}],
      ];
      for (const [headers, env] of cases) {
        const res = await tickGet({ request: new Request("https://bus.nonarkara.org/api/collect/tick", { headers }), env });
        expect(res.status).toBe(403);
      }
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
