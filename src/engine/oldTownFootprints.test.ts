import { describe, expect, it } from "vitest";
import { areaM2, buildOldTownLayer, overpassQuery, OLD_TOWN_BBOX } from "./oldTownFootprints";

const sq = (lat: number, lon: number, d: number) => [
  { lat, lon }, { lat, lon: lon + d }, { lat: lat + d, lon: lon + d }, { lat: lat + d, lon }, { lat, lon },
];

describe("Old Town footprints", () => {
  it("keeps real buildings, drops specks, never invents heights", () => {
    const layer = buildOldTownLayer({ elements: [
      { type: "way", id: 1, tags: { building: "yes", "building:levels": "3", name: "Shophouse" }, geometry: sq(7.884, 98.388, 0.0002) },
      { type: "way", id: 2, tags: { building: "yes" }, geometry: sq(7.884, 98.389, 0.0002) },
      { type: "way", id: 3, tags: { building: "yes" }, geometry: sq(7.884, 98.39, 0.00001) },
      { type: "way", id: 4, tags: { highway: "residential", name: "Dibuk Road" }, geometry: sq(7.885, 98.388, 0.0003) },
      { type: "way", id: 5, tags: { highway: "footway" }, geometry: sq(7.885, 98.388, 0.0003) },
    ] }, "2026-12-21T00:00:00Z");
    expect(layer.buildings).toHaveLength(2);
    expect(layer.buildings[0]).toMatchObject({ levels: 3, name: "Shophouse" });
    expect(layer.buildings[1]!.levels).toBeUndefined();
    expect(layer.streets).toEqual([expect.objectContaining({ name: "Dibuk Road", kind: "residential" })]);
    expect(layer.source).toContain("OpenStreetMap");
  });
  it("measures area in square metres", () => {
    const p = sq(7.884, 98.388, 0.0002).map((g) => [g.lat, g.lon] as [number, number]);
    expect(areaM2(p)).toBeGreaterThan(400);
    expect(areaM2(p)).toBeLessThan(550);
  });
  it("asks Overpass for the stop box", () => {
    const q = overpassQuery();
    expect(q).toContain(`${OLD_TOWN_BBOX.south},${OLD_TOWN_BBOX.west}`);
  });
});
