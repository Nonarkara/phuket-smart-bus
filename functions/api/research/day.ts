/**
 * GET /api/research/day?date=YYYY-MM-DD — one service day (03:00→03:00 BKK)
 * of the research record, analysed: per line, each bus's time–distance trace,
 * every terminal-to-terminal trip, and the minute it passed each stop.
 * Rules: shared/research.ts. A finished day is computed once and kept in KV.
 */
import { withEdgeCache } from "../../../shared/edgeCache";
import { analyzeDay } from "../../../shared/research";
import { JSON_HEADERS, parseDate, readFixes, RESEARCH_RULES as RULES, toResearchFix, type D1Read } from "../../../shared/researchStore";

type Env = { FIXES?: D1Read; GPS_HISTORY?: { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> } };

export async function onRequestGet(context: { request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void }): Promise<Response> {
  const { env } = context;
  if (!env.FIXES) return new Response(JSON.stringify({ ok: false, error: "D1 binding FIXES is not configured" }), { status: 503, headers: JSON_HEADERS });
  const now = Date.now();
  const parsed = parseDate(new URL(context.request.url).searchParams.get("date"), now);
  if (!parsed) return new Response(JSON.stringify({ ok: false, error: "date must be YYYY-MM-DD" }), { status: 400, headers: JSON_HEADERS });
  const { date, window } = parsed;
  const finished = now >= window[1] + 10 * 60_000;
  const cacheKey = `research:${RULES}:${date}`;

  if (finished && env.GPS_HISTORY) {
    const hit = await env.GPS_HISTORY.get(cacheKey);
    if (hit) return new Response(hit, { headers: { ...JSON_HEADERS, "cache-control": "public, max-age=3600", "x-research-cache": "hit" } });
  }
  if (now < window[0]) return new Response(JSON.stringify({ ok: false, error: `${date} has not started` }), { status: 404, headers: JSON_HEADERS });

  // A running day is a full scan of the day's fixes and about 3 s of analysis.
  return withEdgeCache(context, `research-day/${RULES}/${date}/${finished}`, finished ? 3600 : 60, () => build(env, env.FIXES!, date, window, finished, now, cacheKey));
}

async function build(env: Env, db: D1Read, date: string, window: [number, number], finished: boolean, now: number, cacheKey: string): Promise<Response> {
  const rows = await readFixes(db, window);
  const body = JSON.stringify({
    ok: true, rules: RULES, finished, computedAt: new Date(now).toISOString(),
    window: { from: new Date(window[0]).toISOString(), to: new Date(window[1]).toISOString() },
    ...analyzeDay(date, rows.map(toResearchFix)),
  });
  if (finished && env.GPS_HISTORY && rows.length > 0) await env.GPS_HISTORY.put(cacheKey, body);
  return new Response(body, { headers: JSON_HEADERS });
}
