import { describe, expect, it } from "vitest";
import { floodReading, GAUGE_FRESH_MIN, gaugeAgeMin, isGaugeFresh, parsePhuketFlood, parsePhuketGauges, parsePhuketWarnings, parseRadar } from "./weather";

describe("phuket weather parsing", () => {
  it("reads Phuket's band from the twin and nothing else", () => {
    const twin = { provinces: [{ code: "82", band: "alert" }, { code: "83", band: "watch", score: 24, head_en: "Keep watch", rain_24h_mm: 71.5, stations_l4: 0, stations_l5: 0, eta_hours: null }] };
    const f = parsePhuketFlood(twin, "t");
    expect(f?.band).toBe("watch");
    expect(f?.score).toBe(24);
    expect(f?.rain24hMm).toBe(71.5);
    expect(f?.etaHours).toBeNull();
  });
  it("is null, not a guess, when Phuket or the feed is missing", () => {
    expect(parsePhuketFlood({ provinces: [{ code: "82" }] }, "t")).toBeNull();
    expect(parsePhuketFlood(null, "t")).toBeNull();
  });
  it("keeps an unrecognised band as unknown", () => {
    expect(parsePhuketFlood({ provinces: [{ code: "83", band: "purple" }] }, "t")?.band).toBe("unknown");
  });
  it("keeps only Phuket gauges with coordinates", () => {
    const g = parsePhuketGauges({ rain: [{ province_code: "19", lat: 1, lng: 1 }, { province_code: "83", key: "a", lat: 8, lng: 98, rain_1h: 0, rain_24h: 23, age_min: 119, stale: false }, { province_code: "83", key: "b" }] });
    expect(g!.map((x) => x.key)).toEqual(["a"]);
    expect(g![0]!.rain24hMm).toBe(23);
    expect(parsePhuketGauges(null)).toBeNull();
  });
  it("orders radar frames past then nowcast and rejects odd hosts", () => {
    const r = parseRadar({ host: "https://tilecache.rainviewer.com", radar: { past: [{ time: 1, path: "/v2/radar/1" }], nowcast: [{ time: 2, path: "/v2/radar/n2" }] } });
    expect(r?.frames.map((f) => f.kind)).toEqual(["past", "nowcast"]);
    expect(parseRadar({ host: "http://evil", radar: { past: [{ time: 1, path: "/x" }] } })).toBeNull();
  });
  it("filters warnings to Phuket and reports an unreadable feed as null", () => {
    expect(parsePhuketWarnings({ warnings: [{ title: "Flood Phuket" }, { title: "Chiang Mai" }] })).toHaveLength(1);
    expect(parsePhuketWarnings({})).toBeNull();
  });
  it("ages a gauge against the clock now, in Bangkok time", () => {
    const now = Date.parse("2026-12-22T11:08:00Z"); // 18:08 Bangkok
    expect(gaugeAgeMin({ obsTime: "2026-12-22T16:00" }, now)).toBe(128);
    expect(gaugeAgeMin({ obsTime: "bad" }, now)).toBeNull();
  });
  it("a stalled gauge is stale however fresh the snapshot is", () => {
    const now = Date.parse("2026-12-22T11:08:00Z");
    const g = (obsTime: string) => ({ key: "k", nameTh: "", nameEn: "", lat: 0, lng: 0, rain1hMm: 0, rain24hMm: 1, obsTime, ageMin: 5, stale: false, confidence: "ok" });
    expect(isGaugeFresh(g("2026-12-22T16:00"), now)).toBe(false);
    expect(isGaugeFresh(g("2026-12-22T16:50"), now)).toBe(true);
    expect(GAUGE_FRESH_MIN).toBe(90);
  });
  it("does not repeat an all-clear on late gauges, and never holds a warning back", () => {
    const now = Date.parse("2026-12-22T11:08:00Z");
    const say = (band: string, obsTime: string | null) => floodReading({
      flood: parsePhuketFlood({ provinces: [{ code: "83", band, head_en: band === "normal" ? "All clear" : "Keep watch" }] }, "t"),
      gauges: obsTime ? parsePhuketGauges({ rain: [{ province_code: "83", key: "a", lat: 8, lng: 98, obs_time: obsTime }] }) : null,
    }, now);
    expect(say("normal", "2026-12-22T16:50")).toMatchObject({ state: "current", headline: "All clear", readAt: "16:50" });
    expect(say("normal", "2026-12-22T14:00")).toMatchObject({ state: "old", headline: "Unknown", readAt: "14:00" });
    expect(say("watch", "2026-12-22T14:00")).toMatchObject({ state: "current", headline: "Keep watch" });
    expect(say("normal", null)).toMatchObject({ state: "current", readAt: null });
    expect(floodReading(null, now)).toMatchObject({ state: "none", headline: "Unknown" });
  });
});
