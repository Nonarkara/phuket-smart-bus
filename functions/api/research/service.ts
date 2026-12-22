/**
 * GET /api/research/service?date=YYYY-MM-DD — one service day, as service.
 *
 * /api/research/day answers a research question and carries the answer for
 * every bus on every line: the time–distance trace that the Marey diagram is
 * drawn from. An operations wall asks a different question — which trips ran
 * today, when did each one leave, when did it arrive — and it asks it every
 * few minutes, on a day that is still running. Pulling a 26,000-fix day with
 * every trace in it to answer that is the wrong shape: the payload is 140 kB
 * of geometry the wall never draws.
 *
 * So this is the same analysis (shared/research.ts, rules v2), projected to
 * the trips: /api/research/service?date=2026-10-28 answers with the airport
 * line's 24 recorded trips, each with the minute it left and the minute it
 * arrived. Nothing is invented and nothing is dropped: a trip that the record
 * does not contain is a trip the record does not contain, and the projection
 * says which buses were on the line.
 *
 * The running day is re-analysed at most every two minutes. A finished day is
 * analysed once and never changes, so it is cached for good.
 *
 * Rules: shared/research.ts. Cached under research:service:<rules>:<shape>:<date>.
 */
import { analyzeDay, serviceDayFrom, serviceDayWindow, type ResearchDay } from "../../../shared/research";
import { JSON_HEADERS, readFixes, RESEARCH_RULES as RULES, toResearchFix, type D1Read } from "../../../shared/researchStore";
import { serviceExtras } from "../../../shared/serviceRecord";
import { bangkokDate, summarizeGpsDay, type GpsDay } from "../../../shared/gpsBatch";

type Env = {
  FIXES?: D1Read;
  GPS_HISTORY?: {
    get(key: string): Promise<string | null>;
    get(key: string, type: "json"): Promise<unknown>;
    put(key: string, value: string): Promise<void>;
  };
};
type FinalDay = ResearchDay & { rules: string; finished: boolean; computedAt?: string };

/**
 * The cached body's SHAPE. v3 (2026-10-29) adds `departures` to every line;
 * a v2 body — finished days are cached for good — has none, and the wall
 * would read "no bus has left" from it. v4 adds `shortRuns` and `unrecorded`
 * to the Airport line. Bump when the projection changes.
 */
const SHAPE = "v4";
/** A day that is still running changes; it is re-analysed at most this often. */
const RUNNING_TTL_MS = 120_000;

function isFresh(body: { finished?: boolean; computedAt?: string }, finished: boolean, now: number): boolean {
  if (body.finished !== finished) return false;
  if (finished) return true;
  const at = Date.parse(body.computedAt ?? "");
  return Number.isFinite(at) && at <= now && now - at < RUNNING_TTL_MS;
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const { env } = context;
  if (!env.FIXES) {
    return new Response(JSON.stringify({ ok: false, error: "D1 binding FIXES is not configured" }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }
  const now = Date.now();
  const requested = new URL(context.request.url).searchParams.get("date");
  const date = requested ?? new Date(now + 7 * 3_600_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return new Response(JSON.stringify({ ok: false, error: "date must be YYYY-MM-DD" }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }
  const window = serviceDayWindow(date);
  if (!window) {
    return new Response(JSON.stringify({ ok: false, error: "date must be YYYY-MM-DD" }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }
  // A service day ends at 03:00 the next morning; before it starts, there is
  // nothing to serve and saying "0 trips" would be a different claim.
  const finished = now >= window[1] + 10 * 60_000;
  if (now < window[0]) {
    return new Response(JSON.stringify({ ok: false, error: `${date} has not started` }), {
      status: 404,
      headers: JSON_HEADERS,
    });
  }

  // A poll started before the cutoff can finish after a closing poll. Use
  // separate keys so its delayed write cannot replace the final projection.
  const key = `research:service:${RULES}:${SHAPE}:${date}${finished ? ":final" : ""}`;
  if (env.GPS_HISTORY) {
    const hit = await env.GPS_HISTORY.get(key);
    if (hit) {
      try {
        const body = JSON.parse(hit);
        if (body?.ok === true && body.date === date && body.rules === RULES &&
            Array.isArray(body.lines) && isFresh(body, finished, now)) {
          return new Response(hit, {
            headers: { ...JSON_HEADERS, "cache-control": finished ? "public, max-age=3600" : "no-store", "x-research-cache": "hit" },
          });
        }
      } catch {
        // A corrupt cache entry is a miss, not a failure: fall through and
        // recompute rather than serving a broken body.
      }
    }
  }

  try {
    // /day, /period and /pace can already have frozen the authoritative
    // final analysis. Project the same snapshot when late fixes have since
    // reached D1, so /service cannot disagree with the published day.
    const finalDay = finished
      ? await env.GPS_HISTORY?.get(`research:${RULES}:${date}`, "json").catch(() => null) as FinalDay | null | undefined
      : null;
    const recorded = finalDay?.date === date && finalDay.rules === RULES && finalDay.finished === true &&
        Number.isFinite(finalDay.fixes) && Array.isArray(finalDay.unassigned) &&
        Array.isArray(finalDay.lines) && finalDay.lines.every((line) =>
          Array.isArray(line?.buses) && Array.isArray(line.trips) && Array.isArray(line.departures))
      ? finalDay
      : null;
    const analysed = recorded ?? analyzeDay(date, (await readFixes(env.FIXES, window)).map(toResearchFix));
    const projected = serviceDayFrom(analysed, finished, recorded?.computedAt ?? new Date(now).toISOString());
    const extras = serviceExtras(analysed, finished, now);
    const body = JSON.stringify({
      ok: true,
      rules: RULES,
      ...projected,
      lines: projected.lines.map((line) => ({ ...line, ...extras[line.routeId] })),
      fleet: await fleetTotals(env, date, now),
    });
    if (env.GPS_HISTORY && analysed.fixes > 0) {
      // Concurrent readers can hit KV's per-key write limit. A successful
      // read of the record still answers the request in that case.
      await env.GPS_HISTORY.put(key, body).catch((error: unknown) => {
        console.warn("Could not cache service projection", date, error);
      });
    }
    return new Response(body, {
      headers: { ...JSON_HEADERS, "cache-control": finished && analysed.fixes > 0 ? "public, max-age=3600" : "no-store" },
    });
  } catch (error) {
    console.warn("Could not read service record", date, error);
    return new Response(JSON.stringify({ ok: false, date, error: "Service record temporarily unavailable" }), {
      status: 503, headers: { ...JSON_HEADERS, "cache-control": "no-store" },
    });
  }
}

/**
 * The collector's own day ledger: how far the fleet drove, how many runs it
 * made, how much of the service window was sampled.
 *
 * This is a DIFFERENT record from the one above — the research record counts
 * line trips from the fixes, the collector counts kilometres and runs from
 * the samples it took — and the wall wants both. They are read together here
 * so the screen asks the record once instead of twice, and so the two can
 * never be pulled from different moments in time.
 *
 * A missing ledger is null, not zero: a day the collector never sampled is a
 * day without a figure, and saying "0 km" would be a different claim.
 */
async function fleetTotals(env: Env, date: string, now: number): Promise<Record<string, unknown> | null> {
  if (!env.GPS_HISTORY) return null;
  const stored = (await env.GPS_HISTORY.get(`day:${date}`, "json")) as GpsDay | null;
  if (!stored?.vehicles) return null;
  const summary = summarizeGpsDay(stored, now);
  return {
    date: summary.date,
    vehicles: summary.totalTrackedVehicles,
    moved: summary.busesMoved,
    km: summary.totalKmTracked,
    kmBasis: summary.kmBasis,
    runs: summary.totalRuns,
    hoursMoving: summary.totalHoursMoving,
    reachedAirport: summary.busesReachedAirport,
    noFix: summary.busesNoFix,
    countersReporting: summary.countersReporting,
    coveragePct: summary.coverage?.coveragePct ?? null,
    updatedAt: stored.updatedAt ?? null,
  };
}
