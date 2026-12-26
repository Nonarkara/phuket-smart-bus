/**
 * Other people on the road. All of it is invented: nobody records the traffic
 * the bus met. It keeps left, holds its lane and never touches the bus.
 */
import * as THREE from "three";
import { Mesher } from "./ground";
import { seeded } from "./paint";
import type { World } from "./world";

const C = (c: string) => new THREE.Color(c);
const GLASS = C("#1d2930"), TYRE = C("#171717"), PALE = C("#ffffff"), LAMP = C("#fff6dd"), RED = C("#a51c17"), CHROME = C("#b9bdbd");

/** Built facing +x, standing on y = 0. `body` parts are white and take the vehicle's own colour. */
function model(kind: "car" | "pickup" | "van" | "songthaew" | "scooter"): THREE.BufferGeometry {
  const m = new Mesher(), b = (x: number, y: number, z: number, w: number, h: number, d: number, c: THREE.Color) => m.box(x, y, z, w, h, d, 0, c);
  /** A cabin that narrows towards its roof. */
  const cabin = (x0: number, x1: number, y0: number, y1: number, d: number, lean0: number, lean1: number, c: THREE.Color) => {
    const D = d / 2, T = D - 0.14, A = [x0, y0, D], B = [x1, y0, D], E = [x1 - lean1, y1, T], F = [x0 + lean0, y1, T], a = [x0, y0, -D], bb = [x1, y0, -D], e = [x1 - lean1, y1, -T], f = [x0 + lean0, y1, -T], uv: [number, number, number, number] = [0, 0, 1, 1];
    m.quad(A, B, E, F, uv, c); m.quad(bb, a, f, e, uv, c); m.quad(B, bb, e, E, uv, c); m.quad(a, A, F, f, uv, c); m.quad(F, E, e, f, uv, PALE);
  };
  const wheels = (a: number, c: number, d: number, r = 0.33) => { for (const x of [a, c]) for (const z of [-d, d]) { b(x, 0, z, r * 2, r * 2, 0.22, TYRE); b(x, r * 0.6, z + Math.sign(z) * 0.08, r * 0.8, r * 0.8, 0.12, CHROME); } };
  const lights = (front: number, back: number, y: number, d: number) => { for (const z of [-d, d]) { b(front, y, z, 0.06, 0.16, 0.36, LAMP); b(back, y, z, 0.06, 0.18, 0.3, RED); } };
  if (kind === "car") { b(0, 0.3, 0, 4.3, 0.56, 1.72, PALE); cabin(-1.75, 1.05, 0.86, 1.46, 1.6, 0.55, 0.75, GLASS); wheels(-1.35, 1.35, 0.78); lights(2.14, -2.14, 0.6, 0.62); b(2.13, 0.34, 0, 0.06, 0.18, 1.3, TYRE); }
  if (kind === "pickup") { b(0, 0.42, 0, 5.2, 0.56, 1.8, PALE); cabin(-0.75, 1.55, 0.98, 1.72, 1.66, 0.12, 0.7, GLASS); b(-1.72, 0.98, 0.84, 1.8, 0.34, 0.08, PALE); b(-1.72, 0.98, -0.84, 1.8, 0.34, 0.08, PALE); b(-2.58, 0.98, 0, 0.08, 0.34, 1.7, PALE); wheels(-1.6, 1.7, 0.8, 0.39); lights(2.6, -2.62, 0.74, 0.68); }
  if (kind === "van") { b(-0.1, 0.34, 0, 4.9, 0.78, 1.84, PALE); cabin(-2.5, 2.05, 1.12, 2.02, 1.8, 0.1, 0.95, GLASS); wheels(-1.55, 1.5, 0.82, 0.36); lights(2.36, -2.56, 0.76, 0.68); }
  if (kind === "songthaew") { // the island's blue pickup bus, two benches under a roof
    b(0, 0.42, 0, 5.4, 0.5, 1.8, PALE); cabin(0.4, 1.8, 0.92, 1.68, 1.66, 0.05, 0.6, GLASS); b(-1.2, 1.98, 0, 3.3, 0.14, 1.9, PALE);
    for (const x of [-2.75, -1.2, 0.35]) for (const z of [-0.86, 0.86]) b(x, 0.9, z, 0.07, 1.1, 0.07, CHROME);
    b(-1.2, 0.92, 0.66, 3, 0.4, 0.4, C("#5c4a3c")); b(-1.2, 0.92, -0.66, 3, 0.4, 0.4, C("#5c4a3c")); for (const [x, z] of [[-1.9, 0.6], [-0.9, -0.6], [-0.3, 0.6]] as const) { b(x, 1.3, z, 0.3, 0.5, 0.36, C("#c5553f")); b(x, 1.8, z, 0.2, 0.2, 0.2, C("#8d5a3b")); }
    wheels(-1.7, 1.8, 0.8, 0.38); lights(2.7, -2.72, 0.72, 0.68);
  }
  if (kind === "scooter") {
    b(-0.62, 0, 0, 0.52, 0.52, 0.1, TYRE); b(0.64, 0, 0, 0.52, 0.52, 0.1, TYRE); b(-0.25, 0.34, 0, 0.95, 0.34, 0.26, PALE); b(0.46, 0.34, 0, 0.12, 0.66, 0.34, PALE); b(0.54, 0.98, 0, 0.1, 0.08, 0.66, TYRE); b(-0.3, 0.68, 0, 0.7, 0.1, 0.28, TYRE);
    b(0.56, 0.78, 0, 0.06, 0.14, 0.16, LAMP); b(-0.78, 0.56, 0, 0.06, 0.1, 0.16, RED);
    const shirt = C("#d9d4c8"), jean = C("#2d3b52"); b(-0.2, 0.78, 0, 0.3, 0.6, 0.42, shirt); b(0.12, 0.62, 0.14, 0.5, 0.18, 0.15, jean); b(0.12, 0.62, -0.14, 0.5, 0.18, 0.15, jean); b(0.18, 1.08, 0.24, 0.5, 0.1, 0.1, shirt); b(0.18, 1.08, -0.24, 0.5, 0.1, 0.1, shirt); b(-0.17, 1.4, 0, 0.27, 0.28, 0.25, C("#c9302a"));
  }
  return m.geometry();
}

const KINDS = ["car", "pickup", "van", "songthaew", "scooter"] as const;
const PAINT = ["#f2f2ef", "#f2f2ef", "#c9ccce", "#33373a", "#8b1f1d", "#24476b", "#6f7a7c", "#ddd3bf"].map(C);
type Mover = { kind: number; toward: boolean; m: number; kph: number; side: number; slot: number; tint: THREE.Color; lag: number };

export class Traffic {
  readonly group = new THREE.Group();
  readonly lamps: THREE.Points;
  private meshes: THREE.InstancedMesh[];
  private movers: Mover[] = [];
  private spots = new Float32Array(96 * 3);
  private tints = new Float32Array(96 * 3);
  private r = seeded(77);
  private o = new THREE.Object3D();
  constructor(private w: World, body: THREE.Material, glow: THREE.PointsMaterial, many: number) {
    this.meshes = KINDS.map((k) => { const m = new THREE.InstancedMesh(model(k), body, many); m.frustumCulled = false; m.castShadow = true; m.count = 0; this.group.add(m); return m; });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.spots, 3)); g.setAttribute("color", new THREE.BufferAttribute(this.tints, 3));
    const mat = glow.clone(); mat.vertexColors = true; mat.size = 1.5;
    this.lamps = new THREE.Points(g, mat); this.lamps.frustumCulled = false; this.lamps.userData.lamp = true; this.group.add(this.lamps);
    for (let i = 0; i < many; i++) this.movers.push({ kind: 0, toward: i % 5 !== 0, m: NaN, kph: 0, side: 0, slot: i, tint: PAINT[0]!, lag: 0 });
  }
  private enter(v: Mover, bus: number, first: boolean) {
    const r = this.r, q = r();
    v.kind = v.toward ? (q < 0.32 ? 0 : q < 0.5 ? 1 : q < 0.6 ? 2 : q < 0.66 ? 3 : 4) : v.slot === 0 ? 1 : 4;
    v.kph = v.kind === 4 ? 38 + r() * 14 : 40 + r() * 16;
    v.side = v.toward ? (v.kind === 4 ? 2.9 + r() * 0.5 : 1.85) : v.slot === 0 ? -1.75 : -3.7;
    v.tint = v.kind === 3 ? C("#2a62a8") : PAINT[Math.floor(r() * PAINT.length)]!;
    v.m = bus + (first ? 40 + r() * 660 : v.toward ? 640 + r() * 220 : v.slot === 0 ? 55 : -18 - r() * 30);
    v.lag = 34 + r() * 26;
  }
  /** `bus` metres along the road, `kph` its speed. dt 0 places everybody without moving them. */
  update(bus: number, kph: number, dt: number, night: number) {
    const count = KINDS.map(() => 0);
    let spot = 0;
    const put = (x: number, y: number, z: number, c: [number, number, number]) => { if (spot < 96) { this.spots.set([x, y, z], spot * 3); this.tints.set(c, spot * 3); spot++; } };
    for (const v of this.movers) {
      if (!Number.isFinite(v.m) || Math.abs(v.m - bus) > 1500) this.enter(v, bus, true);
      if (v.toward) v.m -= (v.kph / 3.6) * dt;
      else if (v.slot === 0) v.m += (Math.max(0, kph + (bus + v.lag + kph * 0.5 - v.m) * 0.9) / 3.6) * dt; // one vehicle ahead, keeping its distance
      else v.m += ((Math.max(26, kph) + 9) / 3.6) * dt; // scooters slip past on the shoulder
      if (v.toward ? v.m < bus - 60 : v.slot !== 0 && v.m > bus + 420) this.enter(v, bus, false);
      if (v.m < 5 || v.m > this.w.length - 5 || (v.toward && this.w.oneWay(v.m))) continue;
      const p = this.w.pose(v.m), x = p.x - p.dz * v.side, z = p.z + p.dx * v.side, face = v.toward ? -1 : 1;
      const o = this.o; o.position.set(x, p.y, z); o.rotation.set(0, Math.atan2(-p.dz * face, p.dx * face), Math.atan(p.grade) * face, "YXZ"); o.updateMatrix();
      const mesh = this.meshes[v.kind]!, i = count[v.kind]!++;
      mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, v.tint);
      if (night > 0.15) {
        const wide = v.kind === 4 ? 0 : 0.62, long = v.kind === 4 ? 0.62 : 2.4, high = v.kind === 4 ? 0.86 : 0.72;
        for (const s of wide ? [-wide, wide] : [0]) { const c: [number, number, number] = v.toward ? [1, 0.93, 0.78] : [0.85, 0.06, 0.04], e = v.toward ? -long : -long; put(x + p.dx * e - p.dz * s, p.y + high, z + p.dz * e + p.dx * s, c); }
      }
    }
    this.meshes.forEach((m, i) => { m.count = count[i]!; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    this.lamps.geometry.setDrawRange(0, spot); this.lamps.geometry.attributes.position!.needsUpdate = true; this.lamps.geometry.attributes.color!.needsUpdate = true;
  }
}
