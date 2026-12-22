/**
 * GET /api/weather — Cloudflare Pages Function.
 *
 * One relay for the Phuket weather slice, so the browser never calls
 * FloodDash, RainViewer or a forecast host itself (no new third party sees
 * the reader's address, and the CSP does not change).
 *
 * Each block fails alone: an upstream that does not answer becomes `null`
 * and the screen says "unavailable". Nothing is guessed. Always 200.
 *
 * Optional Pages secret (forecast): TMD_API_TOKEN. Without it `forecast` is
 * null — we do not substitute another provider's numbers silently.
 */
import {
  parsePhuketFlood,
  parsePhuketGauges,
  parsePhuketWarnings,
  parseRadar,
  type PhuketWeather,
} from "../../shared/weather";

type PagesContext = {
  request: Request;
  env: Record<string, unknown>;
  waitUntil: (promise: Promise<unknown>) => void;
};

const FLOOD = "https://flood.nonarkara.org/api";
const RADAR = "https://api.rainviewer.com/public/weather-maps.json";
const EDGE_TTL_S = 60;
const TIMEOUT_MS = 6_000;

async function getJson(url: string): Promise<unknown | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const edge = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const key = new Request(new URL("/api/weather", context.request.url).toString());
  if (edge) {
    const hit = await edge.match(key);
    if (hit) return hit;
  }

  const [twin, snapshot, warnings, radar] = await Promise.all([
    getJson(`${FLOOD}/twin`),
    getJson(`${FLOOD}/snapshot`),
    getJson(`${FLOOD}/warnings`),
    getJson(RADAR),
  ]);
  const asOf = String((twin as { data_as_of?: unknown } | null)?.data_as_of ?? "");
  const body: PhuketWeather = {
    generatedAt: new Date().toISOString(),
    flood: parsePhuketFlood(twin, asOf),
    gauges: parsePhuketGauges(snapshot),
    warnings: parsePhuketWarnings(warnings),
    radar: parseRadar(radar),
    forecast: null, // W1: TMD, once TMD_API_TOKEN is set
    attribution: "FloodDash (CC BY 4.0) with HII, RID, TMD, DDPM, GISTDA · radar RainViewer",
  };
  const res = new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": `public, max-age=${EDGE_TTL_S}`,
    },
  });
  if (edge) context.waitUntil(edge.put(key, res.clone()));
  return res;
}
