/**
 * The driver's-seat view, with no page round it: give it an element and a world
 * and it draws the trip there. /opsim/drive wraps it; any other page can too.
 */
import * as THREE from "three";
import { makeCab } from "./cab";
import { buildLength, buildSquare, farLand, LENGTH, SQUARE, Squares, type Built, type Kit } from "./ground";
import { asphalt, canopy, footpath, groundGrain, plants, signs, spot, texture, walls } from "./paint";
import { lightAt, makeRain, makeSea, makeSky, sunAt } from "./sky";
import { Traffic } from "./traffic";
import { Trip } from "./trip";
import type { World } from "./world";

export type Moment = { m: number; kph: number; sec: number; playing: boolean; ended: boolean };
export type Drive = {
  /** Clock hour in Phuket, 0 to 24, and rain from 0 to 1. */
  weather(hour: number, rain: number): void;
  goTo(m: number): void;
  play(on: boolean): void;
  /** Draws one picture now. The page's tests and still pictures use it. */
  still(): void;
  readonly trip: Trip;
  dispose(): void;
};
const EYE = 2.42, SEAT = -1.75 + 0.55; // metres above the road, and right of its middle

export function createDrive(host: HTMLElement, world: World, on: { moment?: (m: Moment) => void; ready?: () => void; lost?: () => void } = {}): Drive {
  const phone = Math.min(window.screen.width, window.screen.height) < 700 || window.matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  // An enlarged page (the wall) needs more pixels than its layout says.
  const zoom = (host as { currentCSSZoom?: number }).currentCSSZoom ?? 1;
  let density = Math.min((window.devicePixelRatio || 1) * zoom, phone ? 1.6 : 1.75);
  renderer.setPixelRatio(density); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3; renderer.autoClear = false;
  renderer.shadowMap.enabled = !phone; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
  host.append(renderer.domElement);

  const scene = new THREE.Scene(), fog = new THREE.FogExp2("#ffffff", 0.0001), trash: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(t: T) => { trash.push(t); return t; };
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(58, 1, 0.6, 26000), inside = new THREE.PerspectiveCamera(58, 1, 0.05, 12);

  // ---- materials
  const shared = { night: { value: 0 }, wet: { value: 0 }, edge: { value: new THREE.Color() }, top: { value: new THREE.Color() } };
  const grain = groundGrain(), grainMap = keep(texture(grain, true, 8)), skin = walls();
  /** Close to the eye the painted ground is too coarse, so grit is laid over it by position. */
  const gritty = (m: THREE.MeshLambertMaterial) => {
    m.onBeforeCompile = (s) => {
      s.uniforms.grit = { value: grainMap }; s.uniforms.wet = shared.wet;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vGrit;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrit = position.xz;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vGrit; uniform sampler2D grit; uniform float wet;")
        .replace("#include <map_fragment>", "#include <map_fragment>\n{ vec3 a = texture2D(grit, vGrit / 5.3).rgb, b = texture2D(grit, vGrit / 1.7 + .37).rgb; float g = (a.g * .55 + b.g * .45) / .42; diffuseColor.rgb *= clamp(.35 + g * .65, .5, 1.5) * (1. - wet * .32); }");
    };
    m.customProgramCacheKey = () => "grit";
    return m;
  };
  const wetRoad = (m: THREE.MeshLambertMaterial) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { wet: shared.wet, edge: shared.edge, topc: shared.top });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vAt; uniform float wet; uniform vec3 edge, topc;
        float hh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float nn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }`)
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= (.86 + .28 * nn(vAt.xz * .23)) * (1. - wet * .42);")
        .replace("#include <opaque_fragment>", `{ vec3 eyeward = normalize(cameraPosition - vAt); float f = pow(1. - max(eyeward.y, 0.), 4.);
          float pool = smoothstep(.42, .72, nn(vAt.xz * .16) * .65 + nn(vAt.xz * .9) * .35); outgoingLight = mix(outgoingLight, mix(edge, topc, .35) * .92, wet * f * (.28 + .55 * pool)); }\n#include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => "wet";
    return m;
  };
  const wall = keep(new THREE.MeshLambertMaterial({ map: keep(texture(skin.day, false, 8)), vertexColors: true, emissive: "#ffffff", emissiveMap: keep(texture(skin.night, false, 4)) }));
  wall.onBeforeCompile = (s) => {
    s.uniforms.night = shared.night;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float lit; varying float vLit;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLit = lit;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLit; uniform float night;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLit * night * 1.15;");
  };
  const signMap = keep(texture(signs(), false, 8));
  const plant = keep(new THREE.MeshLambertMaterial({ map: keep(texture(plants(phone ? 256 : 384), false, 4)), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide }));
  // Leaves are lit by the sky whichever way the card faces.
  plant.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);"); };
  const roadMat = (style: Parameters<typeof asphalt>[0]) => wetRoad(keep(new THREE.MeshLambertMaterial({ map: keep(texture(asphalt(style), true, phone ? 6 : 16)), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  const spotMap = keep(texture(spot())), glow = keep(new THREE.PointsMaterial({ map: spotMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, size: 2, fog: true }));
  const kit: Kit = {
    painted: (map) => gritty(new THREE.MeshLambertMaterial({ map })), wall, plant, glow, grain, phone,
    far: keep(new THREE.MeshLambertMaterial({ map: keep(texture(canopy(), true, 8)), vertexColors: true })),
    sign: keep(new THREE.MeshLambertMaterial({ map: signMap, emissive: "#ffffff", emissiveMap: signMap, emissiveIntensity: 0 })),
    plain: keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })),
    road: { "two-way": roadMat("two-way"), hill: roadMat("hill"), "one-way": roadMat("one-way") },
    path: wetRoad(keep(new THREE.MeshLambertMaterial({ map: keep(texture(footpath(), true, 8)), side: THREE.DoubleSide }))),
    wire: keep(new THREE.LineBasicMaterial({ color: "#1b1c1d", transparent: true, opacity: 0.75 })),
    pool: keep(new THREE.MeshBasicMaterial({ map: spotMap, color: "#ffca82", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })),
  };

  // ---- light, sky, sea, rain
  const sun = new THREE.DirectionalLight("#fff", 3), fill = new THREE.HemisphereLight("#fff", "#775", 1), lamp = new THREE.SpotLight("#ffeccb", 0, 120, 0.52, 0.75, 1.15);
  sun.castShadow = !phone; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 420 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.25;
  scene.add(sun, sun.target, fill, lamp, lamp.target);
  const sky = makeSky(), { gx0, gz0, gw, gh, cell } = world.head, depth = new Uint8Array(gw * gh);
  for (let i = 0; i < depth.length; i++) depth[i] = Math.max(0, Math.min(255, (-world.ground[i]! / 9) * 255));
  const depthMap = keep(new THREE.DataTexture(depth, gw, gh, THREE.RedFormat)); depthMap.magFilter = depthMap.minFilter = THREE.LinearFilter; depthMap.unpackAlignment = 1; depthMap.needsUpdate = true;
  const sea = makeSea(depthMap, new THREE.Vector4(gx0 - cell / 2, gz0 - cell / 2, gw * cell, gh * cell)), drops = makeRain(phone ? 900 : 2200);
  scene.add(sky.mesh, sea.mesh, drops.mesh);
  const squares = new Squares(world), cab = makeCab(), traffic = new Traffic(world, keep(new THREE.MeshLambertMaterial({ vertexColors: true })), glow, phone ? 13 : 20);
  const hills = farLand(world, squares, kit);
  scene.add(hills, traffic.group);

  // ---- the country near the bus comes and goes
  const reach = phone ? 720 : 1150, near = new Map<string, Built>(), lengths = new Map<number, Built>();
  const lit = (b: Built) => b.group.traverse((o) => { if (o.userData.lamp) o.visible = shared.night.value > 0.12; });
  function furnish(m: number, all: boolean) {
    const p = world.pose(m), want: { d: number; make: () => void }[] = [];
    const here = Math.floor(m / LENGTH);
    for (let i = Math.max(0, here - 1); i <= Math.min(Math.floor((world.length - 1) / LENGTH), here + Math.ceil(reach / LENGTH)); i++) if (!lengths.has(i)) want.push({ d: Math.abs(i - here) * LENGTH * 0.6, make: () => { const b = buildLength(world, kit, i); lengths.set(i, b); lit(b); scene.add(b.group); } });
    for (const [i, b] of lengths) if (i < here - 2 || i > here + reach / LENGTH + 3) { scene.remove(b.group); b.dispose(); lengths.delete(i); }
    const a0 = Math.floor(p.x / SQUARE), b0 = Math.floor(p.z / SQUARE), k = Math.ceil(reach / SQUARE) + 1;
    /** Squares behind the bus count as further off. */
    const away = (a: number, b: number) => { const x = (a + 0.5) * SQUARE - p.x, z = (b + 0.5) * SQUARE - p.z, d = Math.hypot(x, z); return x * p.dx + z * p.dz < -SQUARE * 0.8 ? d * 2.6 : d; };
    for (let a = a0 - k; a <= a0 + k; a++) for (let b = b0 - k; b <= b0 + k; b++) { const key = `${a},${b}`, d = away(a, b); if (d < reach && squares.keys.has(key) && !near.has(key)) want.push({ d, make: () => { const s = buildSquare(world, squares, kit, a, b); near.set(key, s); scene.add(s.group); } }); }
    for (const [key, s] of near) { const [a, b] = key.split(",").map(Number) as [number, number]; if (away(a, b) > reach * 1.35) { scene.remove(s.group); s.dispose(); near.delete(key); } }
    want.sort((x, y) => x.d - y.d);
    // One piece a frame keeps the drive smooth. After a jump the nearest are made at once.
    for (const w of all ? want : want.slice(0, 1)) w.make();
  }

  // ---- state
  const trip = new Trip(world.head.trip);
  let sec = 0, playing = false, hour = 16.8, rain = 0, seconds = 0, last = 0, frame = 0, jumped = true, told = -1, gone = false, slow = 0, view = 9000, lean = 0, bump = 0;
  function relight() {
    const dir = sunAt(hour), l = lightAt(dir, rain);
    // After sunset a moon stands in the south-east so the hills keep an edge.
    const from = dir.y > -0.06 ? dir.clone().setY(Math.max(0.05, dir.y)).normalize() : new THREE.Vector3(-0.5, 0.62, 0.45).normalize();
    shared.night.value = l.night; shared.wet.value = rain; shared.edge.value.copy(l.edge); shared.top.value.copy(l.top);
    fog.color.copy(l.edge); view = l.view; fog.density = 1 / l.view; // the squared curve in FogExp2 leaves the near road clear
    sun.color.copy(l.sun); sun.intensity = l.sunPower; sun.userData.from = from; fill.color.copy(l.fill); fill.groundColor.copy(l.ground); fill.intensity = l.fillPower; lamp.intensity = l.night * 260 + rain * 30;
    for (const u of [sky.u, sea.u]) { u.sun.value.copy(dir); u.top.value.copy(l.top); u.edge.value.copy(l.edge); u.glow.value.copy(l.sun).multiplyScalar(dir.y > -0.08 ? Math.min(1, l.sunPower / 2.4) : 0); u.night.value = l.night; u.rain.value = rain; }
    sea.u.view.value = view; drops.u.amount.value = rain; drops.mesh.visible = rain > 0.02; drops.u.tint.value.copy(l.edge).lerp(new THREE.Color("#ffffff"), 0.35);
    (kit.sign as THREE.MeshLambertMaterial).emissiveIntensity = l.night * 0.75; (kit.pool as THREE.MeshBasicMaterial).opacity = l.night * 0.85;
    for (const b of lengths.values()) lit(b);
    traffic.lamps.visible = l.night > 0.12;
    kit.wire.visible = true;
  }

  function size() {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), aspect = w / h;
    renderer.setSize(w, h, false);
    // Keep the wheel and the road in sight on a tall phone and the windscreen wide on a wall.
    const fov = aspect < 1 ? 72 : 57 - Math.max(0, Math.min(14, (aspect - 1.9) * 13));
    for (const c of [camera, inside]) { c.aspect = aspect; c.fov = fov; c.updateProjectionMatrix(); }
    jumped = true;
  }

  const up = new THREE.Vector3(0, 1, 0), aim = new THREE.Vector3(), eye = new THREE.Vector3();
  function draw(dt: number) {
    const now = trip.at(sec), p = world.pose(now.m), ahead = world.pose(now.m + 9), bend = world.bend(now.m + 6), v = now.kph / 3.6;
    furnish(now.m, jumped); jumped = false;
    const side = bend * v * v; // sideways pull, m/s²
    lean += (Math.max(-3, Math.min(3, side)) - lean) * Math.min(1, dt * 2.5);
    bump = Math.sin(seconds * 9.1) * 0.006 * Math.min(1, v / 9) + Math.sin(seconds * 3.7) * 0.009 * Math.min(1, v / 9);
    eye.set(p.x - p.dz * SEAT, p.y + EYE + bump, p.z + p.dx * SEAT); camera.position.copy(eye);
    // The driver looks a little into the bend, and slightly down at the road.
    const look = world.pose(now.m + 26), ax = p.dx * 0.6 + ahead.dx * 0.25 + look.dx * 0.15, az = p.dz * 0.6 + ahead.dz * 0.25 + look.dz * 0.15;
    aim.set(eye.x + ax * 10, eye.y + p.grade * 10 - 0.62, eye.z + az * 10); camera.up.copy(up); camera.lookAt(aim); camera.rotateZ(-lean * 0.007);
    inside.rotation.set(-0.05, 0, 0);
    sky.mesh.position.copy(eye); sky.u.time.value = sea.u.time.value = seconds; sea.mesh.position.set(eye.x, 0, eye.z); sea.u.eye.value.copy(eye);
    const from = sun.userData.from as THREE.Vector3; sun.target.position.set(p.x + p.dx * 45, p.y, p.z + p.dz * 45); sun.position.copy(sun.target.position).addScaledVector(from, 200);
    for (const h of hills.children) (h.userData.prepare as (at: THREE.Vector3) => void)(eye);
    lamp.position.set(p.x + p.dx * 1.6, p.y + 1.1, p.z + p.dz * 1.6); lamp.target.position.set(p.x + ahead.dx * 34, p.y + p.grade * 34 - 0.4, p.z + ahead.dz * 34);
    drops.u.time.value = seconds; drops.u.eye.value.copy(eye); drops.u.move.value.set(p.dx * v, 0, p.dz * v);
    traffic.update(now.m, now.kph, dt, shared.night.value);
    cab.update({ kph: now.kph, steer: Math.max(-2.4, Math.min(2.4, bend * 62)), lean, clock: clock(hour), rain, night: shared.night.value, seconds, dt, light: shared.edge.value, aspect: camera.aspect });
    renderer.clear(); renderer.render(scene, camera); renderer.clearDepth(); renderer.render(cab.scene, inside);
    const mark = Math.floor(sec * 5);
    if (mark !== told) { told = mark; on.moment?.({ m: now.m, kph: now.kph, sec, playing, ended: sec >= trip.seconds }); }
  }
  function loop(t: number) {
    if (gone) return;
    frame = requestAnimationFrame(loop);
    const real = (t - last) / 1000, dt = Math.min(0.1, real); last = t;
    if (!playing && !jumped && rain < 0.02 && told >= 0) return; // a standing picture costs nothing
    seconds += dt;
    if (playing) { sec = Math.min(trip.seconds, sec + dt); if (sec >= trip.seconds) playing = false; }
    draw(dt);
    // A machine that cannot keep up gets fewer pixels rather than fewer pictures.
    if (real > 0.034 && real < 0.4) slow++; else slow = Math.max(0, slow - 0.5);
    if (slow > 45 && density > 0.8) { slow = 0; density = Math.max(0.75, density * 0.8); renderer.setPixelRatio(density); size(); jumped = false; }
  }

  const ro = new ResizeObserver(size);
  const lost = (e: Event) => { e.preventDefault(); playing = false; on.lost?.(); };
  renderer.domElement.addEventListener("webglcontextlost", lost);
  relight(); size(); ro.observe(host);
  frame = requestAnimationFrame((t) => { last = t; loop(t); on.ready?.(); });
  return {
    trip,
    weather(h, r) { hour = h; rain = r; relight(); told = -1; },
    goTo(m) { sec = trip.when(Math.max(trip.at(0).m, m)); jumped = true; told = -1; },
    play(go) { if (go && sec >= trip.seconds) { sec = 0; jumped = true; } playing = go; told = -1; },
    still() { seconds += 0.03; draw(0.03); },
    dispose() {
      gone = true; cancelAnimationFrame(frame); ro.disconnect(); renderer.domElement.removeEventListener("webglcontextlost", lost);
      for (const b of [...near.values(), ...lengths.values()]) b.dispose();
      scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      for (const t of trash) t.dispose(); cab.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}

export const clock = (hour: number) => { const m = Math.round(hour * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
