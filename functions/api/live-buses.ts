/**
 * GET /api/live-buses — Cloudflare Pages Function (deployed with the site by
 * `wrangler pages deploy`, which picks up this root-level functions/ dir).
 *
 * Relays the real Phuket Smart Bus fleet to the /ops console. The browser
 * can't call the trackers itself (no CORS; the keyless one wants a
 * smartbus.phuket.cloud Referer; the token one wants a secret). The edge
 * fetches, normalises and caches for 10 s, so any number of open wall
 * screens cost one upstream request per 10 s.
 *
 *   keyless  po-smartbus.phuket.cloud/vehicles/last  always — positions + APC
 *   token    smartbus-pk-api …/bus-news-2/           only if the secret is set
 *
 * This relay does not write the archive. GET /api/collect/tick does,
 * on a cron, whether or not anyone has this page open.
 *
 * Pages → Settings → Variables and Secrets (all optional):
 *   SMARTBUS_BEARER_TOKEN  (secret)  adds line + destination labels
 *   SMARTBUS_KEYLESS_URL / SMARTBUS_FEED_URL  override the upstream URLs
 */
import {
  PKSB_FEED_URL,
  PKSB_KEYLESS_HEADERS,
  PKSB_KEYLESS_URL,
  mergeLiveFeeds,
  parseKeylessFeed,
  parsePksbFeed,
  type LiveBus,
  type LiveBusFeed,
} from "../../shared/pksbFeed";
import { edgeCache } from "../../shared/edgeCache";

export type LiveBusEnv = {
  SMARTBUS_BEARER_TOKEN?: string;
  SMARTBUS_FEED_URL?: string;
  SMARTBUS_KEYLESS_URL?: string;
  GPS_HISTORY?: any;
};

type PagesContext = {
  request: Request;
  env: LiveBusEnv;
  waitUntil: (promise: Promise<unknown>) => void;
};

const EDGE_TTL_S = 10;
const UPSTREAM_TIMEOUT_MS = 6_000;
/** How long one tracker's last answer may stand in while that tracker is silent. */
const LAST_GOOD_TTL_S = 600;

/**
 * The two trackers are two halves of the fleet. When one missed a request, its
 * half vanished from every map until the next one: 30 line buses, or 24 town
 * buses. Its last answer now stands in. Each fix keeps its own time, so every
 * screen still shows it ageing, and `sources` still says which tracker is down.
 */
export type LastGood = {
  get(feed: "keyless" | "token"): Promise<LiveBus[] | null>;
  put(feed: "keyless" | "token", buses: LiveBus[]): void;
};

function reply(body: Omit<LiveBusFeed, "fetchedAt" | "source">, httpStatus: number, maxAgeS: number): Response {
  const full: LiveBusFeed = { fetchedAt: new Date().toISOString(), source: "pksb-tracker", ...body };
  return new Response(JSON.stringify(full), {
    status: httpStatus,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${maxAgeS}` },
  });
}

/** The whole fleet is ~30 KB; 2 MB is a broken or hostile upstream, not a busy day. */
const MAX_UPSTREAM_BYTES = 2_000_000;

async function fetchJson(fetchImpl: typeof fetch, url: string, headers: Record<string, string>): Promise<unknown> {
  const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_UPSTREAM_BYTES) throw new Error("upstream response too large");
  const text = await res.text();
  if (text.length > MAX_UPSTREAM_BYTES) throw new Error("upstream response too large");
  return JSON.parse(text);
}

export async function buildLiveBusResponse(env: LiveBusEnv, fetchImpl: typeof fetch = fetch, lastGood?: LastGood): Promise<Response> {
  const token = env.SMARTBUS_BEARER_TOKEN?.trim();
  const now = Date.now();

  const [keyless, labelled] = await Promise.allSettled([
    fetchJson(fetchImpl, env.SMARTBUS_KEYLESS_URL?.trim() || PKSB_KEYLESS_URL, PKSB_KEYLESS_HEADERS)
      .then((json) => parseKeylessFeed(json, now)),
    token
      ? fetchJson(fetchImpl, env.SMARTBUS_FEED_URL?.trim() || PKSB_FEED_URL, { accept: "application/json", authorization: `Bearer ${token}` })
          .then((json) => parsePksbFeed(json, now))
      : Promise.resolve<LiveBus[] | null>(null),
  ]);

  const keylessBuses = keyless.status === "fulfilled" ? keyless.value : null;
  const tokenBuses = labelled.status === "fulfilled" ? labelled.value : null;

  if (!keylessBuses && !tokenBuses) {
    const why = keyless.status === "rejected" ? (keyless.reason as Error).message : "no data";
    return reply({ status: "upstream_error", vehicles: [], detail: `Tracker unreachable (${why})`, sources: { keyless: false, token: false } }, 502, 5);
  }

  if (keylessBuses) lastGood?.put("keyless", keylessBuses);
  if (tokenBuses) lastGood?.put("token", tokenBuses);
  const [keylessHalf, tokenHalf] = await Promise.all([
    keylessBuses ?? lastGood?.get("keyless").catch(() => null),
    tokenBuses ?? (token ? lastGood?.get("token").catch(() => null) : null),
  ]);

  return reply({
    status: "live",
    vehicles: mergeLiveFeeds(keylessHalf ?? [], tokenHalf ?? []),
    sources: { keyless: keylessBuses !== null, token: tokenBuses !== null },
  }, 200, EDGE_TTL_S);
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const cache = edgeCache();
  const key = new Request(new URL("/api/live-buses", context.request.url).toString());

  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }

  const halfKey = (feed: string) => new Request(new URL(`/__edge/last-good/${feed}`, context.request.url).toString());
  const response = await buildLiveBusResponse(context.env, fetch, cache && {
    get: async (feed) => (await cache.match(halfKey(feed)))?.json() as Promise<LiveBus[]> ?? null,
    put: (feed, buses) => context.waitUntil(cache.put(halfKey(feed), new Response(JSON.stringify(buses), {
      headers: { "content-type": "application/json", "cache-control": `public, max-age=${LAST_GOOD_TTL_S}` },
    }))),
  });
  if (response.status === 200 && cache) {
    context.waitUntil(cache.put(key, response.clone()));
  }
  // No archive write here. /api/collect/tick is the one writer; a second
  // writer in another edge location overwrote the day key it couldn't see.
  return response;
}
