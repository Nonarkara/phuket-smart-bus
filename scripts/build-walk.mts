/**
 * How far a rider really gets on foot from each Smart Bus stop, and which
 * buildings of the island that covers. Writes src/data/walk.json (the summary),
 * public/data/walk/island.bin (every 50 m square with a building in it) and
 * public/data/walk/<stop>.json (the ground round one stop).
 *
 *   git clone https://github.com/Nonarkara/city-hub ../city-hub && (cd ../city-hub && npm ci)
 *   npx tsx scripts/build-walk.mts ../city-hub
 *
 * The measuring is City Hub's own code (hub.nonarkara.org), read from that
 * checkout and not copied, so a stop here and a city centre there are the same
 * measurement: 80 m a minute along Overture Maps' streets, started from the
 * nearest corner. Run it again when a stop moves or Overture is newer.
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const HUB = resolve(process.argv[2] ?? "../city-hub");
const hub = (file: string) => import(pathToFileURL(resolve(HUB, "src", file)).href);
const [{ readStreets, measureWalk, WALK_M_PER_MIN: PACE }, { readOverture, clipRing, TILE_ZOOM }, { streetGraph, along, between }] =
  await Promise.all([hub("data/city-walk.ts"), hub("data/city-form.ts"), hub("lib/street-graph.ts")]);
const need = createRequire(`${HUB}/package.json`);
const [{ PMTiles }, { VectorTile }, { PbfReader }] = await Promise.all(["pmtiles", "@mapbox/vector-tile", "pbf"].map((m) => import(pathToFileURL(need.resolve(m)).href)));

type P = { x: number; y: number };
type LngLat = [number, number];
/** The middle of a square that holds the island. */
const MID: LngLat = [98.345, 7.975];
const SIDE = 54_000;
const FARTHEST_MIN = 20;
/** The drawing round a stop ends at the ten minutes a person would reach with nothing in the way. */
const DRAWN_MIN = 10;
/** A building farther than this from any street is not on the street network. */
const OFF_M = 300;
const CELL_M = 50;
/** Two posts nearer than this are one place to board: City Hub's rule. */
const ONE_STOP_M = 60;
const M_LAT = 110_570, M_LNG = 110_250, LAT0 = 8.108, LNG0 = 98.28; // the drawn island's frame, view.ts

// ── the ground ──────────────────────────────────────────────────────────────
type Shape = { id: string; ring: LngLat[][]; traced: boolean };
const n = 2 ** TILE_ZOOM;
const lngLat = (x: number, y: number, z = n): LngLat => [(x / z) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / z))) * 180) / Math.PI];

console.log("streets…");
const { tiles, release } = await readStreets(MID, SIDE);
console.log("buildings…");
const read = await readOverture("buildings", MID, (layers: any, x: number, y: number) => {
  const out: Shape[] = [];
  for (let i = 0; i < (layers.building?.length ?? 0); i++) {
    const f = layers.building.feature(i);
    if (f.type !== 3 || f.properties.is_underground === true) continue;
    const e = layers.building.extent;
    out.push({
      id: String(f.properties.id), traced: /Microsoft|Google/.test(String(f.properties["@geometry_source"])),
      ring: f.loadGeometry().map((r: P[]) => r.map((p) => lngLat(x + p.x / e, y + p.y / e))),
    });
  }
  return out;
}, SIDE);
if (read.release !== release) throw new Error(`Two releases: streets ${release}, buildings ${read.release}`);

console.log("subdistricts…");
/** The names as signs on the island spell them. Phuket Town is the city municipality: Talat Yai and Talat Nuea. */
const DISTRICTS: Record<string, string> = {
  "เทศบาลนครภูเก็ต": "Phuket Town", "ตำบลกมลา": "Kamala", "ตำบลกะทู้": "Kathu", "ตำบลกะรน": "Karon and Kata", "ตำบลฉลอง": "Chalong", "ตำบลป่าคลอก": "Pa Khlok",
  "ตำบลป่าตอง": "Patong", "ตำบลรัษฎา": "Ratsada", "ตำบลราไวย์": "Rawai", "ตำบลวิชิต": "Wichit", "ตำบลศรีสุนทร": "Si Sunthon", "ตำบลสาคู": "Sakhu",
  "ตำบลเกาะแก้ว": "Ko Kaeo", "ตำบลเชิงทะเล": "Choeng Thale", "ตำบลเทพกระษัตรี": "Thep Krasattri", "ตำบลไม้ขาว": "Mai Khao",
};
const inRings = ([x, y]: LngLat, rings: LngLat[][]) => {
  let odd = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
  }
  return odd;
};
const areas = new Map<string, Map<string, LngLat[][]>>(); // name → tile → rings
const Z = 12;
{
  const archive = new PMTiles(`https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles/${release}.0/divisions.pmtiles`);
  const z = 2 ** Z, X = (l: number) => Math.floor(((l + 180) / 360) * z), Y = (l: number) => Math.floor(((1 - Math.asinh(Math.tan((l * Math.PI) / 180)) / Math.PI) / 2) * z);
  for (let x = X(98.24); x <= X(98.47); x++) for (let y = Y(8.21); y <= Y(7.73); y++) {
    const tile = await archive.getZxy(Z, x, y);
    const layer = tile && new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers.division_area;
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer.feature(i), name = DISTRICTS[String(f.properties["@name"])];
      if (!name || f.properties.class !== "land") continue;
      const of = areas.get(name) ?? areas.set(name, new Map()).get(name)!;
      const key = `${x}/${y}`;
      of.set(key, [...(of.get(key) ?? []), ...f.loadGeometry().map((r: P[]) => r.map((p) => lngLat(x + p.x / layer.extent, y + p.y / layer.extent, z)))]);
    }
  }
}
if (areas.size !== Object.keys(DISTRICTS).length) throw new Error(`Subdistricts found: ${[...areas.keys()]}`);
const districtOf = (p: LngLat) => {
  const z = 2 ** Z, key = `${Math.floor(((p[0] + 180) / 360) * z)}/${Math.floor(((1 - Math.asinh(Math.tan((p[1] * Math.PI) / 180)) / Math.PI) / 2) * z)}`;
  for (const name of Object.values(DISTRICTS)) { const r = areas.get(name)!.get(key); if (r && inRings(p, r)) return name; }
  return null;
};

console.log("water…");
/** The sea, rivers and lagoons of one stop's surroundings, as rings; swimming pools are left out. */
const sea = new PMTiles(`https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles/${release}.0/base.pmtiles`);
const seaTiles = new Map<string, Promise<LngLat[][]>>();
const waterTile = (x: number, y: number) => {
  const key = `${x}/${y}`, z = 13;
  if (!seaTiles.has(key)) seaTiles.set(key, sea.getZxy(z, x, y).then((tile: any) => {
    const layer = tile && new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers.water, out: LngLat[][] = [];
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer.feature(i);
      if (f.type === 3 && f.properties.class !== "swimming_pool") out.push(...f.loadGeometry().map((r: P[]) => r.map((p) => lngLat(x + p.x / layer.extent, y + p.y / layer.extent, 2 ** z))));
    }
    return out;
  }));
  return seaTiles.get(key)!;
};
const waterRound = async ([lng, lat]: LngLat, m: number) => {
  const z = 2 ** 13, X = (l: number) => Math.floor(((l + 180) / 360) * z), Y = (l: number) => Math.floor(((1 - Math.asinh(Math.tan((l * Math.PI) / 180)) / Math.PI) / 2) * z);
  const out: Promise<LngLat[][]>[] = [];
  for (let x = X(lng - m / M_LNG); x <= X(lng + m / M_LNG); x++) for (let y = Y(lat + m / M_LAT); y <= Y(lat - m / M_LAT); y++) out.push(waterTile(x, y));
  return (await Promise.all(out)).flat();
};

// The main island only: Coconut Island and the rest have no road to a stop.
const land = (JSON.parse(readFileSync("src/data/island.json", "utf8")).land[0] as string).split("M").slice(1).map((d) => {
  const v = d.match(/-?\d+/g)!.map(Number);
  let x = v[0]!, y = v[1]!;
  const ring: LngLat[] = [[x, y]];
  for (let i = 2; i + 1 < v.length; i += 2) ring.push([(x += v[i]!), (y += v[i + 1]!)]);
  return ring;
}).sort((a, b) => b.length - a.length)[0]!;
const page = ([lng, lat]: LngLat): LngLat => [((LAT0 - lat) * M_LAT) / 10, ((LNG0 - lng) * M_LNG) / 10];
const nearMain = (p: LngLat) => { const q = page(p); return [[0, 0], [15, 0], [-15, 0], [0, 15], [0, -15]].some(([a, b]) => inRings([q[0] + a!, q[1] + b!], [land])); };

type Building = { at: LngLat; rings: LngLat[][]; district: string; traced: boolean; min: number };
const byId = new Map<string, Shape>();
for (const s of read.tiles.flat() as Shape[]) { const seen = byId.get(s.id); if (seen) seen.ring.push(...s.ring); else byId.set(s.id, s); }
const buildings: Building[] = [];
for (const s of byId.values()) {
  const pts = s.ring[0]!;
  const at: LngLat = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
  const district = districtOf(at);
  if (district && nearMain(at)) buildings.push({ at, rings: s.ring, district, traced: s.traced, min: Infinity });
}
console.log(`${buildings.length} buildings on the island, release ${release}`);

// ── the stops ───────────────────────────────────────────────────────────────
type Stop = { id: string; name: string; at: LngLat; lines: string[]; posts: LngLat[] };
/** The operator's own map of its stops, one post for each side of the road. The Terminal 1 to 2 shuttle is in it; Promthep Cape is not. */
const posts = (JSON.parse(readFileSync("src/data/upstream/bus_stop_all.json", "utf8")).features as { geometry: { coordinates: LngLat }; properties: { stop_name_eng: string; route: string } }[]);
const LINE: Record<string, string> = { main_line: "rawai-airport", patong_line: "patong-old-bus-station", dragon_line: "dragon-line" };
const NAME: Record<string, string> = {
  "WANLAMUN & EGG E EGG @ OLD TOWN": "Wanlamun, Old Town", "Secret cliff resort": "Secret Cliff Resort", "Beyond hotel Kata": "Beyond Hotel Kata", "Mc Donald's": "McDonald's",
  "Patong": "Patong Beach", "Vachira Phuket Hospital": "Vachira Hospital", "Dcondo Campus Kuku": "Dcondo Campus, Ku Ku", "Big C Market Thepkrasattri": "Big C Market, Thepkrasattri",
};
const flat = (a: LngLat, b: LngLat) => Math.hypot((a[0] - b[0]) * M_LNG, (a[1] - b[1]) * M_LAT);
const stops: Stop[] = [];
for (const f of posts) {
  const raw = f.properties.stop_name_eng.trim(), name = NAME[raw] ?? raw, at = f.geometry.coordinates, line = LINE[f.properties.route]!;
  const same = stops.find((q) => (q.name === name && flat(q.at, at) < 400) || flat(q.at, at) < ONE_STOP_M);
  if (same) { same.posts.push(at); if (!same.lines.includes(line)) same.lines.push(line); continue; }
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (stops.some((q) => q.id === id)) throw new Error(`Two places called ${name}`);
  stops.push({ id, name, at, lines: [line], posts: [at] });
}

// ── the whole island: minutes from the nearest stop ─────────────────────────
const g = streetGraph(tiles, MID, SIDE, TILE_ZOOM) as { at: P[]; links: { to: number; m: number }[][]; edges: { a: number; b: number; m: number; line: P[] }[]; degrees: (p: P) => LngLat };
const [ox, oy] = [g.degrees({ x: 0, y: 0 }), g.degrees({ x: 1000, y: 1000 })];
const metres = ([lng, lat]: LngLat): P => ({ x: ((lng - ox[0]) / (oy[0] - ox[0])) * 1000, y: ((lat - ox[1]) / (oy[1] - ox[1])) * 1000 });
const group = new Int32Array(g.at.length).fill(-1), size: number[] = [];
g.at.forEach((_, first) => {
  if (group[first]! >= 0) return;
  const id = size.push(0) - 1, line = [first];
  group[first] = id;
  for (let k = 0; k < line.length; k++) { size[id]!++; for (const { to } of g.links[line[k]!]!) if (group[to]! < 0) { group[to] = id; line.push(to); } }
});
const main = size.indexOf(size.reduce((a, b) => Math.max(a, b), 0));
const walked = new Float64Array(g.at.length).fill(Infinity), LIMIT = FARTHEST_MIN * PACE;
const buckets: number[][] = Array.from({ length: LIMIT + 1 }, () => []);
for (const s of stops) for (const post of s.posts) {
  const p = metres(post);
  let best = -1, far = Infinity;
  g.at.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (group[i] === main && d < far) { far = d; best = i; } });
  if (far > 200) throw new Error(`${s.name}: ${Math.round(far)} m from a corner`);
  if (far < walked[best]!) { walked[best] = far; buckets[Math.floor(far)]!.push(best); }
}
for (const bucket of buckets) for (let k = 0; k < bucket.length; k++) for (const { to, m } of g.links[bucket[k]!]!) {
  const d = walked[bucket[k]!]! + m;
  if (d < walked[to]! && d <= LIMIT) { walked[to] = d; buckets[Math.floor(d)]!.push(to); }
}

/** Pieces of street with the metres walked to them; a building is as far as the best of those near it. */
class Near {
  private grid = new Map<string, { p: P; d: number }[]>();
  add(p: P, d: number) { const k = `${Math.floor(p.x / 100)},${Math.floor(p.y / 100)}`; const c = this.grid.get(k); if (c) c.push({ p, d }); else this.grid.set(k, [{ p, d }]); }
  /** Minutes from the door, over the nearest streets; no shortcut across a block farther than the nearest street plus 50 m. */
  minutes(q: P) {
    const cx = Math.floor(q.x / 100), cy = Math.floor(q.y / 100), found: { off: number; d: number }[] = [];
    for (let x = cx - 3; x <= cx + 3; x++) for (let y = cy - 3; y <= cy + 3; y++) for (const c of this.grid.get(`${x},${y}`) ?? []) {
      const off = Math.hypot(c.p.x - q.x, c.p.y - q.y);
      if (off <= OFF_M) found.push({ off, d: c.d });
    }
    if (!found.length) return Infinity;
    const close = found.reduce((a, f) => Math.min(a, f.off), Infinity) + 50;
    return found.reduce((a, f) => (f.off <= close ? Math.min(a, f.off + f.d) : a), Infinity) / PACE;
  }
}
const island = new Near();
for (const { a, b, m, line } of g.edges) for (let i = 0, c = Math.max(1, Math.ceil(m / 15)); i < c; i++) {
  const d = ((i + 0.5) / c) * m;
  island.add(along(line, null, d).p, Math.min(walked[a]! + d, walked[b]! + m - d));
}
for (const b of buildings) b.min = island.minutes(metres(b.at));

/** within[t] = buildings whose door is at most t minutes from a stop. */
const within = (list: { min: number }[]) => Array.from({ length: FARTHEST_MIN + 1 }, (_, t) => list.filter((b) => b.min <= t).length);
const cells = new Map<string, { x: number; y: number; mins: number[] }>();
for (const b of buildings) {
  const x = Math.floor(((LAT0 - b.at[1]) * M_LAT) / CELL_M), y = Math.floor(((LNG0 - b.at[0]) * M_LNG) / CELL_M), k = `${x},${y}`;
  (cells.get(k) ?? cells.set(k, { x, y, mins: [] }).get(k)!).mins.push(b.min);
}
// Six bytes a square: x and y (int16, squares from the drawing's corner), how many buildings, minutes of the middle one (255 = over 20).
const bin = new DataView(new ArrayBuffer(cells.size * 6));
[...cells.values()].sort((a, b) => a.x - b.x || a.y - b.y).forEach((c, i) => {
  const mid = c.mins.sort((a, b) => a - b)[Math.floor(c.mins.length / 2)]!;
  bin.setInt16(i * 6, c.x, true); bin.setInt16(i * 6 + 2, c.y, true);
  bin.setUint8(i * 6 + 4, Math.min(255, c.mins.length)); bin.setUint8(i * 6 + 5, mid > FARTHEST_MIN ? 255 : Math.ceil(mid));
});

// ── the ground round each stop ──────────────────────────────────────────────
const OUT = "public/data/walk", ROUND = DRAWN_MIN * PACE + 20;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/island.bin`, Buffer.from(bin.buffer));

const summary: { id: string; name: string; lat: number; lng: number; lines: string[]; reach: number; within: number }[] = [];
for (const s of stops) {
  const walk = measureWalk(tiles, s.at, release);
  // Metres east and south of the stop, whole.
  const here = (p: LngLat): P => ({ x: (p[0] - s.at[0]) * M_LNG, y: (s.at[1] - p[1]) * M_LAT });
  const draw = (pts: LngLat[], close: boolean) => {
    const q = pts.map(here).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })).filter((p, i, all) => !i || p.x !== all[i - 1]!.x || p.y !== all[i - 1]!.y);
    if (q.length < 2) return "";
    return `M${q[0]!.x} ${q[0]!.y}l${q.slice(1, close ? -1 : undefined).map((p, i) => `${p.x - q[i]!.x} ${p.y - q[i]!.y}`).join(" ")}${close ? "z" : ""}`.replaceAll(" -", "-");
  };
  // One path a minute, the last one for what is not reached.
  const streets = Array.from({ length: DRAWN_MIN + 1 }, () => ""), ground = [...streets];
  const near = new Near();
  for (const f of walk.streets.features) {
    const t: number | undefined = f.properties.t, slot = t === undefined || t > DRAWN_MIN ? DRAWN_MIN : Math.max(0, Math.ceil(t) - 1);
    for (const line of f.geometry.coordinates as LngLat[][]) {
      const mid = here(line[Math.floor(line.length / 2)]!);
      if (Math.hypot(mid.x, mid.y) > ROUND) continue;
      streets[slot] += draw(line, false);
      if (t !== undefined) for (const p of line) near.add(here(p), t * PACE);
    }
  }
  const mine: { min: number }[] = [];
  for (const b of buildings) {
    const c = here(b.at);
    if (Math.hypot(c.x, c.y) > ROUND) continue;
    const min = near.minutes(c);
    mine.push({ min });
    ground[min > DRAWN_MIN ? DRAWN_MIN : Math.max(0, Math.ceil(min) - 1)] += b.rings.map((r) => draw(r, true)).join("");
  }
  const box = { x0: -ROUND, y0: -ROUND, x1: ROUND, y1: ROUND };
  const water = (await waterRound(s.at, ROUND)).map((r) => clipRing(r.map(here), box) as P[]).filter((r) => r.length > 2)
    .map((r) => draw([...r, r[0]!].map((p): LngLat => [s.at[0] + p.x / M_LNG, s.at[1] - p.y / M_LAT]), true)).join("");
  writeFileSync(`${OUT}/${s.id}.json`, JSON.stringify({ water, streets, ground }));
  summary.push({ id: s.id, name: s.name, lat: s.at[1], lng: s.at[0], lines: s.lines, reach: Math.round(walk.reach[DRAWN_MIN]), within: within(mine)[DRAWN_MIN]! });
}

// City Hub's own reading of its city centres, for comparison.
const baked = JSON.parse(readFileSync(resolve(HUB, "src/data/city-measures.json"), "utf8"));
const cities = baked.cities.filter((c: any) => c.values.reach !== null).map((c: any) => ({ name: c.name, reach: Math.round(c.values.reach) })).sort((a: any, b: any) => a.reach - b.reach);

writeFileSync("src/data/walk.json", `${JSON.stringify({
  release, cityHub: baked.bakedAt, metresPerMinute: PACE, cellM: CELL_M,
  tracedPct: Math.round((buildings.filter((b) => b.traced).length / buildings.length) * 100),
  buildings: buildings.length, within: within(buildings),
  districts: Object.values(DISTRICTS).map((name) => { const own = buildings.filter((b) => b.district === name); return { name, buildings: own.length, within: within(own) }; }).sort((a, b) => b.buildings - a.buildings),
  stops: summary, cities,
})}\n`);
console.log(`${stops.length} stops, ${cells.size} squares; within 10 min: ${within(buildings)[10]} of ${buildings.length}`);
