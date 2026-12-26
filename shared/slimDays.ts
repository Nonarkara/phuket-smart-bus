/**
 * Many finished service days, small. The one reader behind /period, /pace and
 * /baseline: the slim projection from KV, else the full analysis from KV made
 * slim, else the day analysed from its fixes (at most two a request, so a cold
 * call stays cheap; the days not reached are `pending`).
 */
import { analyzeDay, serviceDayWindow } from "./research.js";
import { slimDay, type CachedSlimDay } from "./pace.js";
import { readFixes, RESEARCH_RULES as RULES, toResearchFix, type D1Read } from "./researchStore.js";

export type SlimEnv = {
  FIXES: D1Read;
  GPS_HISTORY: { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> };
};

const COMPUTE_PER_REQUEST = 2;
/** Full days are 230 kB each: this many are read at a time. */
const FULL_AT_ONCE = 6;
/** s2 (2026-12-26): adds when buses left and when they reached the airport. Bump when slimDay changes. */
export const slimKey = (date: string) => `research:slim:${RULES}:s2:${date}`;
const fullKey = (date: string) => `research:${RULES}:${date}`;

/** A cached day of either size. Anything unexpected is a miss. */
function parseDay(raw: string | null): CachedSlimDay | null {
  if (!raw) return null;
  try {
    const day = JSON.parse(raw) as CachedSlimDay;
    if (!day || !Array.isArray(day.lines)) return null;
    if (!day.lines.every((l) => typeof l.routeId === "string" && typeof l.lengthM === "number" && Array.isArray(l.trips))) return null;
    return slimDay(day);
  } catch {
    return null;
  }
}

export async function readSlimDays(env: SlimEnv, dates: string[], now: number): Promise<{ days: CachedSlimDay[]; pending: string[] }> {
  const kv = env.GPS_HISTORY;
  // A failed write costs the next reader a little work. It must not cost this one the answer.
  const keep = (key: string, value: unknown) => kv.put(key, JSON.stringify(value)).catch((e: unknown) => console.warn("Could not cache", key, e));
  const days = await Promise.all(dates.map(async (date) => parseDay(await kv.get(slimKey(date)))));

  const missing = dates.flatMap((_, i) => (days[i] ? [] : [i]));
  for (let at = 0; at < missing.length; at += FULL_AT_ONCE) {
    await Promise.all(missing.slice(at, at + FULL_AT_ONCE).map(async (i) => {
      const day = parseDay(await kv.get(fullKey(dates[i]!)));
      if (!day) return;
      days[i] = day;
      await keep(slimKey(dates[i]!), day);
    }));
  }

  const pending: string[] = [];
  let computed = 0;
  for (const i of missing) {
    if (days[i]) continue;
    const date = dates[i]!;
    const window = serviceDayWindow(date);
    if (!window || computed >= COMPUTE_PER_REQUEST) { pending.push(date); continue; }
    const rows = await readFixes(env.FIXES, window);
    computed++;
    if (rows.length === 0) continue; // the collector was down that day: no record, not a zero day
    const analysed = analyzeDay(date, rows.map(toResearchFix));
    await keep(fullKey(date), { ok: true, rules: RULES, finished: true, computedAt: new Date(now).toISOString(), ...analysed });
    days[i] = slimDay(analysed);
    await keep(slimKey(date), days[i]);
  }
  return { days: days.filter((d): d is CachedSlimDay => d !== null), pending };
}
