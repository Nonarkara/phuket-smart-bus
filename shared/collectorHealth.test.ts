import { describe, expect, it } from "vitest";
import {
  applyTick, emptyHealth, judgeHealth, recordHeartbeat, HEALTH_KEY, LAGGING_AFTER_MS, SILENT_AFTER_MS,
  type CollectorHealth,
} from "./collectorHealth";

const T0 = Date.UTC(2026, 11, 24, 5, 0, 0);
const min = (n: number) => n * 60_000;

describe("collector heartbeat", () => {
  it("a recorded tick resets the miss count and stamps the save", () => {
    const h = applyTick({ ...emptyHealth(), consecutiveMisses: 4 }, { outcome: "recorded", trackerAnswered: true }, T0);
    expect(h.lastRecordedMs).toBe(T0);
    expect(h.consecutiveMisses).toBe(0);
    expect(h.lastTrackerOkMs).toBe(T0);
  });

  it("a double poke inside the gap is not a miss", () => {
    const a = applyTick(null, { outcome: "recorded", trackerAnswered: true }, T0);
    const b = applyTick(a, { outcome: "recent", trackerAnswered: true }, T0 + 30_000);
    expect(b.consecutiveMisses).toBe(0);
    expect(b.lastRecordedMs).toBe(T0);
  });

  it("a tracker outage counts misses and keeps the last save", () => {
    let h: CollectorHealth | null = applyTick(null, { outcome: "recorded", trackerAnswered: true }, T0);
    h = applyTick(h, { outcome: "tracker-down", trackerAnswered: false }, T0 + min(1));
    h = applyTick(h, { outcome: "tracker-down", trackerAnswered: false }, T0 + min(2));
    expect(h.consecutiveMisses).toBe(2);
    expect(h.lastRecordedMs).toBe(T0);
    expect(h.lastTrackerOkMs).toBe(T0);
  });

  it("counts archive failures and keeps the last message short", () => {
    const h = applyTick(null, { outcome: "recorded", trackerAnswered: true, archiveError: "x".repeat(500) }, T0);
    expect(h.archiveFailures).toBe(1);
    expect(h.lastArchiveError!.length).toBe(200);
  });

  it("a heartbeat that cannot be written never throws", async () => {
    const kv = { get: async () => { throw new Error("kv down"); }, put: async () => { throw new Error("kv down"); } };
    await expect(recordHeartbeat(kv as never, { outcome: "recorded", trackerAnswered: true }, T0)).resolves.toBeNull();
  });

  it("writes and reads the heartbeat through KV", async () => {
    const store = new Map<string, string>();
    const kv = {
      get: async (k: string) => (store.has(k) ? JSON.parse(store.get(k)!) : null),
      put: async (k: string, v: string) => { store.set(k, v); },
    };
    await recordHeartbeat(kv, { outcome: "recorded", trackerAnswered: true }, T0);
    await recordHeartbeat(kv, { outcome: "tracker-down", trackerAnswered: false }, T0 + min(1));
    const saved = JSON.parse(store.get(HEALTH_KEY)!) as CollectorHealth;
    expect(saved.consecutiveMisses).toBe(1);
    expect(saved.lastRecordedMs).toBe(T0);
  });
});

describe("judging the heartbeat against the clock", () => {
  const saved = applyTick(null, { outcome: "recorded", trackerAnswered: true }, T0);

  it("never heard from is unknown, not ok", () => {
    expect(judgeHealth(null, T0).state).toBe("unknown");
    expect(judgeHealth(emptyHealth(), T0).state).toBe("unknown");
  });

  it("fresh save is ok", () => {
    const v = judgeHealth(saved, T0 + min(1));
    expect(v.state).toBe("ok");
    expect(v.because).toBeNull();
    expect(v.minutesSinceSave).toBe(1);
  });

  it("lagging, then silent, as the record ages", () => {
    const tick = (n: number) => applyTick(saved, { outcome: "tracker-down", trackerAnswered: false }, T0 + n);
    expect(judgeHealth(tick(LAGGING_AFTER_MS), T0 + LAGGING_AFTER_MS + 1000).state).toBe("lagging");
    const v = judgeHealth(tick(SILENT_AFTER_MS), T0 + SILENT_AFTER_MS + 1000);
    expect(v.state).toBe("silent");
    expect(v.because).toBe("trackers-not-answering");
  });

  it("a collector that stopped calling is named as such", () => {
    const v = judgeHealth(saved, T0 + SILENT_AFTER_MS + min(5));
    expect(v.state).toBe("silent");
    expect(v.because).toBe("collector-not-calling");
  });

  it("buses missing from the island is its own reason", () => {
    const h = applyTick(saved, { outcome: "no-vehicles", trackerAnswered: true }, T0 + min(11));
    expect(judgeHealth(h, T0 + min(11) + 1000)).toMatchObject({ state: "silent", because: "no-buses-on-island" });
  });

  it("never saved but attempting reads silent, with no minute count", () => {
    const h = applyTick(null, { outcome: "tracker-down", trackerAnswered: false }, T0);
    const v = judgeHealth(h, T0 + 1000);
    expect(v.state).toBe("silent");
    expect(v.minutesSinceSave).toBeNull();
  });
});
