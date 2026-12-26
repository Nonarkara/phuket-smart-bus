/**
 * GET /api/research/period — every finished service day in the research record,
 * slimmed to its trips (no traces, no stop crossings), for cross-day insight.
 *
 * Each day also says when buses left each end and reached the airport, because
 * a trip is only written when its tracker answered from end to end. The days
 * come from shared/slimDays.ts, which says how they are cached.
 */
import type { SlimDay } from "../../../shared/insights";
import type { CachedSlimDay } from "../../../shared/pace";
import { finishedServiceDates, JSON_HEADERS, RESEARCH_FIRST_DAY, RESEARCH_RULES as RULES, serviceDateOf } from "../../../shared/researchStore";
import { readSlimDays, type SlimEnv } from "../../../shared/slimDays";

const MAX_DAYS = 45;

const wire = (day: CachedSlimDay): SlimDay => ({
  date: day.date,
  lines: day.lines.map(({ routeId, trips, left, reached }) => ({
    routeId,
    trips: trips.map((t) => ({ plate: t.plate ?? "", dir: t.dir, departMs: t.departMs, arriveMs: t.arriveMs ?? t.departMs, minutes: t.minutes })),
    ...(left && { left }),
    ...(reached && { reached }),
  })),
});

export async function onRequestGet(context: { request: Request; env: Partial<SlimEnv> }): Promise<Response> {
  const { FIXES, GPS_HISTORY } = context.env;
  if (!FIXES || !GPS_HISTORY) {
    return new Response(JSON.stringify({ ok: false, error: "research bindings are not configured" }), { status: 503, headers: JSON_HEADERS });
  }
  const now = Date.now();
  const dates = finishedServiceDates(serviceDateOf(now), RESEARCH_FIRST_DAY, MAX_DAYS);
  const { days, pending } = await readSlimDays({ FIXES, GPS_HISTORY }, dates, now);

  return new Response(JSON.stringify({ ok: true, rules: RULES, firstDay: dates[0] ?? RESEARCH_FIRST_DAY, through: dates[dates.length - 1] ?? null, days: days.map(wire), pending }), {
    headers: { ...JSON_HEADERS, "cache-control": pending.length ? "public, max-age=60" : "public, max-age=1800" },
  });
}
