/**
 * What the windscreen looks out on: the far hills once, and the country beside
 * the road in squares of 320 m that come and go with the bus.
 */
import * as THREE from "three";
import { BAY, board, canvas, PLANTS, seeded, SIGNS, texture, type Rand } from "./paint";
import { COVER, type Building, type World } from "./world";

export const SQUARE = 320;
const FINE = 10;
/** Every material the drive shares. Made once, in drive.ts. */
export type Kit = {
  painted: (map: THREE.Texture) => THREE.Material; far: THREE.Material; wall: THREE.Material; sign: THREE.Material; plant: THREE.Material; plain: THREE.Material;
  road: Record<"two-way" | "hill" | "one-way", THREE.Material>; path: THREE.Material; wire: THREE.Material; glow: THREE.Material; pool: THREE.Material;
  grain: HTMLCanvasElement; phone: boolean;
};

/** Triangles added one four-cornered face at a time. */
export class Mesher {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; lit: number[] = []; ix: number[] = [];
  /** Corners run anticlockwise as seen from outside. */
  quad(a: number[], b: number[], c: number[], d: number[], uv: [number, number, number, number], tint: THREE.Color, lit = 0, normal?: number[]) {
    const o = this.p.length / 3, ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = d[0]! - a[0]!, vy = d[1]! - a[1]!, vz = d[2]! - a[2]!;
    let m = normal;
    if (!m) { const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1; m = [x / l, y / l, z / l]; }
    this.p.push(...a, ...b, ...c, ...d); this.uv.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    for (let k = 0; k < 4; k++) { this.n.push(m[0]!, m[1]!, m[2]!); this.c.push(tint.r, tint.g, tint.b); this.lit.push(lit); }
    this.ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  /** A box standing on y, turned about its own middle. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, turn: number, tint: THREE.Color, uv: [number, number, number, number] = [0, 0, 1, 1]) {
    const c = Math.cos(turn), s = Math.sin(turn), at = (u: number, v: number, t: number) => [x + u * c - v * s, y + t, z + u * s + v * c];
    const [a, b, e, f] = [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]] as const;
    for (const [p, q] of [[a, b], [b, e], [e, f], [f, a]] as const) this.quad(at(p[0], p[1], 0), at(q[0], q[1], 0), at(q[0], q[1], h), at(p[0], p[1], h), uv, tint);
    this.quad(at(a[0], a[1], h), at(b[0], b[1], h), at(e[0], e[1], h), at(f[0], f[1], h), uv, tint);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute("lit", new THREE.Float32BufferAttribute(this.lit, 1)); g.setIndex(this.ix);
    return g;
  }
}

const GROUND: Record<number, string> = {
  [COVER.grass]: "#77873f", [COVER.wood]: "#36451f", [COVER.town]: "#8d8f62", [COVER.sand]: "#e8d6ab", [COVER.water]: "#5b7269", [COVER.orchard]: "#69773a", [COVER.mangrove]: "#54613a",
};
const FAR: Record<number, string> = {
  [COVER.grass]: "#8fa256", [COVER.wood]: "#5c7a3a", [COVER.town]: "#b3a88f", [COVER.sand]: "#fff0cf", [COVER.water]: "#6d8a88", [COVER.orchard]: "#6f8a44", [COVER.mangrove]: "#5a7048",
};
const WALLS = ["#f3ead6", "#efe0c2", "#e6d3b0", "#f4f1ea", "#dfe6e2", "#f0d5bf", "#d8e2e8", "#e9e3b8", "#f1c9b2", "#cfdccb", "#ffffff", "#e2ded4"].map((c) => new THREE.Color(c));
const ROOFS = ["#a9502f", "#8f4530", "#b2673f", "#5f6f63", "#4d6277", "#7a5a48", "#96a09f"].map((c) => new THREE.Color(c));
const WHITE = new THREE.Color("#ffffff");
const cellUv = (i: number, u = 1): [number, number, number, number] => { const x = (i % 4) / 4, y = 1 - (Math.floor(i / 4) + 1) / 4, e = 0.002; return [x + e, y + e, x + u / 4 - e, y + 0.25 - e]; };

/** The squares the road runs through, and what belongs to each. */
export class Squares {
  readonly keys = new Set<string>();
  private built = new Map<string, Building[]>();
  private streets = new Map<string, number[]>();
  constructor(readonly w: World) {
    const add = (x: number, z: number, r: number) => { for (let a = Math.floor((x - r) / SQUARE); a <= Math.floor((x + r) / SQUARE); a++) for (let b = Math.floor((z - r) / SQUARE); b <= Math.floor((z + r) / SQUARE); b++) this.keys.add(`${a},${b}`); };
    for (let i = 0; i < w.n; i += 8) add(w.rx[i]!, w.rz[i]!, 210);
    const push = <T>(m: Map<string, T[]>, k: string, v: T) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    for (const b of w.buildings) { const k = `${Math.floor(b.x / SQUARE)},${Math.floor(b.z / SQUARE)}`; this.keys.add(k); push(this.built, k, b); }
    w.streets.forEach((s, i) => {
      const seen = new Set<string>();
      for (let k = 0; k < s.x.length; k++) for (const ox of [-8, 8]) for (const oz of [-8, 8]) seen.add(`${Math.floor((s.x[k]! + ox) / SQUARE)},${Math.floor((s.z[k]! + oz) / SQUARE)}`);
      for (const k of seen) push(this.streets, k, i);
    });
  }
  buildings(k: string) { return this.built.get(k) ?? []; }
  streetsIn(k: string) { return (this.streets.get(k) ?? []).map((i) => this.w.streets[i]!); }
}

/* ---------------- The far country: the terrain grid itself, in blocks. */
export function farLand(w: World, squares: Squares, kit: Kit): THREE.Group {
  const { cell, gx0, gz0, gw, gh } = w.head, group = new THREE.Group(), SPAN = 40, tint = new THREE.Color();
  const colours = Object.fromEntries(Object.entries(FAR).map(([k, v]) => [k, new THREE.Color(v)]));
  const block = (i0: number, j0: number, by: number): THREE.BufferGeometry | null => {
    const nx = Math.min(SPAN, gw - 1 - i0) / by, nz = Math.min(SPAN, gh - 1 - j0) / by, p: number[] = [], c: number[] = [], uv: number[] = [], ix: number[] = [];
    let dry = false;
    for (let j = -1; j <= nz + 1; j++) for (let i = -1; i <= nx + 1; i++) {
      const skirt = i < 0 || j < 0 || i > nx || j > nz, a = i0 + Math.min(nx, Math.max(0, i)) * by, b = j0 + Math.min(nz, Math.max(0, j)) * by;
      const x = gx0 + a * cell, z = gz0 + b * cell;
      let y = w.ground[b * gw + a]!;
      if (y > 0) dry = true;
      const cover = w.coverAt(x + 1, z + 1);
      if (cover === COVER.wood && y > 4) y += 3 + 5 * Math.abs(Math.sin(a * 12.9898 + b * 78.233));
      // Where a detailed square will stand, the far land keeps below it.
      const inside = (ox: number, oz: number) => squares.keys.has(`${Math.floor((x + ox) / SQUARE)},${Math.floor((z + oz) / SQUARE)}`);
      if (inside(1, 1) && inside(-1, 1) && inside(1, -1) && inside(-1, -1)) { for (const ox of [-26, 0, 26]) for (const oz of [-26, 0, 26]) y = Math.min(y, w.groundY(x + ox, z + oz)); y -= 7; }
      p.push(x, skirt ? y - 30 : y, z);
      tint.copy(colours[cover]!).multiplyScalar(0.9 + 0.2 * Math.abs(Math.sin(a * 3.7 + b * 9.1)));
      c.push(tint.r, tint.g, tint.b); uv.push(x / 170, z / 170);
    }
    if (!dry) return null;
    const row = nx + 3;
    for (let j = 0; j < nz + 2; j++) for (let i = 0; i < nx + 2; i++) { const o = j * row + i; ix.push(o, o + row, o + 1, o + 1, o + row, o + row + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  };
  /** Crowns standing out of the far woods, so a hill has a rough edge against the sky. */
  const crowns = (i0: number, j0: number): THREE.Mesh | null => {
    const r = seeded(i0 * 53 + j0 * 97 + 3), list: Plant[] = [], gap = kit.phone ? 44 : 27;
    for (let z = gz0 + j0 * cell; z < gz0 + (j0 + SPAN) * cell; z += gap) for (let x = gx0 + i0 * cell; x < gx0 + (i0 + SPAN) * cell; x += gap) {
      const px = x + r() * gap, pz = z + r() * gap, kind = r(), y = w.gridY(px, pz);
      if (w.coverAt(px, pz) !== COVER.wood || y < 2 || squares.keys.has(`${Math.floor(px / SQUARE)},${Math.floor(pz / SQUARE)}`)) continue;
      list.push({ kind: kind < 0.6 ? PLANTS.jungle : PLANTS.bush, x: px, y: y - 5, z: pz, size: 1.5 + r() * 0.8, turn: r() * 3, shade: 0.75 + r() * 0.3 });
    }
    return list.length ? plantMesh(list, kit, 2) : null;
  };
  for (let j = 0; j < gh - 1; j += SPAN) for (let i = 0; i < gw - 1; i += SPAN) {
    const coarse = block(i, j, 4);
    if (!coarse) continue;
    const lod = new THREE.LOD(), mid = new THREE.Vector3(gx0 + (i + SPAN / 2) * cell, 0, gz0 + (j + SPAN / 2) * cell);
    const near = new THREE.Mesh(new THREE.BufferGeometry(), kit.far), edge = kit.phone ? 2200 : 4200;
    lod.userData.prepare = (eye: THREE.Vector3) => { if (!near.userData.made && eye.distanceTo(mid) < edge + 50) { near.userData.made = true; near.geometry = block(i, j, 1) ?? near.geometry; const t = crowns(i, j); if (t) near.add(t); } };
    const all = new THREE.Mesh(coarse, kit.far);
    for (const m of [near, all]) m.position.sub(mid); // the block's own points are world points
    lod.position.copy(mid); lod.addLevel(near, 0); lod.addLevel(all, edge);
    group.add(lod);
  }
  return group;
}

/** Points in this square that a tree may not stand on: streets and houses. 2 m to a cell. */
class Taken {
  private a = new Uint8Array(164 * 164);
  constructor(readonly x0: number, readonly z0: number) {}
  disc(x: number, z: number, r: number) {
    const i0 = Math.max(0, Math.floor((x - r - this.x0) / 2) + 2), i1 = Math.min(163, Math.floor((x + r - this.x0) / 2) + 2), j0 = Math.max(0, Math.floor((z - r - this.z0) / 2) + 2), j1 = Math.min(163, Math.floor((z + r - this.z0) / 2) + 2);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.a[j * 164 + i] = 1;
  }
  has(x: number, z: number) { return this.a[(Math.floor((z - this.z0) / 2) + 2) * 164 + Math.floor((x - this.x0) / 2) + 2] === 1; }
}

const PLANT_SIZE: Record<number, [number, number]> = { [PLANTS.rain]: [15, 12], [PLANTS.bush]: [10, 10], [PLANTS.palm]: [9, 12], [PLANTS.pine]: [7, 16], [PLANTS.jungle]: [11, 15], [PLANTS.banana]: [4.4, 4.6], [PLANTS.shrub]: [4.6, 2.6], [PLANTS.rubber]: [7, 12] };
type Plant = { kind: number; x: number; y: number; z: number; size: number; turn: number; shade: number };

/** Three crossed cards for each plant, all in one mesh. */
function plantMesh(list: Plant[], kit: Kit, cards: number): THREE.Mesh {
  const n = list.length * cards, p = new Float32Array(n * 12), uv = new Float32Array(n * 8), c = new Float32Array(n * 12), ix = new Uint32Array(n * 6), nor = new Float32Array(n * 12);
  let q = 0;
  for (const t of list) {
    const [w, h] = PLANT_SIZE[t.kind]!, u = (t.kind % 4) / 4, v = 1 - (Math.floor(t.kind / 4) + 1) / 2;
    for (let k = 0; k < cards; k++, q++) {
      const a = t.turn + (k * Math.PI) / cards, dx = (Math.cos(a) * w * t.size) / 2, dz = (Math.sin(a) * w * t.size) / 2, y0 = t.y - 0.3, y1 = t.y + h * t.size;
      p.set([t.x - dx, y0, t.z - dz, t.x + dx, y0, t.z + dz, t.x + dx, y1, t.z + dz, t.x - dx, y1, t.z - dz], q * 12);
      uv.set([u + 0.002, v + 0.002, u + 0.248, v + 0.002, u + 0.248, v + 0.498, u + 0.002, v + 0.498], q * 8);
      const low = t.shade * 0.62, m = t.shade;
      c.set([low, low, low, low, low, low, m, m, m, m, m, m], q * 12);
      for (let i = 0; i < 4; i++) nor.set([Math.sin(t.turn) * 0.3, 0.95, Math.cos(t.turn) * 0.3], q * 12 + i * 3);
      const o = q * 4; ix.set([o, o + 1, o + 2, o, o + 2, o + 3], q * 6);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.setIndex(new THREE.BufferAttribute(ix, 1));
  return new THREE.Mesh(g, kit.plant);
}

function house(m: Mesher, sg: Mesher, b: Building, w: World, r: Rand) {
  const near = w.nearRoad(b.x, b.z), high = 3.2, floors = Math.max(1, b.floors);
  const c = Math.cos(b.turn), s = Math.sin(b.turn), at = (u: number, v: number, y: number) => [b.x + u * c - v * s, y, b.z + u * s + v * c];
  const corners = [[-b.w / 2, b.d / 2], [b.w / 2, b.d / 2], [b.w / 2, -b.d / 2], [-b.w / 2, -b.d / 2]] as const;
  const feet = corners.map(([u, v]) => { const q = at(u, v, 0); return w.groundY(q[0]!, q[2]!); }), y0 = Math.max(w.groundY(b.x, b.z), (Math.min(...feet) + Math.max(...feet)) / 2), under = Math.min(...feet, y0) - 0.6;
  const tint = WALLS[Math.floor(r() * WALLS.length)]!.clone().multiplyScalar(0.86 + r() * 0.14), hotel = floors > 4 || b.w * b.d > 700, top = y0 + floors * high;
  const pick = (set: readonly number[]) => set[Math.floor(r() * set.length)]!;
  const up = pick(hotel ? BAY.hotel : BAY.home), up2 = pick(hotel ? BAY.hotel : BAY.home), shop = near !== null && near.off < 34 && w.coverAt(b.x, b.z) === COVER.town;
  corners.forEach(([u0, v0], k) => {
    const [u1, v1] = corners[(k + 1) % 4]!, len = Math.hypot(u1 - u0, v1 - v0), a = at(u0, v0, 0), e = at(u1, v1, 0);
    // The wall that looks at the road carries the shopfronts.
    const nx = (e[2]! - a[2]!) / len, nz = -(e[0]! - a[0]!) / len, mx = (a[0]! + e[0]!) / 2, mz = (a[2]! + e[2]!) / 2;
    const faces = near ? (w.rx[near.i]! - mx) * -nx + (w.rz[near.i]! - mz) * -nz > 0 : k % 2 === 0;
    const bays = Math.max(1, Math.min(14, Math.round(len / (hotel ? 5 : 4)))), walk = (t: number) => [a[0]! + (e[0]! - a[0]!) * t, a[2]! + (e[2]! - a[2]!) * t];
    if (y0 - under > 0.1) m.quad([a[0]!, under, a[2]!], [e[0]!, under, e[2]!], [e[0]!, y0, e[2]!], [a[0]!, y0, a[2]!], cellUv(BAY.slab), WHITE);
    for (let f = 0; f < floors; f++) for (let i = 0; i < bays; i++) {
      const [xa, za] = walk(i / bays) as [number, number], [xb, zb] = walk((i + 1) / bays) as [number, number], y = y0 + f * high;
      const bay = !faces && (r() < 0.45 || len < 6) ? BAY.blank : f === 0 ? (shop && faces ? pick(BAY.street) : r() < 0.4 ? 3 : up) : i % 3 === 1 ? up2 : up;
      const lit = r() < (shop && f === 0 && faces ? 0.75 : hotel ? 0.42 : 0.36) ? 0.5 + r() * 0.8 : 0.015;
      m.quad([xa, y, za], [xb, y, zb], [xb, y + high, zb], [xa, y + high, za], cellUv(bay, len < 3 ? 0.6 : 1), tint, lit);
    }
    if (shop && faces && near!.off - Math.min(b.w, b.d) / 2 < 17) {
      const y = y0 + 2.75, o = 1.7, gay = new THREE.Color().setHSL(r(), 0.5, 0.45);
      if (r() < 0.65) { m.quad([a[0]! - nx * o, y - 0.45, a[2]! - nz * o], [e[0]! - nx * o, y - 0.45, e[2]! - nz * o], [e[0]!, y + 0.2, e[2]!], [a[0]!, y + 0.2, a[2]!], cellUv(BAY.tin), gay, 0, [0, 1, 0]); m.quad([e[0]! - nx * o, y - 0.47, e[2]! - nz * o], [a[0]! - nx * o, y - 0.47, a[2]! - nz * o], [a[0]!, y + 0.18, a[2]!], [e[0]!, y + 0.18, e[2]!], cellUv(BAY.tin), gay, 0, [0, -1, 0]); }
      if (r() < 0.6) {
        const g = Math.floor(r() * SIGNS.length), sx = (g % 2) / 2, sy = 1 - (Math.floor(g / 2) + 1) / 4, wide = Math.min(4.4, len * 0.7) / 2, hgt = wide, mid = walk(0.5) as [number, number], tx = (e[0]! - a[0]!) / len, tz = (e[2]! - a[2]!) / len;
        const from = (t: number, yy: number) => [mid[0] + tx * t - nx * 0.25, yy, mid[1] + tz * t - nz * 0.25];
        sg.quad(from(-wide, y + 0.4), from(wide, y + 0.4), from(wide, y + 0.4 + hgt), from(-wide, y + 0.4 + hgt), [sx, sy, sx + 0.5, sy + 0.25], WHITE, 0.7);
      }
    }
  });
  const colour = ROOFS[Math.floor(r() * ROOFS.length)]!;
  if (floors <= 2 && b.w * b.d < 420 && r() < 0.85) {
    const eave = 0.7, W = b.w / 2 + eave, D = b.d / 2 + eave, rise = Math.min(3.2, Math.min(W, D) * 0.52), long = W >= D, ridge = Math.abs(W - D), kind = cellUv(r() < 0.45 ? BAY.tin : BAY.tiles);
    const A = at(-W, D, top - 0.1), B = at(W, D, top - 0.1), C = at(W, -D, top - 0.1), E = at(-W, -D, top - 0.1);
    const R = long ? at(ridge, 0, top + rise) : at(0, ridge, top + rise), L = long ? at(-ridge, 0, top + rise) : at(0, -ridge, top + rise);
    if (long) { m.quad(A, B, R, L, kind, colour); m.quad(B, C, R, R, kind, colour); m.quad(C, E, L, R, kind, colour); m.quad(E, A, L, L, kind, colour); }
    else { m.quad(A, B, R, R, kind, colour); m.quad(B, C, L, R, kind, colour); m.quad(C, E, L, L, kind, colour); m.quad(E, A, R, L, kind, colour); }
  } else {
    m.box(b.x, top, b.z, b.w + 0.3, 0.8, b.d + 0.3, b.turn, tint, cellUv(BAY.slab));
    if (b.w * b.d > 60) m.box(b.x + (r() - 0.5) * b.w * 0.4, top + 0.8, b.z + (r() - 0.5) * b.d * 0.4, 2, 1.8, 2, b.turn, new THREE.Color(r() < 0.5 ? "#c9ced0" : "#4d6fa5"), cellUv(BAY.tin));
  }
}

export type Built = { group: THREE.Group; dispose: () => void };

export function buildSquare(w: World, squares: Squares, kit: Kit, a: number, b: number): Built {
  const key = `${a},${b}`, x0 = a * SQUARE, z0 = b * SQUARE, group = new THREE.Group(), r = seeded(a * 7919 + b * 104729 + 5), taken = new Taken(x0, z0);
  const trash: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(t: T) => { trash.push(t); return t; };
  const streets = squares.streetsIn(key), houses = squares.buildings(key);

  // The picture painted on the ground: cover, then streets, then a bare apron round each house.
  const px = kit.phone ? 384 : 640, k = px / SQUARE;
  const picture = canvas(px, px, (g) => {
    const small = canvas(18, 18, (s) => { for (let j = 0; j < 18; j++) for (let i = 0; i < 18; i++) { s.fillStyle = GROUND[w.coverAt(x0 + (i - 0.5) * 20, z0 + (j - 0.5) * 20)]!; s.fillRect(i, j, 1, 1); } });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(small, 0.5, 0.5, 17, 17, 0, 0, px, px);
    g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k); g.lineJoin = g.lineCap = "round";
    const run = (extra: number, colour: (s: (typeof streets)[number]) => string) => { for (const s of streets) { g.strokeStyle = colour(s); g.lineWidth = s.width + extra; g.beginPath(); for (let i = 0; i < s.x.length; i++) g.lineTo(s.x[i]!, s.z[i]!); g.stroke(); } };
    for (const h of houses) { g.save(); g.translate(h.x, h.z); g.rotate(h.turn); g.fillStyle = "rgba(168,160,143,.75)"; g.fillRect(-h.w / 2 - 2.5, -h.d / 2 - 2.5, h.w + 5, h.d + 5); g.restore(); }
    run(2.4, () => "#a0957d"); run(0, (s) => (s.width < 4 ? "#8d877c" : "#67666a"));
    g.strokeStyle = "rgba(233,231,223,.8)"; for (const s of streets) if (s.width >= 6) { g.lineWidth = 0.3; g.setLineDash([3, 6]); g.beginPath(); for (let i = 0; i < s.x.length; i++) g.lineTo(s.x[i]!, s.z[i]!); g.stroke(); }
    g.setLineDash([]); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 0.9; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) g.drawImage(kit.grain, (i * px) / 2, (j * px) / 2, px / 2, px / 2);
  });
  for (const s of streets) for (let i = 1; i < s.x.length; i++) { const n = Math.ceil(Math.hypot(s.x[i]! - s.x[i - 1]!, s.z[i]! - s.z[i - 1]!) / 3); for (let t = 0; t <= n; t++) taken.disc(s.x[i - 1]! + ((s.x[i]! - s.x[i - 1]!) * t) / n, s.z[i - 1]! + ((s.z[i]! - s.z[i - 1]!) * t) / n, s.width / 2 + 1.4); }

  // The ground itself, cut and filled to meet the road.
  const N = SQUARE / FINE, pos: number[] = [], uv: number[] = [], ix: number[] = [], ys = new Float32Array((N + 3) * (N + 3));
  for (let j = -1; j <= N + 1; j++) for (let i = -1; i <= N + 1; i++) ys[(j + 1) * (N + 3) + i + 1] = w.groundY(x0 + i * FINE, z0 + j * FINE);
  const nor: number[] = [], up = new THREE.Vector3(), Y = (i: number, j: number) => ys[(j + 1) * (N + 3) + i + 1]!;
  for (let j = -1; j <= N + 1; j++) for (let i = -1; i <= N + 1; i++) {
    const ci = Math.min(N, Math.max(0, i)), cj = Math.min(N, Math.max(0, j)), skirt = ci !== i || cj !== j;
    pos.push(x0 + ci * FINE, Y(ci, cj) - (skirt ? 7 : 0), z0 + cj * FINE); uv.push(ci / N, 1 - cj / N);
    up.set(Y(Math.max(-1, ci - 1), cj) - Y(Math.min(N + 1, ci + 1), cj), 2 * FINE, Y(ci, Math.max(-1, cj - 1)) - Y(ci, Math.min(N + 1, cj + 1))).normalize(); nor.push(up.x, up.y, up.z);
  }
  for (let j = 0; j < N + 2; j++) for (let i = 0; i < N + 2; i++) { const o = j * (N + 3) + i, q = N + 3; ix.push(o, o + q, o + 1, o + 1, o + q, o + q + 1); }
  const land = keep(new THREE.BufferGeometry());
  land.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); land.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); land.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); land.setIndex(ix);
  const floor = new THREE.Mesh(land, keep(kit.painted(keep(texture(picture, false, kit.phone ? 2 : 8))))); floor.receiveShadow = true; group.add(floor);

  // Houses
  if (houses.length) {
    const m = new Mesher(), sg = new Mesher();
    for (const h of houses) {
      house(m, sg, h, w, r);
      const c = Math.cos(h.turn), s = Math.sin(h.turn);
      for (let u = -h.w / 2; u <= h.w / 2 + 0.1; u += Math.max(1.5, Math.min(3, h.w / 2))) for (let v = -h.d / 2; v <= h.d / 2 + 0.1; v += Math.max(1.5, Math.min(3, h.d / 2))) taken.disc(h.x + u * c - v * s, h.z + u * s + v * c, 2);
    }
    const mesh = new THREE.Mesh(keep(m.geometry()), kit.wall); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
    if (sg.p.length) group.add(new THREE.Mesh(keep(sg.geometry()), kit.sign));
  }

  // Plants
  const list: Plant[] = [], gap = kit.phone ? 10.5 : 7.8;
  for (let z = z0 + gap / 2; z < z0 + SQUARE; z += gap) for (let x = x0 + gap / 2; x < x0 + SQUARE; x += gap) {
    const cover = w.coverAt(x, z), rows = cover === COVER.orchard, px2 = x + (rows ? 0 : (r() - 0.5) * gap), pz2 = z + (rows ? 0 : (r() - 0.5) * gap), chance = r(), which = r();
    const want = cover === COVER.wood ? 0.97 : rows ? 0.8 : cover === COVER.mangrove ? 0.7 : cover === COVER.sand ? 0.1 : cover === COVER.town ? 0.26 : cover === COVER.water ? 0 : 0.2;
    if (chance > want || taken.has(px2, pz2)) continue;
    const near = w.nearRoad(px2, pz2);
    if (near && near.off < 9.5) continue;
    const y = w.groundY(px2, pz2);
    if (y < 0.7) continue;
    // Below the road on the sea side the growth is kept low: that is where the view opens.
    const open = near !== null && near.off < 40 && w.ry[near.i]! - w.gridY(px2 - 25, pz2) > 3 && [150, 300, 500].some((o) => w.gridY(px2 - o, pz2) < 0);
    if (open && which < 0.86) continue;
    const shore = y < 7 && w.gridY(px2 - 120, pz2) < 0;
    const kind = rows ? PLANTS.rubber : cover === COVER.wood ? (which < 0.55 ? PLANTS.jungle : which < 0.8 ? PLANTS.bush : which < 0.9 ? PLANTS.rain : PLANTS.palm) : shore || cover === COVER.sand ? (which < 0.5 ? PLANTS.palm : PLANTS.pine) : which < 0.3 ? PLANTS.palm : which < 0.5 ? PLANTS.rain : which < 0.72 ? PLANTS.bush : which < 0.86 ? PLANTS.banana : PLANTS.shrub;
    // Beside the road a wide crown would hang over the bus.
    const size = (0.72 + r() * 0.5) * (near && near.off < 15 ? 0.72 : 1);
    list.push({ kind, x: px2, y, z: pz2, size, turn: r() * 3.14, shade: 0.8 + r() * 0.35 });
  }
  if (list.length) { const t = plantMesh(list, kit, kit.phone ? 2 : 3); keep(t.geometry); t.castShadow = true; group.add(t); }
  return { group, dispose: () => { for (const t of trash) t.dispose(); } };
}

/* ---------------- The road itself, in lengths of 200 m, with everything planted along it. */
export const LENGTH = 200;
const LEFT = -1, RIGHT = 1;

export function buildLength(w: World, kit: Kit, index: number): Built {
  const from = index * LENGTH, to = Math.min(w.length, from + LENGTH), group = new THREE.Group(), r = seeded(index * 31 + 9), trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(t: T) => { trash.push(t); return t; };
  const P = (m: number, side: number, up = 0) => { const p = w.pose(m); return [p.x - p.dz * side, p.y + up, p.z + p.dx * side]; };
  const mid = (from + to) / 2, middle = w.pose(mid), town = [0.1, 0.3, 0.5, 0.7, 0.9].filter((t) => { const p = w.pose(from + t * LENGTH); return w.coverAt(p.x, p.z) === COVER.town; }).length >= 3;
  const style = w.oneWay(mid) ? "one-way" : Math.abs(middle.grade) > 0.045 || Math.abs(w.bend(mid)) > 0.006 ? "hill" : "two-way";
  const ribbon = (sideA: number, sideB: number, up: number, along: number, mat: THREE.Material, upA = up, flip = false) => {
    const p: number[] = [], uv: number[] = [], ix: number[] = [], nor: number[] = [];
    for (let i = 0, m = from; ; i++, m = Math.min(to, m + 4)) {
      p.push(...P(m, sideA, upA), ...P(m, sideB, up)); uv.push(flip ? 1 : 0, m / along, flip ? 0 : 1, m / along); nor.push(0, 1, 0, 0, 1, 0);
      if (i) { const o = i * 2; ix.push(o - 2, o - 1, o, o, o - 1, o + 1); }
      if (m >= to) break;
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.renderOrder = 1; group.add(mesh);
  };
  ribbon(-4.8, 4.8, 0, 12, kit.road[style]);
  const solid = new Mesher(), wires: number[] = [], lamps: number[] = [], pools = new Mesher(), greyish = new THREE.Color("#a7a49b"), slab = cellUv(BAY.slab);
  if (town) { // kerb and footpath, both sides. The kerb is the first sixth of the picture.
    ribbon(4.8, 7, 0.14, 4, kit.path, 0.02); ribbon(-7, -4.8, 0.02, 4, kit.path, 0.14, true);
  }
  // The road stands a hand above the land; gravel runs down from its edges.
  const gravel = new THREE.Color("#8f8570");
  for (const side of [LEFT, RIGHT]) for (let m = from; m < to; m += 5) {
    const e = town ? 7 : 4.78, h = town ? 0.14 : 0, n = Math.min(to, m + 5), a = P(m, side * e, h), b = P(n, side * e, h), c = P(n, side * (e + 1.5), -0.42), d = P(m, side * (e + 1.5), -0.42);
    if (side > 0) solid.quad(a, d, c, b, slab, gravel, 0, [0, 1, 0]); else solid.quad(d, a, b, c, slab, gravel, 0, [0, 1, 0]);
  }
  // Posts, wires and lamps on the left, as Phuket has them.
  const posts: number[][] = [], POST = 40;
  for (let m = Math.ceil(from / POST) * POST; m <= to + POST; m += POST) { const x = w.pose(Math.min(w.length, m)); posts.push([x.x + x.dz * 7.4, w.groundY(x.x + x.dz * 7.4, x.z - x.dx * 7.4), x.z - x.dx * 7.4, m]); }
  posts.forEach((q, i) => {
    const [x, y, z, m] = q as [number, number, number, number], pose = w.pose(m), turn = Math.atan2(pose.dz, pose.dx);
    if (m < to) {
      solid.box(x, y - 0.4, z, 0.26, 9.6, 0.26, turn, greyish, slab); solid.box(x, y + 8.7, z, 0.14, 0.14, 2.1, turn, greyish, slab); solid.box(x, y + 7.6, z, 0.12, 0.12, 1.3, turn, greyish, slab);
      if (r() < 0.12) solid.box(x, y + 5.9, z, 0.8, 1.2, 0.8, turn, new THREE.Color("#7f8a8c"), slab);
      const lamp = (town || Math.round(m / POST) % 2 === 0) && !(w.coverAt(pose.x, pose.z) === COVER.wood && !town);
      if (lamp) {
        const reach = 2.7, lx = x - pose.dz * reach, lz = z + pose.dx * reach, ly = y + 7.9;
        solid.box((x + lx) / 2, ly, (z + lz) / 2, 0.08, 0.08, reach, turn, greyish, slab); solid.box(lx, ly - 0.08, lz, 0.28, 0.1, 0.62, turn, new THREE.Color("#e9e7df"), slab);
        lamps.push(lx, ly - 0.14, lz);
        const c = P(m, -4.4, 0.04), R = 12; pools.quad([c[0]! - R, c[1]!, c[2]! + R], [c[0]! + R, c[1]!, c[2]! + R], [c[0]! + R, c[1]!, c[2]! - R], [c[0]! - R, c[1]!, c[2]! - R], [0, 0, 1, 1], WHITE);
      }
    }
    const next = posts[i + 1];
    if (next && m < to) for (const [h, o, sag] of [[8.84, -0.95, 0.7], [8.84, 0, 0.75], [8.84, 0.95, 0.7], [7.7, -0.5, 1.0], [7.7, 0.5, 1.0], [6.5, 0, 1.3], [6.3, 0.08, 1.7], [6.1, -0.06, 1.5]] as const) {
      const p2 = w.pose(next[3]!), A = [x - pose.dz * o, y + h, z + pose.dx * o], B = [next[0]! - p2.dz * o, next[1]! + h, next[2]! + p2.dx * o];
      let last = A;
      for (let t = 1; t <= 6; t++) { const f = t / 6, q2 = [A[0]! + (B[0]! - A[0]!) * f, A[1]! + (B[1]! - A[1]!) * f - sag * 4 * f * (1 - f), A[2]! + (B[2]! - A[2]!) * f]; wires.push(...last, ...q2); last = q2; }
    }
  });
  // A rail where the ground falls away, arrows where the road turns hard.
  const steel = new THREE.Color("#c6cbcd"), black = new THREE.Color("#1c1c1b"), yellow = new THREE.Color("#f0b91d");
  for (const side of [LEFT, RIGHT]) for (let m = from; m < to; m += 4) {
    const p = w.pose(m), gx = p.x - p.dz * side * 30, gz = p.z + p.dx * side * 30, drop = p.y - w.gridY(gx, gz);
    if (drop < 5 || town) continue;
    const A = P(m, side * 5.6), B = P(m + 4, side * 5.6), out = [side * p.dz, 0, -side * p.dx];
    const [s, e] = side < 0 ? [A, B] : [B, A];
    for (const [lo, hi] of [[0.42, 0.56], [0.6, 0.76]] as const) solid.quad([e[0]!, e[1]! + lo, e[2]!], [s[0]!, s[1]! + lo, s[2]!], [s[0]!, s[1]! + hi, s[2]!], [e[0]!, e[1]! + hi, e[2]!], slab, steel, 0, out);
    solid.box(A[0]!, A[1]! - 0.3, A[2]!, 0.12, 1.02, 0.12, Math.atan2(p.dz, p.dx), steel, slab);
  }
  for (let m = from; m < to; m += 14) {
    const bend = w.bend(m + 5);
    if (Math.abs(bend) < 0.013 || town) continue;
    const side = bend > 0 ? LEFT : RIGHT, p = w.pose(m), base = P(m, side * 6.4), ax = -p.dz, az = p.dx;
    solid.box(base[0]!, base[1]! - 0.4, base[2]!, 0.07, 1.9, 0.07, 0, steel, slab);
    const q = (u: number, h: number) => [base[0]! + ax * u - p.dx * 0.06, base[1]! + 1.05 + h, base[2]! + az * u - p.dz * 0.06], q2 = (u: number, h: number) => { const v = q(u, h); return [v[0]! - p.dx * 0.02, v[1]!, v[2]! - p.dz * 0.02]; };
    const face = [-p.dx, 0, -p.dz], d = Math.sign(bend);
    solid.quad(q(-0.36, 0), q(0.36, 0), q(0.36, 0.85), q(-0.36, 0.85), slab, yellow, 0, face);
    for (const [y0, y1, x0, x1] of [[0.08, 0.42, -0.16, 0.18], [0.42, 0.77, 0.18, -0.16]] as const) { const A = q2(d * x0 - 0.09, y0), B = q2(d * x0 + 0.13, y0), C = q2(d * x1 + 0.13, y1), D = q2(d * x1 - 0.09, y1); solid.quad(A, B, C, D, slab, black, 0, face); }
  }
  // Real crossings and real signals
  const chalk = new THREE.Color("#ecebe4");
  for (const c of w.head.crossings) if (c >= from && c < to) for (let k = -4; k <= 4; k++) solid.quad(P(c, k * 0.98 - 0.26, 0.02), P(c, k * 0.98 + 0.26, 0.02), P(c + 3.2, k * 0.98 + 0.26, 0.02), P(c + 3.2, k * 0.98 - 0.26, 0.02), slab, chalk, 0, [0, 1, 0]);
  const greens: number[] = [];
  w.head.lights.forEach((c, i) => {
    if (c < from || c >= to || c - (w.head.lights[i - 1] ?? -99) < 40) return;
    const p = w.pose(c), t = Math.atan2(p.dz, p.dx), q = P(c, -6);
    solid.box(q[0]!, q[1]!, q[2]!, 0.16, 5.9, 0.16, t, steel, slab); const arm = P(c, -4.2, 5.7); solid.box(arm[0]!, arm[1]!, arm[2]!, 0.1, 0.1, 3.8, t, steel, slab);
    const h = P(c, -2.4, 4.9); solid.box(h[0]!, h[1]!, h[2]!, 0.3, 1.15, 0.42, t, black, slab); greens.push(h[0]! - p.dx * 0.22, h[1]! + 0.24, h[2]! - p.dz * 0.22);
  });
  const mesh = new THREE.Mesh(keep(solid.geometry()), kit.plain); mesh.castShadow = true; group.add(mesh);
  if (wires.length) { const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3)); group.add(new THREE.LineSegments(g, kit.wire)); }
  const dots = (list: number[], size: number, colour: string) => { if (!list.length) return; const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(list, 3)); const mat = keep((kit.glow as THREE.PointsMaterial).clone()); mat.size = size; mat.color.set(colour); mat.userData.night = colour !== "#45ffb0"; const pt = new THREE.Points(g, mat); pt.userData.lamp = mat.userData.night; group.add(pt); };
  dots(lamps, 2.6, "#ffd9a0"); dots(greens, 0.75, "#45ffb0");
  if (pools.p.length) { const q = new THREE.Mesh(keep(pools.geometry()), kit.pool); q.renderOrder = 2; q.userData.lamp = true; group.add(q); }

  // Low growth along the verge, close enough to feel the speed.
  const verge: Plant[] = [];
  if (!town) for (const side of [LEFT, RIGHT]) for (let m = from; m < to; m += kit.phone ? 3.4 : 2.2) {
    const o = 7.6 + r() * 4, p = w.pose(m), x = p.x - p.dz * side * o, z = p.z + p.dx * side * o;
    const again = w.nearRoad(x, z);
    if (w.coverAt(x, z) === COVER.sand || (again && again.off < 7.2) || r() < 0.18) continue;
    verge.push({ kind: r() < 0.9 ? PLANTS.shrub : PLANTS.banana, x, y: w.groundY(x, z) - 0.1, z, size: 0.3 + r() * 0.5, turn: r() * 3, shade: 0.8 + r() * 0.4 });
  }
  if (verge.length) { const v = plantMesh(verge, kit, 2); keep(v.geometry); group.add(v); }

  // The operator's stops, with somebody waiting, and the boards that name the next town.
  const flag = (m: number, art: HTMLCanvasElement, wide: number, side: number, up: number, post: number[]) => {
    const p = w.pose(m), h = (wide * art.height) / art.width, g = keep(new THREE.PlaneGeometry(wide, h)), at = P(m, side);
    const mat = keep(new THREE.MeshLambertMaterial({ map: keep(texture(art, false, 8)), emissive: "#ffffff", emissiveMap: null, emissiveIntensity: 0.06, side: THREE.DoubleSide }));
    const mesh2 = new THREE.Mesh(g, mat); mesh2.position.set(at[0]!, at[1]! + up + h / 2, at[2]!); mesh2.rotation.y = Math.atan2(-p.dx, -p.dz); group.add(mesh2);
    const legs = new Mesher(); for (const o of post) { const q = P(m + 0.08, side + o); legs.box(q[0]!, q[1]! - 0.4, q[2]!, 0.12, up + h + 0.4, 0.12, 0, steel, slab); }
    group.add(new THREE.Mesh(keep(legs.geometry()), kit.plain));
  };
  for (const s of w.head.stops) if (s.m >= from && s.m < to && s.m > 40) {
    flag(s.m, board([{ th: s.th, en: s.name.length > 26 ? `${s.name.slice(0, 25)}…` : s.name }], "#a23a26"), 1.9, -7.6, 2.1, [0]);
    const folk = new Mesher(), n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) person(folk, P(s.m - 2 - i * 1.1, -6.6 - r() * 0.9, town ? 0.14 : 0), r() * 6, r);
    group.add(new THREE.Mesh(keep(folk.geometry()), kit.plain));
  }
  for (const t of TOWNS) for (const [back, far] of [[2000, "2 km"], [120, ""]] as const) {
    const m = t.m - back;
    if (m >= from && m < to) flag(m, board([{ th: t.th, en: t.en, right: far || undefined }], far ? "#0c5f3f" : "#17479e"), far ? 3.6 : 3, -8.4, 2.4, far ? [-1.3, 1.3] : [-1, 1]);
  }
  return { group, dispose: () => { for (const t of trash) t.dispose(); } };
}

const SKIN = ["#8d5a3b", "#a87350", "#d9a883", "#c08a63"].map((c) => new THREE.Color(c));
export function person(m: Mesher, at: number[], turn: number, r: Rand) {
  const skin = SKIN[Math.floor(r() * 4)]!, top = new THREE.Color().setHSL(r(), 0.45, 0.5), leg = new THREE.Color().setHSL(r(), 0.2, 0.25), uv = cellUv(BAY.blank), [x, y, z] = at as [number, number, number], h = 0.92 + r() * 0.14;
  m.box(x, y, z, 0.3 * h, 0.8 * h, 0.22 * h, turn, leg, uv); m.box(x, y + 0.8 * h, z, 0.42 * h, 0.58 * h, 0.25 * h, turn, top, uv); m.box(x, y + 1.42 * h, z, 0.2 * h, 0.25 * h, 0.21 * h, turn, skin, uv); m.box(x, y + 1.6 * h, z, 0.22 * h, 0.1 * h, 0.23 * h, turn, new THREE.Color("#201a17"), uv);
}

/** Where each town begins along this road, for the boards and the page's place buttons. */
export const TOWNS = [
  { id: "thalang", en: "Thalang", th: "ถลาง", m: 11200 }, { id: "cherngtalay", en: "Cherngtalay", th: "เชิงทะเล", m: 17300 }, { id: "surin", en: "Surin Beach", th: "หาดสุรินทร์", m: 21900 },
  { id: "kamala", en: "Kamala", th: "กมลา", m: 25300 }, { id: "patong", en: "Patong", th: "ป่าตอง", m: 32900 }, { id: "karon", en: "Karon", th: "กะรน", m: 41200 }, { id: "kata", en: "Kata", th: "กะตะ", m: 44600 }, { id: "rawai", en: "Rawai", th: "ราไวย์", m: 53000 },
];
