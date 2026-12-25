/** The sun over Phuket, the sky, the sea and the rain. */
import * as THREE from "three";

const DEG = Math.PI / 180;
/** Where the sun stands over Phuket in late December, by clock hour. x east, y up, z south. */
export function sunAt(hour: number): THREE.Vector3 {
  const decl = -23.4 * DEG, lat = 7.95 * DEG;
  // Bangkok time runs on the 105th meridian; Phuket is 6.7 degrees west of it.
  const turn = (hour - 12 - 6.7 / 15) * 15 * DEG;
  return new THREE.Vector3(-Math.cos(decl) * Math.sin(turn), Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(turn), -(Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(turn)));
}

export type Light = { top: THREE.Color; edge: THREE.Color; sun: THREE.Color; sunPower: number; fill: THREE.Color; fillPower: number; ground: THREE.Color; night: number; /** metres seen through the haze */ view: number };
type Key = [height: number, top: string, edge: string, sun: string, sunPower: number, fill: string, fillPower: number];
const KEYS: Key[] = [
  [-12, "#060b18", "#17223a", "#8ea6d8", 0.5, "#5a72ab", 1.05],
  [-6, "#152145", "#59506f", "#8ea6d8", 0.4, "#6f80b4", 1.15],
  [-1.5, "#36508c", "#f0a074", "#ff9a5c", 0.5, "#a59dbd", 1.25],
  [4, "#4f7fb8", "#ffcf94", "#ffb36a", 2.5, "#b9bfd4", 1.35],
  [14, "#3f83c9", "#d8e6ea", "#ffe3b8", 3.3, "#c4d8ea", 1.5],
  [40, "#2f78c6", "#c3dcea", "#fff4e2", 3.7, "#cfe2f2", 1.6],
];
const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);

export function lightAt(sun: THREE.Vector3, rain: number): Light {
  const h = Math.asin(sun.y) / DEG;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]![0] < h) i++;
  const a = KEYS[i]!, b = KEYS[i + 1]!, t = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0])));
  const n = (k: 4 | 6) => a[k] + (b[k] - a[k]) * t;
  const day = Math.min(1, Math.max(0, (h + 7) / 14));
  const cloud = new THREE.Color("#10151d").lerp(new THREE.Color("#8d999f"), day);
  return {
    top: mix(a[1], b[1], t).lerp(cloud.clone().multiplyScalar(0.72), rain * 0.92), edge: mix(a[2], b[2], t).lerp(cloud, rain * 0.85),
    sun: mix(a[3], b[3], t).lerp(new THREE.Color("#cfd8dc"), rain * 0.7), sunPower: n(4) * (1 - rain * 0.86),
    fill: mix(a[5], b[5], t), fillPower: n(6) * (1 - rain * 0.12), ground: new THREE.Color("#6d6f4e").multiplyScalar(0.25 + 0.75 * day),
    night: 1 - Math.min(1, Math.max(0, (h + 5) / 8)), view: 1 / (1 / 15000 + rain / 1100),
  };
}

const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return v; }`;

export function makeSky() {
  const u = { sun: { value: new THREE.Vector3() }, top: { value: new THREE.Color() }, edge: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, night: { value: 0 }, rain: { value: 0 }, time: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: u,
    vertexShader: `varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); }`,
    fragmentShader: `varying vec3 d; uniform vec3 sun, top, edge, glow; uniform float night, rain, time; ${NOISE}
      void main(){
        vec3 v = normalize(d); float up = max(v.y, 0.);
        vec3 c = mix(edge, top, pow(min(1., up * 1.55), .58));
        float s = max(dot(v, sun), 0.), low = 1. - smoothstep(.05, .5, sun.y), dry = 1. - rain * .95;
        c += glow * (pow(s, 6.) * .20 * low + pow(s, 48.) * .35 + pow(s, 900.) * 3. * step(-.03, sun.y)) * dry;
        vec2 p = v.xz / (up + .13);
        float f = fbm(p * 1.05 + time * .004), g = fbm(p * 2.3 - time * .003 + 9.);
        float cloud = smoothstep(.50 - rain * .4, .80 - rain * .2, f * .74 + g * .3) * smoothstep(.0, .09, v.y);
        vec3 lit = mix(edge * 1.04, vec3(1.) * (dot(edge, vec3(.33)) + .16), .5) + glow * .20 * pow(s, 3.) * dry;
        c = mix(c, mix(lit, top * .55 + edge * .30, clamp(g * .9 - .1 + rain * .4, 0., 1.)), cloud * (.80 + rain * .15) * (1. - night * .55));
        vec2 q = v.xz / (1. + v.y) * 330.; float star = hash(floor(q));
        c += vec3(.85, .9, 1.) * smoothstep(.9955, 1., star) * smoothstep(.32, .05, length(fract(q) - .5)) * night * dry * (1. - cloud) * smoothstep(.02, .25, v.y);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, u };
}

/** The sea: one sheet that follows the bus. `depth` is the terrain grid, so shallows turn green and break white on the sand. */
export function makeSea(depth: THREE.Texture, box: THREE.Vector4) {
  const u = { sun: { value: new THREE.Vector3() }, top: { value: new THREE.Color() }, edge: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, night: { value: 0 }, rain: { value: 0 }, time: { value: 0 }, view: { value: 9000 }, depth: { value: depth }, box: { value: box }, eye: { value: new THREE.Vector3() } };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `varying vec3 w; uniform vec3 sun, top, edge, glow, eye; uniform float night, rain, time, view; uniform sampler2D depth; uniform vec4 box; ${NOISE}
      float swell(vec2 p){ return fbm(p * .07 + vec2(time * .10, time * .05)) + .5 * noise(p * .55 - time * .45); }
      void main(){
        vec3 v = eye - w; float far = length(v); v /= far;
        float e = 1.2, h = swell(w.xz), k = (.55 + rain * .4) / (1. + far * .0016);
        vec3 n = normalize(vec3((h - swell(w.xz + vec2(e, 0.))) * k, e, (h - swell(w.xz + vec2(0., e))) * k));
        float d = texture2D(depth, (w.xz - box.xy) / box.zw).r * 9.; // metres of water
        float day = 1. - night * .93;
        vec3 body = mix(vec3(.12, .46, .44), vec3(.012, .15, .25), smoothstep(.3, 6.5, d)) * day * (1. - rain * .5);
        body = mix(vec3(.52, .50, .38) * day, body, smoothstep(.0, 1.1, d));
        float fres = .03 + .97 * pow(1. - max(dot(n, v), 0.), 5.);
        vec3 r = reflect(-v, n); vec3 c = mix(body, mix(edge, top, clamp(r.y * 1.4, 0., 1.)), min(fres, .46));
        c += glow * pow(max(dot(r, sun), 0.), 240.) * 5. * (1. - rain) + glow * pow(max(dot(r, sun), 0.), 24.) * .16 * (1. - rain);
        float surf = smoothstep(.55, .0, abs(d - .55 - .35 * sin(time * .5 + noise(w.xz * .03) * 6.))) * smoothstep(.35, .75, noise(w.xz * .35 + time * .3));
        c = mix(c, vec3(.92) * (day * .9 + .06), surf * .8);
        c = mix(edge, c, exp(-far / view));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), mat);
  mesh.frustumCulled = false;
  return { mesh, u };
}

/** Falling drops in a box around the driver's eye, streaked by the bus's own speed. */
export function makeRain(count: number) {
  const pos = new Float32Array(count * 6), end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const p = [Math.random(), Math.random(), Math.random()];
    pos.set([...p, ...p], i * 6); end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("end", new THREE.BufferAttribute(end, 1));
  const u = { time: { value: 0 }, eye: { value: new THREE.Vector3() }, move: { value: new THREE.Vector3() }, tint: { value: new THREE.Color("#cfdbe2") }, amount: { value: 0 } };
  const mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `attribute float end; uniform float time; uniform vec3 eye, move; varying float a;
      void main(){ vec3 size = vec3(34., 16., 34.); vec3 fall = vec3(.6, -11., .3);
        vec3 p = position * size + fall * time; vec3 at = mod(p - eye, size) - size * .5 + eye;
        at += (fall - move) * .028 * end; a = 1. - end * .8; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.); }`,
    fragmentShader: `varying float a; uniform vec3 tint; uniform float amount; void main(){ gl_FragColor = vec4(tint, a * .34 * amount); }`,
  }));
  mesh.frustumCulled = false;
  return { mesh, u };
}
