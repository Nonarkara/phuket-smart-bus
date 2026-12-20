/**
 * GET /api/research/baseline?dow=0..6 — the usual day for one weekday.
 *
 * For each line and direction: how many trips usually leave in each hour, the
 * usual gap that opens in each hour, and the median and slow-end (85th
 * percentile) running time, each with the number of days behind it. A figure
 * with fewer than three days behind it is null.
 *
 * Built from the same small per-day trip projection /api/research/pace reads
 * (never from fixes), so it is a few kilobytes. Cached per service day and
 * weekday, and only once every finished day has been read — a partial answer
 * is not frozen. Counts recorded COMPLETE trips, so it can undercount.
 *
 * `dow` is 0 (Sunday) to 6; absent, it is the weekday of the current service day.
 */
import { analyzeDay, serviceDayWindow } from "../../../shared/research";
import { finishedServiceDates, JSON_HEADERS, readFixes, RESEARCH_FIRST_DAY, RESEARCH_RULES as RULES, serviceDateOf, toResearchFix, type D1Read } from "../../../shared/researchStore";
import { slimDay, type CachedSlimDay } from "../../../shared/pace";
import { buildBaseline, dowOfDate } from "../../../shared/baseline";

type Env = {
  FIXES?: D1Read;
  GPS_HISTORY?: { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> };
};

const MAX_DAYS = 45;
const COMPUTE_PER_REQUEST = 2;
const CACHE_KEY = (serviceDate: string, dow: number) => `research:baseline:${RULES}:${serviceDate}:${dow}`;
const SLIM_KEY = (date: string) => `research:slim:${RULES}:${date}`;

function dayFromCache(raw: string): CachedSlimDay | null {
  try {
    const day = JSON.parse(raw) as CachedSlimDay;
    if (!day || !Array.isArray(day.lines)) return null;
    if (!day.lines.every((l) => typeof l.routeId === "string" && typeof l.lengthM === "number" && Array.isArray(l.trips))) return null;
    return { date: day.date, lines: day.lines };
  } catch {
    return null;
  }
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const { env } = context;
  if (!env.FIXES || !env.GPS_HISTORY) {
    return new Response(JSON.stringify({ ok: false, error: "research bindings are not configured" }), { status: 503, headers: JSON_HEADERS });
  }
  const now = Date.now();
  const today = serviceDateOf(now);
  const raw = new URL(context.request.url).searchParams.get("dow");
  const dow = raw === null ? dowOfDate(today) : Number(raw);
  if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
    return new Response(JSON.stringify({ ok: false, error: "dow must be 0 (Sunday) to 6" }), { status: 400, headers: JSON_HEADERS });
  }

  const key = CACHE_KEY(today, dow);
  const cached = await env.GPS_HISTORY.get(key);
  if (cached) {
    return new Response(cached, { headers: { ...JSON_HEADERS, "cache-control": "public, max-age=900", "x-research-cache": "hit" } });
  }

  // Only this weekday's days are read at all.
  const dates = finishedServiceDates(today, RESEARCH_FIRST_DAY, MAX_DAYS).filter((d) => dowOfDate(d) === dow);
  const slimHits = await Promise.all(dates.map((date) => env.GPS_HISTORY!.get(SLIM_KEY(date))));
  const days: CachedSlimDay[] = [];
  const pending: string[] = [];
  let computed = 0;

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i]!;
    const slim = slimHits[i] ? dayFromCache(slimHits[i]!) : null;
    if (slim) { days.push(slim); continue; }
    const full = await env.GPS_HISTORY.get(`research:${RULES}:${date}`);
    const fromFull = full ? dayFromCache(full) : null;
    if (fromFull) {
      days.push(fromFull);
      await env.GPS_HISTORY.put(SLIM_KEY(date), JSON.stringify(fromFull));
      continue;
    }
    const window = serviceDayWindow(date);
    if (!window || computed >= COMPUTE_PER_REQUEST) { pending.push(date); continue; }
    const rows = await readFixes(env.FIXES, window);
    computed++;
    if (rows.length === 0) continue; // the collector was down: no record, not a zero day
    const analysed = analyzeDay(date, rows.map(toResearchFix));
    await env.GPS_HISTORY.put(`research:${RULES}:${date}`, JSON.stringify({ ok: true, rules: RULES, finished: true, ...analysed }));
    const projection = slimDay(analysed);
    await env.GPS_HISTORY.put(SLIM_KEY(date), JSON.stringify(projection));
    days.push(projection);
  }

  const body = JSON.stringify({
    ok: true,
    rules: RULES,
    through: dates[dates.length - 1] ?? null,
    pending,
    ...buildBaseline(days, dow),
  });
  if (pending.length === 0) await env.GPS_HISTORY.put(key, body);
  return new Response(body, { headers: { ...JSON_HEADERS, "cache-control": pending.length ? "public, max-age=60" : "public, max-age=900" } });
}
