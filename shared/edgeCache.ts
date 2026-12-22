/**
 * Cloudflare does not cache a Pages Function's reply on its own: a
 * `cache-control` header only speaks to the browser. An open read endpoint
 * without this runs its whole KV or D1 scan for every caller, so one script in
 * a loop could spend the day's quota the collector needs to keep recording.
 *
 * `key` must be built from the PARSED parameters, never from the raw query:
 * `?limit=20&x=1`, `&x=2` … would each be a fresh scan.
 */
/** The two calls used here; the server build has no DOM types for `Cache`. */
type EdgeStore = { match(key: Request): Promise<Response | undefined>; put(key: Request, value: Response): Promise<void> };
type EdgeContext = { request: Request; waitUntil?: (p: Promise<unknown>) => void };

export function edgeCache(): EdgeStore | undefined {
  return (globalThis as { caches?: { default?: EdgeStore } }).caches?.default;
}

export async function withEdgeCache(context: EdgeContext, key: string, ttlS: number, build: () => Promise<Response>): Promise<Response> {
  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/__edge/${key}`, context.request.url).toString());
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;
  const response = await build();
  if (response.status !== 200) return response;
  const kept = new Response(response.body, response);
  kept.headers.set("cache-control", `public, max-age=${ttlS}`);
  if (cache) {
    const saved = cache.put(cacheKey, kept.clone()).catch(() => {}); // a full cache must not fail the read
    if (context.waitUntil) context.waitUntil(saved);
    else await saved;
  }
  return kept;
}
