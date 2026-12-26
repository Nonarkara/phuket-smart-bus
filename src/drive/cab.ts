/**
 * The driver's place: right-hand drive, as every Thai bus. It is drawn in its own
 * small scene over the road, so a thing at arm's length and a hill 12 km off can
 * both be sharp. The eye is at 0,0,0 looking down -z; x is right; metres.
 */
import * as THREE from "three";
import { canvas, texture } from "./paint";

export type Cab = {
  scene: THREE.Scene;
  update(s: { kph: number; steer: number; lean: number; clock: string; rain: number; night: number; seconds: number; dt: number; light: THREE.Color; aspect: number }): void;
  dispose(): void;
};

export function makeCab(): Cab {
  const scene = new THREE.Scene(), trash: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(t: T) => { trash.push(t); return t; };
  const fill = new THREE.HemisphereLight("#ffffff", "#41352f", 1.6), key = new THREE.DirectionalLight("#ffffff", 1.4);
  key.position.set(0.5, 1.4, -1.2); scene.add(fill, key);
  const vinyl = keep(new THREE.MeshStandardMaterial({ color: "#2f3335", roughness: 0.78 })), trim = keep(new THREE.MeshStandardMaterial({ color: "#1d1f21", roughness: 0.6 })), metal = keep(new THREE.MeshStandardMaterial({ color: "#8d9496", roughness: 0.42, metalness: 0.5 })), red = keep(new THREE.MeshStandardMaterial({ color: "#a23a26", roughness: 0.55 }));
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => { const e = new THREE.Mesh(keep(g), m); e.position.set(x, y, z); parent.add(e); return e; };

  // Dashboard: one profile drawn across the bus. The driver sits right of the middle.
  const side = new THREE.Shape(); side.moveTo(0, 0); side.lineTo(0, 0.30); side.quadraticCurveTo(0.02, 0.37, 0.12, 0.385); side.lineTo(0.62, 0.40); side.lineTo(0.62, 0); side.closePath();
  const dash = add(new THREE.ExtrudeGeometry(side, { depth: 3.3, bevelEnabled: false, curveSegments: 10 }), vinyl, 0, 0, 0); dash.rotation.y = Math.PI / 2; dash.position.set(-2.2, -0.94, -0.95);
  add(new THREE.BoxGeometry(3.3, 0.012, 0.02), red, -0.55, -0.625, -0.962);
  // The hood over the instruments, and the instruments
  const cowl = new THREE.Shape(); cowl.moveTo(-0.33, 0); cowl.quadraticCurveTo(-0.31, 0.2, -0.2, 0.215); cowl.lineTo(0.2, 0.215); cowl.quadraticCurveTo(0.31, 0.2, 0.33, 0); cowl.closePath();
  const hood = add(new THREE.ExtrudeGeometry(cowl, { depth: 0.26, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, curveSegments: 14 }), trim, 0, -0.585, -1.33); hood.rotation.x = -0.1;
  const face = document.createElement("canvas"); face.width = 768; face.height = 300;
  const faceMap = keep(texture(face, false, 4)), glass = add(new THREE.PlaneGeometry(0.50, 0.195), keep(new THREE.MeshBasicMaterial({ map: faceMap })), 0, -0.462, -1.03); glass.rotation.x = -0.1;

  // Wheel
  const column = new THREE.Group(); column.position.set(0, -0.625, -0.83); column.rotation.x = -0.75; scene.add(column);
  const wheel = new THREE.Group(); column.add(wheel);
  add(new THREE.TorusGeometry(0.232, 0.0145, 12, 72), trim, 0, 0, 0, wheel);
  add(new THREE.CylinderGeometry(0.062, 0.07, 0.04, 28), trim, 0, 0, -0.03, wheel).rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.044, 24), red, 0, 0, -0.028, wheel).rotation.x = Math.PI / 2;
  for (const a of [Math.PI, 0, -Math.PI / 2]) { const s = add(new THREE.BoxGeometry(0.18, 0.026, 0.012), metal, Math.cos(a) * 0.14, Math.sin(a) * 0.14, -0.02, wheel); s.rotation.z = a; }

  // Pillars, header, side window rail
  const pillar = (x: number, lean: number, w: number) => { const p = add(new THREE.BoxGeometry(w, 2.6, 0.1), trim, x, 0.2, -0.98); p.rotation.z = lean; p.rotation.x = 0.06; return p; };
  pillar(0.9, 0.05, 0.05); pillar(-2.02, -0.05, 0.1);
  add(new THREE.BoxGeometry(4.4, 0.4, 0.3), trim, -0.5, 1.0, -1.35);
  add(new THREE.BoxGeometry(0.08, 0.42, 1.6), vinyl, 0.89, -0.72, -0.35);
  // Mirror on its arm, outside the right window
  const mirror = new THREE.Group(); mirror.position.set(1.13, 0.02, -1.06); mirror.rotation.y = -0.5; scene.add(mirror);
  add(new THREE.BoxGeometry(0.2, 0.36, 0.05), trim, 0, 0, 0, mirror);
  const back = keep(texture(canvas(128, 256, (g) => { const s = g.createLinearGradient(0, 0, 0, 256); s.addColorStop(0, "#b9d2df"); s.addColorStop(0.44, "#dfe7e4"); s.addColorStop(0.46, "#65784e"); s.addColorStop(0.56, "#59664a"); s.addColorStop(0.6, "#77777a"); s.addColorStop(1, "#59595b"); g.fillStyle = s; g.fillRect(0, 0, 128, 256); g.fillStyle = "#f0eee6"; g.fillRect(0, 0, 30, 256); g.fillStyle = "#a23a26"; g.fillRect(0, 150, 30, 60); g.strokeStyle = "#e6e4da"; g.lineWidth = 4; g.beginPath(); g.moveTo(74, 118); g.lineTo(122, 256); g.stroke(); })));
  const pane = keep(new THREE.MeshBasicMaterial({ map: back })); add(new THREE.PlaneGeometry(0.17, 0.33), pane, 0, 0, 0.027, mirror);
  add(new THREE.BoxGeometry(0.03, 0.03, 0.4), trim, 1.0, 0.24, -1.0);

  // A jasmine garland hangs from the header, as in most Thai cabs. It swings with the road.
  const garland = new THREE.Group(); garland.position.set(-0.62, 0.81, -1.32); scene.add(garland);
  const jasmine = keep(new THREE.MeshStandardMaterial({ color: "#f7f4e6", roughness: 0.9 })), rose = keep(new THREE.MeshStandardMaterial({ color: "#b3202c", roughness: 0.8 })), gold = keep(new THREE.MeshStandardMaterial({ color: "#e9a41c", roughness: 0.8 }));
  add(new THREE.CylinderGeometry(0.0022, 0.0022, 0.13, 5), gold, 0, -0.06, 0, garland);
  const bud = keep(new THREE.SphereGeometry(0.0125, 7, 6));
  const bloom = (x: number, y: number, z: number, m: THREE.Material, s = 1) => { const e = new THREE.Mesh(bud, m); e.position.set(x, y, z); e.scale.setScalar(s); garland.add(e); };
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; bloom(Math.sin(a) * 0.055, -0.19 + Math.cos(a) * 0.07, (i % 2) * 0.007, jasmine); }
  bloom(0, -0.268, 0, rose, 1.9); for (const x of [-0.02, 0, 0.02]) for (let k = 0; k < 4; k++) bloom(x * (1 + k * 0.12), -0.295 - k * 0.02, 0, k === 3 ? rose : k % 2 ? gold : jasmine, 0.8);

  // Wipers, and the rain they push aside
  const arms = [-1.5, 0.05].map((x) => { const g = new THREE.Group(); g.position.set(x, -0.72, -1.66); scene.add(g); const a = add(new THREE.BoxGeometry(0.018, 0.95, 0.012), trim, 0, 0.475, 0, g); a.castShadow = false; const blade = add(new THREE.BoxGeometry(0.022, 0.86, 0.016), trim, 0.035, 0.74, 0.004, g); blade.rotation.z = 0.05; return g; });
  const u = { seconds: { value: 0 }, rain: { value: 0 }, light: { value: new THREE.Color() }, wipe: { value: 0 } };
  const screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(6, 3)), keep(new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 q; void main(){ q = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 q; uniform float seconds, rain, wipe; uniform vec3 light;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      // Seconds since a blade last crossed this point: it swings out and back, one second each way.
      float since(vec2 p, vec2 pivot){ vec2 d = p - pivot; float r = length(d); if (r > 1.18 || r < .3) return 9.; float a = atan(d.x, d.y); float s = (a + 1.5) / 2.1; if (s < 0. || s > 1.) return 9.;
        s = acos(1. - 2. * s) / 3.14159; float t = mod(wipe, 2.); float o = t - s; if (o < 0.) o += 2.; float b = t - (2. - s); if (b < 0.) b += 2.; return min(o, b); }
      void main(){
        float dry = min(since(q, vec2(-1.5, -.72)), since(q, vec2(.05, -.72))); float a = 0., shine = 0.;
        for (int k = 0; k < 3; k++) {
          float size = k == 0 ? 17. : k == 1 ? 30. : 54.; vec2 g = q * size + float(k) * 7.3; vec2 id = floor(g); float n = h(id + float(k) * 31.);
          float life = 3. + n * 5., born = mod(seconds + n * 40., life); vec2 at = vec2(h(id + 3.1), h(id + 8.7)) * .5 + .25; at.y += born * .03;
          float rad = (.10 + .20 * h(id + 5.5)) * (k == 0 ? 1. : .85); float on = step(n, rain * .62) * step(born, dry) * smoothstep(0., .08, born);
          vec2 d = fract(g) - at; d.y *= .82; float drop = smoothstep(rad, rad * .72, length(d)) * on; a = max(a, drop * .42);
          shine = max(shine, drop * smoothstep(rad * .55, 0., length(d - vec2(-.3, .34) * rad))); a = max(a, drop * smoothstep(rad * .5, rad, length(d)) * .62);
        }
        float film = rain * .05 * smoothstep(0., 2., dry);
        gl_FragColor = vec4(mix(light * .55, light * 1.5 + .1, shine), clamp(a + shine * .7 + film, 0., .9));
        #include <colorspace_fragment>
      }`,
  }))); screen.position.set(0, 0, -1.7); scene.add(screen);

  let shown = "", swing = 0, pace = 0, turn = 0, wipe = 0;
  return {
    scene,
    update(s) {
      turn += (s.steer - turn) * Math.min(1, s.dt * 4); wheel.rotation.z = -turn;
      // The garland is a weight on a string: it lags the bus and settles.
      pace += (-swing * 34 - pace * 1.5 - s.lean * 5) * Math.min(0.04, s.dt); swing += pace * Math.min(0.04, s.dt); garland.rotation.z = Math.max(-0.5, Math.min(0.5, swing));
      const on = s.rain > 0.05;
      wipe = on || wipe > 0 ? wipe + s.dt : 0;
      if (wipe >= 2) wipe = on ? wipe - 2 : 0; // the blades finish their sweep before they rest
      const angle = -1.5 + (1 - Math.cos(wipe * Math.PI)) * 1.05; for (const a of arms) a.rotation.z = -angle;
      u.seconds.value = s.seconds; u.rain.value = s.rain; u.wipe.value = wipe; u.light.value.copy(s.light);
      screen.visible = on;
      fill.color.copy(s.light).lerp(new THREE.Color("#ffffff"), 0.35); fill.intensity = 1.9 * (1 - s.night * 0.62); key.intensity = 1.5 * (1 - s.night * 0.95) * (1 - s.rain * 0.6);
      pane.color.setScalar(1 - s.night * 0.93).multiplyScalar(1 - s.rain * 0.3);
      const text = `${Math.round(s.kph)}|${s.clock}|${s.night > 0.4}|${on}`;
      if (text === shown) return;
      shown = text;
      const g = face.getContext("2d")!, dark = s.night > 0.4;
      g.fillStyle = "#0b0d0e"; g.fillRect(0, 0, 768, 300);
      const dial = (cx: number, r: number, max: number, by: number, v: number, unit: string) => {
        const at = (n: number) => Math.PI * 0.78 + (n / max) * Math.PI * 1.44; g.strokeStyle = "#444b4e"; g.lineWidth = 5; g.beginPath(); g.arc(cx, 152, r, at(0), at(max)); g.stroke();
        g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = dark ? "#ffe3a6" : "#f1f3f0"; g.strokeStyle = g.fillStyle;
        for (let n = 0; n <= max; n += by / 2) { const big = n % by === 0, a = at(n); g.lineWidth = big ? 5 : 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * r, 152 + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r - (big ? 18 : 10)), 152 + Math.sin(a) * (r - (big ? 18 : 10))); g.stroke(); if (big && r > 100) { g.font = "500 24px Kanit, sans-serif"; g.fillText(String(n), cx + Math.cos(a) * (r - 38), 152 + Math.sin(a) * (r - 38)); } }
        const a = at(v); g.strokeStyle = "#ff6a3c"; g.lineWidth = 7; g.lineCap = "round"; g.beginPath(); g.moveTo(cx - Math.cos(a) * 16, 152 - Math.sin(a) * 16); g.lineTo(cx + Math.cos(a) * (r - 22), 152 + Math.sin(a) * (r - 22)); g.stroke(); g.fillStyle = "#2a2f31"; g.beginPath(); g.arc(cx, 152, 14, 0, 7); g.fill();
        g.fillStyle = "#b9c0c0"; g.font = "400 22px Kanit, sans-serif"; g.fillText(unit, cx, 152 + r * 0.62);
      };
      dial(384, 134, 120, 20, Math.min(120, s.kph), "km/h"); dial(118, 84, 100, 50, 68, "fuel"); // the fuel needle is scenery
      g.textAlign = "left"; g.fillStyle = "#ffdf2b"; g.font = "600 66px Kanit, sans-serif"; g.fillText(s.clock, 556, 74); g.font = "500 28px Kanit, sans-serif"; g.fillStyle = dark ? "#8fd0ff" : "#4b5457"; g.fillText("Lights", 560, 128); g.fillStyle = on ? "#8fe0c0" : "#4b5457"; g.fillText("Wipers", 560, 164);
      faceMap.needsUpdate = true;
    },
    dispose() { for (const t of trash) t.dispose(); },
  };
}
