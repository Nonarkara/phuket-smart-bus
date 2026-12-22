import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { __resetLiveFeed, getLiveFeedState, OUTAGE_GRACE_MS, POLL_INTERVAL_MS, startLiveFeed } from "./liveOps";

const feed = () => Response.json({
  status: "live", fetchedAt: new Date().toISOString(), source: "pksb-tracker", sources: { keyless: true, token: true },
  vehicles: [{ id: "1", plate: "10-1288", vehicleId: "1", lat: 7.9, lng: 98.3, heading: 0, speedKph: 30, routeId: null, destination: "", paxOnBoard: null, updatedAt: new Date().toISOString() }],
});

beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 5) }); __resetLiveFeed(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); __resetLiveFeed(); });

it("one lost poll is not an outage; a silence longer than the grace is", async () => {
  let up = true;
  vi.stubGlobal("fetch", async () => { if (!up) throw new Error("lost"); return feed(); });
  const stop = startLiveFeed();
  await vi.advanceTimersByTimeAsync(0);
  expect(getLiveFeedState().status).toBe("live");
  up = false;
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(getLiveFeedState().status).toBe("live");
  await vi.advanceTimersByTimeAsync(OUTAGE_GRACE_MS);
  expect(getLiveFeedState()).toMatchObject({ status: "offline", detail: "lost" });
  up = true;
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(getLiveFeedState().status).toBe("live");
  stop();
});

it("a first poll that fails says so at once", async () => {
  vi.stubGlobal("fetch", async () => { throw new Error("lost"); });
  const stop = startLiveFeed();
  await vi.advanceTimersByTimeAsync(0);
  expect(getLiveFeedState().status).toBe("offline");
  stop();
});
