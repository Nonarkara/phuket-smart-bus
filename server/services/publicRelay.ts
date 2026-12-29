import type { RequestHandler } from "express";

/**
 * The live pages read the real buses, the weather and the day-by-day record
 * from Cloudflare functions that need Cloudflare's own storage. This server
 * has none of it, so on the Studio those pages came up empty. It asks the
 * public site for the same answers instead: one collector, one record, the
 * same numbers on both screens. Read-only, and only the paths listed here.
 */
const PUBLIC_SITE = "https://bus.nonarkara.org";
const TIMEOUT_MS = 20_000;

export const RELAYED_PATHS = [
  "/api/live-buses",
  "/api/weather",
  "/api/adsb",
  "/api/collect/health",
  "/api/collect/week",
  "/api/research/baseline",
  "/api/research/day",
  "/api/research/fixes",
  "/api/research/pace",
  "/api/research/period",
  "/api/research/service"
];

const PASSED_HEADERS = ["content-type", "content-disposition", "cache-control", "retry-after"];

export function relayFromPublicSite(fetchImpl: typeof fetch = fetch): RequestHandler {
  return async (request, response) => {
    try {
      // The path comes from the list above, never from the caller. Inside the
      // try: a malformed address throws here, and must not stop the server.
      const target = new URL(request.path, PUBLIC_SITE);
      target.search = new URL(request.originalUrl, PUBLIC_SITE).search;
      const upstream = await fetchImpl(target, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body = Buffer.from(await upstream.arrayBuffer());
      for (const name of PASSED_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) response.setHeader(name, value);
      }
      response.status(upstream.status).send(body);
    } catch {
      response
        .status(502)
        .set("cache-control", "no-store")
        .json({ ok: false, status: "upstream_error", vehicles: [], error: "The public site did not answer" });
    }
  };
}
