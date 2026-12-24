/**
 * Phuket weather slice — pure parsing, shared by the edge relay and the app.
 *
 * Every block carries its own `source` and `asOf`. A block that could not be
 * read is `null`, never a guess: the screen says "unavailable".
 *
 * FloodDash (flood.nonarkara.org) is CC BY 4.0 — attribute FloodDash and keep
 * the upstream credits (HII, RID, TMD, DDPM, GISTDA). Its band/score is its
 * own sensor-derived model and is NOT an official warning.
 */
export const PHUKET_PROVINCE_CODE = "83";

export type FloodBand = "normal" | "watch" | "warning" | "alert" | "unknown";

export interface PhuketFlood {
  source: "FloodDash";
  asOf: string;
  band: FloodBand;
  /** FloodDash's own score. Not a probability. */
  score: number | null;
  headEn: string;
  headTh: string;
  reasonEn: string;
  reasonTh: string;
  rain24hMm: number | null;
  wetness: string | null;
  stationsAtL4: number;
  stationsAtL5: number;
  etaHours: number | null;
}

export interface PhuketGauge {
  key: string;
  nameTh: string;
  nameEn: string;
  lat: number;
  lng: number;
  rain1hMm: number | null;
  rain24hMm: number | null;
  obsTime: string;
  ageMin: number;
  stale: boolean;
  /** FloodDash's own confidence in the reading ("ok", "stale", "absent"…). */
  confidence: string;
}

/** A rain gauge reports about hourly. Older than this is not a current reading. */
export const GAUGE_FRESH_MIN = 90;

/**
 * Age of a gauge reading against the CURRENT time. `obsTime` is Bangkok wall
 * time without a zone ("2026-12-22T16:00"). The age is never taken from the
 * snapshot's own clock: a stalled source would then always look fresh.
 */
export function gaugeAgeMin(g: Pick<PhuketGauge, "obsTime">, nowMs: number): number | null {
  const wall = g.obsTime.length === 16 ? `${g.obsTime}:00` : g.obsTime;
  const t = Date.parse(`${wall}+07:00`);
  return Number.isFinite(t) ? Math.max(0, Math.round((nowMs - t) / 60_000)) : null;
}

export function isGaugeFresh(g: PhuketGauge, nowMs: number): boolean {
  const age = gaugeAgeMin(g, nowMs);
  return age !== null && age <= GAUGE_FRESH_MIN && g.confidence !== "absent";
}

/** What may be said about flooding now, the same for every screen. */
export interface FloodReading {
  /** "old": the all-clear rests on gauges that have not reported lately, so it is not repeated as current. */
  state: "none" | "old" | "current";
  headline: string;
  /** Bangkok wall time of the newest Phuket gauge; null when unknown. */
  readAt: string | null;
  fresh: PhuketGauge[];
  total: number;
}

/**
 * An all-clear is only passed on while at least one Phuket gauge is fresh.
 * A warning is never held back for its age: it is shown with its time.
 */
export function floodReading(w: Pick<PhuketWeather, "flood" | "gauges"> | null, nowMs: number): FloodReading {
  const gauges = w?.gauges ?? [];
  const fresh = gauges.filter((g) => isGaugeFresh(g, nowMs));
  const newest = gauges
    .filter((g) => gaugeAgeMin(g, nowMs) !== null)
    .reduce((m, g) => (g.obsTime > m ? g.obsTime : m), "");
  const base = { readAt: newest ? newest.slice(11, 16) : null, fresh, total: gauges.length };
  const flood = w?.flood;
  if (!flood || flood.band === "unknown") return { ...base, state: "none", headline: "Unknown" };
  const headline = flood.headEn || flood.band;
  const old = Array.isArray(w?.gauges) && fresh.length === 0;
  if (old && flood.band === "normal") return { ...base, state: "old", headline: "Unknown" };
  return { ...base, state: "current", headline };
}

export interface RadarFrame {
  /** unix seconds */
  time: number;
  path: string;
  kind: "past" | "nowcast";
}

export interface PhuketWeather {
  generatedAt: string;
  flood: PhuketFlood | null;
  /** Null when the station list did not arrive; empty when it holds none for Phuket. */
  gauges: PhuketGauge[] | null;
  warnings: { source: string; titleTh: string; titleEn: string }[] | null;
  radar: { source: "RainViewer"; host: string; frames: RadarFrame[] } | null;
  /** Filled when a forecast token is configured (TMD). Null = not configured / unavailable. */
  forecast: PhuketForecast | null;
  attribution: string;
}

export interface PhuketForecast {
  source: string;
  asOf: string;
  hours: { time: string; rainMm: number | null; rainProbPct: number | null }[];
}

const BANDS: FloodBand[] = ["normal", "watch", "warning", "alert"];
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function parsePhuketFlood(twin: unknown, asOf: string): PhuketFlood | null {
  const provinces = (twin as { provinces?: unknown[] } | null)?.provinces;
  if (!Array.isArray(provinces)) return null;
  const p = provinces.find((x) => (x as { code?: unknown })?.code === PHUKET_PROVINCE_CODE) as
    | Record<string, unknown>
    | undefined;
  if (!p) return null;
  const rawBand = str(p.band) as FloodBand;
  return {
    source: "FloodDash",
    asOf,
    band: BANDS.includes(rawBand) ? rawBand : "unknown",
    score: num(p.score),
    headEn: str(p.head_en),
    headTh: str(p.head_th),
    reasonEn: str(p.reason_en),
    reasonTh: str(p.reason_th),
    rain24hMm: num(p.rain_24h_mm),
    wetness: str(p.wetness_band) || null,
    stationsAtL4: num(p.stations_l4) ?? 0,
    stationsAtL5: num(p.stations_l5) ?? 0,
    etaHours: num(p.eta_hours),
  };
}

export function parsePhuketGauges(snapshot: unknown): PhuketGauge[] | null {
  const rain = (snapshot as { rain?: unknown[] } | null)?.rain;
  if (!Array.isArray(rain)) return null;
  const out: PhuketGauge[] = [];
  for (const r of rain as Record<string, unknown>[]) {
    if (r?.province_code !== PHUKET_PROVINCE_CODE) continue;
    const lat = num(r.lat);
    const lng = num(r.lng);
    if (lat === null || lng === null) continue;
    out.push({
      key: str(r.key),
      nameTh: str(r.name_th),
      nameEn: str(r.name_en) || str(r.name_th),
      lat,
      lng,
      rain1hMm: num(r.rain_1h),
      rain24hMm: num(r.rain_24h),
      obsTime: str(r.obs_time),
      ageMin: num(r.age_min) ?? 0,
      stale: r.stale === true,
      confidence: str(r.data_confidence),
    });
  }
  return out;
}

export function parseRadar(maps: unknown): PhuketWeather["radar"] {
  const m = maps as { host?: unknown; radar?: { past?: unknown[]; nowcast?: unknown[] } } | null;
  const host = str(m?.host);
  if (!host.startsWith("https://")) return null;
  const take = (list: unknown[] | undefined, kind: RadarFrame["kind"]): RadarFrame[] =>
    (list ?? []).flatMap((f) => {
      const time = num((f as { time?: unknown })?.time);
      const path = str((f as { path?: unknown })?.path);
      return time !== null && path.startsWith("/") ? [{ time, path, kind }] : [];
    });
  const frames = [...take(m?.radar?.past, "past"), ...take(m?.radar?.nowcast, "nowcast")];
  return frames.length ? { source: "RainViewer", host, frames } : null;
}

/** Warnings that name Phuket, from FloodDash's /api/warnings. Null when the feed is unreadable. */
export function parsePhuketWarnings(feed: unknown): PhuketWeather["warnings"] {
  const list = (feed as { warnings?: unknown[] } | null)?.warnings;
  if (!Array.isArray(list)) return null;
  return (list as Record<string, unknown>[])
    .filter((w) => /ภูเก็ต|phuket/i.test(JSON.stringify(w)))
    .map((w) => ({
      source: str(w.source) || "FloodDash",
      titleTh: str(w.title_th) || str(w.title),
      titleEn: str(w.title_en) || str(w.title),
    }));
}
