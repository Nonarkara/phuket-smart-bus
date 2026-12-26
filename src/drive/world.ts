/**
 * The airport road as numbers: the ground, the road and what stands beside it,
 * read from public/data/drive.bin (written by scripts/build-drive.py).
 * Metres: x east, z south, y above the sea. "Along" is metres from the airport.
 */
export type Stop = { name: string; th: string; m: number };
/** Seconds since the first position, metres along the road, km/h the tracker sent. */
export type TripFix = [sec: number, m: number, kph: number];

type Head = {
  cell: number; gx0: number; gz0: number; gw: number; gh: number; step: number;
  stops: Stop[]; lights: number[]; crossings: number[]; trip: TripFix[];
  arrays: Record<string, [kind: string, size: number]>;
};

export const COVER = { grass: 0, wood: 1, town: 2, sand: 3, water: 4, orchard: 5, mangrove: 6 } as const;
/** The road is level with its surroundings this far from its middle, then runs into the hill. */
const LEVEL = 15, BLEND = 40;
const HASH = 40;

export type Street = { x: Float32Array; z: Float32Array; width: number; major: boolean };
export type Building = { x: number; z: number; w: number; d: number; turn: number; floors: number };
export type Pose = { x: number; y: number; z: number; /** direction of travel, unit length */ dx: number; dz: number; /** rise per metre */ grade: number };

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class World {
  readonly n: number;
  readonly length: number;
  private cells = new Map<number, number[]>();
  constructor(
    readonly head: Head, readonly ground: Float32Array, readonly cover: Uint8Array,
    readonly rx: Float32Array, readonly ry: Float32Array, readonly rz: Float32Array, readonly kind: Uint8Array,
    readonly buildings: Building[], readonly streets: Street[]
  ) {
    this.n = rx.length;
    this.length = (this.n - 1) * head.step;
    for (let i = 0; i < this.n; i++) {
      const k = this.key(rx[i]!, rz[i]!);
      const list = this.cells.get(k);
      if (list) list.push(i); else this.cells.set(k, [i]);
    }
  }
  private key(x: number, z: number) { return Math.floor(x / HASH) * 100003 + Math.floor(z / HASH); }

  /** The nearest point of the road within 40 m, or null. */
  nearRoad(x: number, z: number): { i: number; off: number } | null {
    let best = BLEND * BLEND, at = -1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const i of this.cells.get(this.key(x + a * HASH, z + b * HASH)) ?? []) {
        const d = (this.rx[i]! - x) ** 2 + (this.rz[i]! - z) ** 2;
        if (d < best) { best = d; at = i; }
      }
    }
    return at < 0 ? null : { i: at, off: Math.sqrt(best) };
  }
  /** The terrain grid alone. */
  gridY(x: number, z: number): number {
    const { cell, gx0, gz0, gw, gh } = this.head;
    const u = Math.min(gw - 1.001, Math.max(0, (x - gx0) / cell)), v = Math.min(gh - 1.001, Math.max(0, (z - gz0) / cell));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * gw + i, g = this.ground;
    return (g[o]! * (1 - a) + g[o + 1]! * a) * (1 - b) + (g[o + gw]! * (1 - a) + g[o + gw + 1]! * a) * b;
  }
  /** The ground a wheel or a wall stands on: the terrain, cut or filled to meet the road. */
  groundY(x: number, z: number): number {
    const g = this.gridY(x, z), near = this.nearRoad(x, z);
    if (!near) return g;
    const w = smooth(LEVEL, BLEND, near.off);
    return (this.ry[near.i]! - 0.3) * (1 - w) + g * w;
  }
  coverAt(x: number, z: number): number {
    const { cell, gx0, gz0, gw, gh } = this.head;
    const i = Math.floor(((x - gx0) / cell) * 2), j = Math.floor(((z - gz0) / cell) * 2);
    return i < 0 || j < 0 || i >= gw * 2 || j >= gh * 2 ? COVER.water : this.cover[j * gw * 2 + i]!;
  }
  pose(m: number): Pose {
    const u = Math.min(this.n - 2.001, Math.max(1, m / this.head.step)), i = Math.floor(u), t = u - i;
    const mix = (a: Float32Array, k: number) => a[k]! * (1 - t) + a[k + 1]! * t;
    // The direction is itself a blend, so the bus turns smoothly from one station to the next.
    const dir = (a: Float32Array) => (a[i + 1]! - a[i - 1]!) * (1 - t) + (a[Math.min(this.n - 1, i + 2)]! - a[i]!) * t;
    const dx = dir(this.rx), dz = dir(this.rz), l = Math.hypot(dx, dz) || 1;
    return { x: mix(this.rx, i), y: mix(this.ry, i), z: mix(this.rz, i), dx: dx / l, dz: dz / l, grade: dir(this.ry) / l };
  }
  /** Radians turned to the right per metre. */
  bend(m: number): number {
    const a = this.pose(m - 8), b = this.pose(m + 8);
    return Math.asin(Math.max(-1, Math.min(1, a.dx * b.dz - a.dz * b.dx))) / 16;
  }
  oneWay(m: number): boolean { return (this.kind[Math.min(this.n - 1, Math.max(0, Math.round(m / this.head.step)))]! & 1) === 1; }
}

export function decodeWorld(buf: ArrayBuffer): World {
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))) as Head;
  let at = 4 + size;
  const raw: Record<string, ArrayLike<number>> = {};
  for (const [name, [kind, n]] of Object.entries(head.arrays)) {
    const wide = Number(kind.at(-1));
    raw[name] = kind === "<i2" ? new Int16Array(buf, at, n) : kind === "<u2" ? new Uint16Array(buf, at, n) : kind === "<i4" ? new Int32Array(buf, at, n) : new Uint8Array(buf, at, n);
    at += Math.ceil((n * wide) / 4) * 4;
  }
  const sum = (name: string, unit: number) => {
    const a = raw[name]!, out = new Float32Array(a.length);
    for (let i = 0, t = 0; i < a.length; i++) out[i] = (t += a[i]!) / unit;
    return out;
  };
  const bx = sum("bx", 10), bz = sum("bz", 10);
  const buildings = Array.from(bx, (x, i) => ({ x, z: bz[i]!, w: raw.bw![i]! / 5, d: raw.bd![i]! / 5, turn: (raw.bt![i]! / 255) * Math.PI, floors: raw.bf![i]! }));
  const sx = sum("sx", 5), sz = sum("sz", 5);
  let o = 0;
  const streets = Array.from(raw.sn!, (n, i) => {
    const s = { x: sx.subarray(o, o + n), z: sz.subarray(o, o + n), width: raw.sw![i]! / 10, major: raw.so![i] === 1 };
    o += n;
    return s;
  });
  return new World(head, sum("ground", 4), raw.cover as Uint8Array, sum("roadX", 10), sum("roadY", 100), sum("roadZ", 10), raw.roadKind as Uint8Array, buildings, streets);
}

export async function loadWorld(url: string): Promise<World> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`The road did not load (${res.status})`);
  const bytes = await res.arrayBuffer();
  // Some servers unpack gzip on the way. Its first two bytes say whether that happened.
  const first = new Uint8Array(bytes, 0, 2);
  if (first[0] !== 0x1f || first[1] !== 0x8b) return decodeWorld(bytes);
  return decodeWorld(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
