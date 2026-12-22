import { describe, expect, it } from "vitest";
import { parsePhuketFlood, parsePhuketGauges, parsePhuketWarnings, parseRadar } from "./weather";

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
    expect(g.map((x) => x.key)).toEqual(["a"]);
    expect(g[0].rain24hMm).toBe(23);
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
});
