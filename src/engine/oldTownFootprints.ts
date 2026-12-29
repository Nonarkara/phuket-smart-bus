/**
 * Turns one Overpass response for the Old Town box into the small, flat
 * context layer the Old Town map frame draws under the real lines and buses.
 *
 * Context only: footprints, named streets and water. No heights are invented —
 * a building carries `levels` only where OpenStreetMap tags it. Source data is
 * © OpenStreetMap contributors (ODbL); keep the credit wherever this is drawn.
 */

/** South, west, north, east: the box around the Dragon Line stops and Terminal 1. */
export const OLD_TOWN_BBOX = { south: 7.8765, west: 98.3835, north: 7.8935, east: 98.3995 } as const;

export type LatLng = [number, number];
export type Footprint = { p: LatLng[]; levels?: number; name?: string };
export type Street = { p: LatLng[]; name?: string; kind: string };
export type OldTownLayer = {
  bbox: typeof OLD_TOWN_BBOX;
  source: string;
  fetchedAt: string;
  buildings: Footprint[];
  streets: Street[];
  water: LatLng[][];
};

type OsmElement = {
  type: string; id: number; tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
};

const MIN_AREA_M2 = 20;
const STREET_KINDS = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "service", "living_street", "pedestrian"]);

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

function ring(geom: { lat: number; lon: number }[]): LatLng[] {
  const out: LatLng[] = [];
  for (const g of geom) {
    const pt: LatLng = [r5(g.lat), r5(g.lon)];
    const last = out[out.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
  }
  return out;
}

/** Planar area in square metres, good enough at this latitude and size. */
export function areaM2(p: readonly LatLng[]): number {
  if (p.length < 3) return 0;
  const k = Math.cos((p[0]![0] * Math.PI) / 180);
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    s += a[1] * k * b[0] - b[1] * k * a[0];
  }
  return Math.abs(s / 2) * 111_320 * 111_320;
}

export function overpassQuery(b = OLD_TOWN_BBOX): string {
  const box = `${b.south},${b.west},${b.north},${b.east}`;
  return `[out:json][timeout:60];(way["building"](${box});way["highway"](${box});way["natural"="water"](${box});way["waterway"](${box}););out geom tags;`;
}

export function buildOldTownLayer(json: { elements?: OsmElement[] }, fetchedAt: string): OldTownLayer {
  const buildings: Footprint[] = [];
  const streets: Street[] = [];
  const water: LatLng[][] = [];
  for (const el of json.elements ?? []) {
    if (el.type !== "way" || !el.geometry || el.geometry.length < 2) continue;
    const t = el.tags ?? {};
    const p = ring(el.geometry);
    if (t.building) {
      if (p.length < 4 || areaM2(p) < MIN_AREA_M2) continue;
      const f: Footprint = { p };
      const lv = Number(t["building:levels"]);
      if (Number.isFinite(lv) && lv > 0 && lv < 60) f.levels = lv;
      const name = t["name:en"] ?? t.name;
      if (name) f.name = name.slice(0, 80);
      buildings.push(f);
    } else if (t.highway && STREET_KINDS.has(t.highway)) {
      const s: Street = { p, kind: t.highway };
      const name = t["name:en"] ?? t.name;
      if (name) s.name = name.slice(0, 80);
      streets.push(s);
    } else if (t.natural === "water" || t.waterway) {
      if (p.length >= 3) water.push(p);
    }
  }
  return {
    bbox: OLD_TOWN_BBOX,
    source: "© OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/copyright",
    fetchedAt,
    buildings, streets, water,
  };
}
