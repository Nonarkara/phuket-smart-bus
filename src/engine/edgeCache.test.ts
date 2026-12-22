import { afterEach, expect, it, vi } from "vitest";
import { onRequestGet as recentBatches } from "../../functions/api/collect/gps";
import { withEdgeCache } from "../../shared/edgeCache";

afterEach(() => vi.unstubAllGlobals());

function memoryEdge() {
  const kept = new Map<string, Response>();
  vi.stubGlobal("caches", { default: {
    match: async (k: Request) => kept.get(k.url)?.clone(),
    put: async (k: Request, r: Response) => { kept.set(k.url, r); },
  } });
}

it("answers the second caller without reading the store again, and never keeps an error", async () => {
  memoryEdge();
  const request = new Request("https://bus.test/api/x");
  const build = vi.fn(async () => Response.json({ n: 1 }));
  await withEdgeCache({ request }, "x", 30, build);
  expect(await (await withEdgeCache({ request }, "x", 30, build)).json()).toEqual({ n: 1 });
  expect(build).toHaveBeenCalledTimes(1);

  const failing = vi.fn(async () => new Response("no", { status: 500 }));
  await withEdgeCache({ request }, "y", 30, failing);
  await withEdgeCache({ request }, "y", 30, failing);
  expect(failing).toHaveBeenCalledTimes(2);
});

it("an open /api/collect/gps read is capped at 20 batches, and junk parameters do not buy a fresh scan", async () => {
  memoryEdge();
  const kv = {
    list: vi.fn(async ({ limit }: { limit?: number }) => ({ keys: Array.from({ length: limit ?? 0 }, (_, i) => ({ name: `gps:${i}` })) })),
    get: vi.fn(async (name: string) => ({ fetchedAt: 1, storedAt: Number(name.slice(4)), source: "t", buses: [] })),
  };
  const ask = (q: string) => recentBatches({ request: new Request(`https://bus.test/api/collect/gps?${q}`), env: { GPS_HISTORY: kv } as never });
  expect((await (await ask("limit=100")).json()).count).toBe(20);
  await ask("limit=9999&cache=bust");
  expect(kv.get).toHaveBeenCalledTimes(20);
});
