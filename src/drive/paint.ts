/** Every picture in the drive is drawn here, in code: no photographs, no downloads. */
import * as THREE from "three";

export type Rand = () => number;
export function seeded(seed: number): Rand {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Pen = CanvasRenderingContext2D;
export function canvas(w: number, h: number, draw: (g: Pen) => void): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  return c;
}
export function texture(c: HTMLCanvasElement, repeat = false, sharp = 4): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = sharp;
  return t;
}
const grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;
function speckle(g: Pen, w: number, h: number, n: number, r: Rand, dark: string, light: string, size = 2) {
  for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? dark : light; g.fillRect(r() * w, r() * h, 1 + r() * size, 1 + r() * size); }
}

/** Soft patches and grit, laid over the painted ground so no surface is flat. */
export const groundGrain = () => canvas(512, 512, (g) => {
  const r = seeded(7);
  for (let i = 0; i < 260; i++) {
    const x = r() * 512, y = r() * 512, s = 14 + r() * 60, c = r() < 0.55 ? "20,30,10" : "255,245,200";
    for (const [ox, oy] of [[0, 0], [-512, 0], [512, 0], [0, -512], [0, 512]] as const) {
      const f = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, s);
      f.addColorStop(0, `rgba(${c},.13)`); f.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = f; g.fillRect(x + ox - s, y + oy - s, s * 2, s * 2);
    }
  }
  speckle(g, 512, 512, 15000, r, "rgba(20,30,10,.16)", "rgba(255,250,215,.13)", 1.6);
});

/** The woods seen from far off: crowns lit from above. White to dark, tinted by the land under it. */
export const canopy = () => canvas(512, 512, (g) => {
  const r = seeded(21);
  g.fillStyle = grey(96); g.fillRect(0, 0, 512, 512);
  const crowns = Array.from({ length: 900 }, () => [r() * 512, r() * 512, 9 + r() * 15, 120 + r() * 100] as const);
  for (const [x, y, s, v] of crowns) for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
    if (x + ox < -30 || x + ox > 542 || y + oy < -30 || y + oy > 542) continue;
    const f = g.createRadialGradient(x + ox - s * 0.3, y + oy - s * 0.4, s * 0.1, x + ox, y + oy, s);
    f.addColorStop(0, grey(Math.min(255, v + 34))); f.addColorStop(0.65, grey(v - 24)); f.addColorStop(1, grey(60, 0));
    g.fillStyle = f; g.beginPath(); g.arc(x + ox, y + oy, s, 0, 7); g.fill();
  }
});

/** Asphalt: 1024 across the 9.6 m road by 12 m along it. */
export function asphalt(style: "two-way" | "hill" | "one-way"): HTMLCanvasElement {
  const W = 1024, H = 1024, px = W / 9.6;
  return canvas(W, H, (g) => {
    const r = seeded(style.length);
    g.fillStyle = "#59595a"; g.fillRect(0, 0, W, H);
    speckle(g, W, H, 26000, r, "rgba(18,18,20,.20)", "rgba(215,212,205,.16)", 2.6);
    // Tyres have worn two paler bands into each lane.
    for (const lane of [-1.75, 1.75]) for (const wheel of [-0.85, 0.85]) {
      const x = (4.8 + lane + wheel) * px, f = g.createLinearGradient(x - 46, 0, x + 46, 0);
      f.addColorStop(0, "rgba(150,148,142,0)"); f.addColorStop(0.5, "rgba(150,148,142,.17)"); f.addColorStop(1, "rgba(150,148,142,0)");
      g.fillStyle = f; g.fillRect(x - 46, 0, 92, H);
    }
    g.strokeStyle = "rgba(24,24,26,.34)"; g.lineWidth = 2.5; // tar along old cracks
    for (let i = 0; i < 2; i++) { let x = r() * W, y = 60 + r() * 400; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) g.lineTo(x += (r() - 0.5) * 60, y += r() * 60); g.stroke(); }
    const band = (m: number, w: number, c: string, from = 0, to = H) => { g.fillStyle = c; g.fillRect((4.8 + m - w / 2) * px, from, w * px, to - from); };
    const white = "#e9e7df", yellow = "#e8b62c";
    band(-3.55, 0.12, white); band(3.55, 0.12, white);
    if (style === "hill") { band(-0.13, 0.11, yellow); band(0.13, 0.11, yellow); }
    else band(0, 0.13, style === "one-way" ? white : yellow, H * 0.25, H * 0.58);
    speckle(g, W, H, 5000, r, "rgba(70,70,70,.30)", "rgba(90,90,90,.2)", 3); // worn paint
  });
}

/** 4 m of footpath: kerb painted red and white, then paving. u runs across, v along. */
export const footpath = () => canvas(256, 256, (g) => {
  g.fillStyle = "#a9a498"; g.fillRect(0, 0, 256, 256);
  speckle(g, 256, 256, 3000, seeded(5), "rgba(40,35,30,.16)", "rgba(255,255,245,.16)", 3);
  g.strokeStyle = "rgba(70,64,56,.5)"; g.lineWidth = 2;
  for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(40, k * 32); g.lineTo(256, k * 32); g.stroke(); }
  for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(40 + k * 36, 0); g.lineTo(40 + k * 36, 256); g.stroke(); }
  g.fillStyle = "#c23a2c"; g.fillRect(0, 0, 40, 128); g.fillStyle = "#e6e3d8"; g.fillRect(0, 128, 40, 128);
});

/* ---------------- Plants: four across, two down. Cut out, lit from above. */
export const PLANTS = { rain: 0, bush: 1, palm: 2, pine: 3, jungle: 4, banana: 5, shrub: 6, rubber: 7 } as const;
export function plants(size: number): HTMLCanvasElement {
  return canvas(size * 4, size * 2, (g) => {
    const cell = (i: number, draw: (r: Rand) => void) => {
      g.save(); g.translate((i % 4) * size, Math.floor(i / 4) * size); g.scale(size / 256, size / 256);
      g.beginPath(); g.rect(1, 1, 254, 254); g.clip(); draw(seeded(40 + i)); g.restore();
    };
    /** A crown is a few thousand leaves: dark ones first, then lighter ones nearer the top left. */
    const crown = (r: Rand, cx: number, cy: number, rx: number, ry: number, hue: number, n = 1500, leaf = 5) => {
      n = Math.round(n * 2.6); leaf *= 0.62;
      // Leaves gather in clumps on the branches, so the outline is ragged and light gets in between.
      const clumps = Array.from({ length: 15 }, () => { const a = r() * 6.283, q = 0.25 + 0.75 * Math.sqrt(r()); return [Math.cos(a) * q * 0.86, Math.sin(a) * q * 0.86, 0.2 + r() * 0.2, (r() - 0.5) * 9] as const; }).sort((p, q) => q[1] - p[1]);
      for (let k = 0; k < n; k++) {
        const late = k / n, [ox, oy, wide, tone] = clumps[Math.floor(late * 15)]!, a = r() * 6.283, q = Math.sqrt(r()) * wide * (0.8 + r() * 0.5), dx = Math.cos(a) * q, dy = Math.sin(a) * q, x = ox + dx, y = oy + dy;
        const light = 29 + tone * 1.1 + (-dy / wide) * 9 - (dx / wide) * 3 - y * 6 + (r() - 0.5) * 9;
        g.fillStyle = `hsl(${hue - 8 + (r() - 0.5) * 18 - tone} ${26 + r() * 14}% ${Math.max(7, light)}%)`;
        g.beginPath(); g.ellipse(cx + x * rx, cy + y * ry, leaf * (0.6 + r()), leaf * (0.3 + r() * 0.4), r() * 3.1, 0, 7); g.fill();
      }
    };
    const trunk = (x0: number, y0: number, x1: number, y1: number, w: number, c = "#5d564c") => {
      g.strokeStyle = c; g.lineWidth = w; g.lineCap = "round"; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0, (y0 + y1) / 2, x1, y1); g.stroke();
    };
    cell(PLANTS.rain, (r) => {
      trunk(128, 256, 128, 160, 13); trunk(128, 185, 70, 118, 8); trunk(128, 185, 190, 112, 8); trunk(128, 170, 130, 90, 8);
      for (const [x, y, a, b] of [[70, 108, 58, 34], [186, 102, 60, 36], [128, 74, 76, 44], [100, 92, 60, 36], [160, 88, 60, 38]] as const) crown(r, x, y, a, b, 88, 900);
    });
    cell(PLANTS.bush, (r) => { trunk(128, 256, 126, 150, 11); for (const [x, y, a, b] of [[92, 130, 62, 54], [166, 124, 62, 56], [128, 76, 66, 58]] as const) crown(r, x, y, a, b, 100, 1100); });
    cell(PLANTS.palm, (r) => {
      g.strokeStyle = "#7d6f5c"; g.lineWidth = 7; g.beginPath(); g.moveTo(122, 256); g.quadraticCurveTo(116, 150, 134, 74); g.stroke();
      g.strokeStyle = "rgba(50,42,34,.6)"; g.lineWidth = 1; for (let y = 90; y < 256; y += 6) { const x = 118 + (256 - y) * 0.06; g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 5, y + 1); g.stroke(); }
      for (let k = 0; k < 19; k++) {
        const a = -Math.PI * 0.5 + ((k - 9) / 9) * 2.5 + (r() - 0.5) * 0.2, l = 88 + r() * 26, droop = 34 + Math.abs(k - 9) * 5;
        const ex = 134 + Math.cos(a) * l, ey = 72 + Math.sin(a) * l * 0.72 + droop * 0.8, mx = 134 + Math.cos(a) * l * 0.55, my = 72 + Math.sin(a) * l * 0.75 - 8;
        for (let t = 0.08; t < 1; t += 0.022) {
          const x = (1 - t) ** 2 * 134 + 2 * t * (1 - t) * mx + t * t * ex, y = (1 - t) ** 2 * 72 + 2 * t * (1 - t) * my + t * t * ey;
          const len = 22 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)), lit = 20 + r() * 16 + (a < -0.4 && a > -2.7 ? 8 : 0);
          g.strokeStyle = `hsl(${82 + r() * 16} 42% ${lit}%)`; g.lineWidth = 2;
          for (const side of [-1, 1]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + side * len * 0.45, y + len * 0.85); g.stroke(); }
        }
      }
      g.fillStyle = "#8a7a35"; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(126 + r() * 18, 80 + r() * 9, 5, 0, 7); g.fill(); }
    });
    cell(PLANTS.pine, (r) => { // the casuarinas behind every west-coast beach
      trunk(128, 256, 130, 20, 8, "#5a4e42");
      for (let k = 0; k < 1500; k++) { const y = 14 + r() * 205, w = 12 + (y - 14) * 0.24 * (0.6 + 0.4 * Math.sin(y * 0.16)), x = 128 + (r() + r() - 1) * w * 1.5; g.strokeStyle = `hsl(${92 + r() * 22} 24% ${15 + r() * 20 + (128 - x) * 0.05}%)`; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (x - 128) * 0.18 + (r() - 0.5) * 5, y + 12 + r() * 10); g.stroke(); }
    });
    cell(PLANTS.jungle, (r) => { trunk(120, 256, 118, 90, 9, "#6b6154"); crown(r, 120, 200, 104, 60, 104, 1500, 7); crown(r, 80, 130, 52, 46, 96, 900); crown(r, 170, 140, 60, 50, 110, 1000); crown(r, 122, 62, 60, 46, 92, 1200); });
    cell(PLANTS.banana, (r) => {
      for (let k = 0; k < 13; k++) {
        const a = -Math.PI / 2 + (k - 6) * 0.25 + (r() - 0.5) * 0.12, l = 118 + r() * 56, x = 128 + Math.cos(a) * l * 0.9, y = 236 + Math.sin(a) * l + Math.abs(k - 6) * 9;
        g.fillStyle = `hsl(${84 + r() * 12} 48% ${22 + r() * 17}%)`; const nx = -Math.sin(a) * 15, ny = Math.cos(a) * 15;
        g.beginPath(); g.moveTo(128, 250); g.quadraticCurveTo((128 + x) / 2 + nx, (250 + y) / 2 + ny, x, y); g.quadraticCurveTo((128 + x) / 2 - nx, (250 + y) / 2 - ny, 128, 250); g.fill();
        g.strokeStyle = "rgba(205,215,130,.5)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(128, 250); g.lineTo(x, y); g.stroke();
      }
    });
    cell(PLANTS.shrub, (r) => {
      crown(r, 128, 190, 118, 58, 96, 1500, 7); crown(r, 70, 160, 48, 40, 88, 500, 6); crown(r, 184, 150, 50, 44, 104, 600, 6);
      for (let k = 0; k < 150; k++) { const x = 8 + r() * 240; g.strokeStyle = `hsl(${74 + r() * 18} 42% ${26 + r() * 20}%)`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, 256); g.quadraticCurveTo(x, 210, x + (r() - 0.5) * 46, 160 + r() * 60); g.stroke(); }
    });
    cell(PLANTS.rubber, (r) => { trunk(128, 256, 130, 90, 9, "#8d8578"); crown(r, 128, 70, 70, 58, 84, 1700, 5); });
  });
}

/* ---------------- Walls: bays 4 m wide and one floor high, four across and four down. */
export const BAY = { street: [0, 1, 2, 3], home: [4, 5, 6, 7], hotel: [8, 9, 10, 11], tiles: 12, tin: 13, slab: 14, blank: 15 } as const;
const S = 256;
export function walls(): { day: HTMLCanvasElement; night: HTMLCanvasElement } {
  const glow = canvas(S * 4, S * 4, (g) => { g.fillStyle = "#000"; g.fillRect(0, 0, S * 4, S * 4); }), n = glow.getContext("2d")!;
  const day = canvas(S * 4, S * 4, (g) => {
    const cell = (i: number, draw: (r: Rand) => void) => {
      for (const p of [g, n]) { p.save(); p.translate((i % 4) * S, Math.floor(i / 4) * S); p.beginPath(); p.rect(0, 0, S, S); p.clip(); }
      draw(seeded(90 + i)); g.restore(); n.restore();
    };
    const wall = (r: Rand, v = 228) => {
      g.fillStyle = grey(v); g.fillRect(0, 0, S, S);
      speckle(g, S, S, 900, r, "rgba(60,50,40,.07)", "rgba(255,255,255,.12)", 6);
      for (let k = 0; k < 9; k++) { const x = r() * S, f = g.createLinearGradient(0, 0, 0, 130 + r() * 110); f.addColorStop(0, "rgba(58,52,44,.22)"); f.addColorStop(1, "rgba(58,52,44,0)"); g.fillStyle = f; g.fillRect(x, 0, 4 + r() * 12, S); } // rain stains
      g.fillStyle = "rgba(40,36,30,.35)"; g.fillRect(0, 0, S, 7); g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(0, 7, S, 4);
    };
    const pane = (x: number, y: number, w: number, h: number, warm = "#ffd59a", power = 1) => {
      const f = g.createLinearGradient(x, y, x + w * 0.4, y + h); f.addColorStop(0, "#7d98a6"); f.addColorStop(0.5, "#33444f"); f.addColorStop(1, "#22303a");
      g.fillStyle = f; g.fillRect(x, y, w, h); n.globalAlpha = power; n.fillStyle = warm; n.fillRect(x, y, w, h); n.globalAlpha = 1;
      g.strokeStyle = "#e9e6de"; g.lineWidth = 6; g.strokeRect(x, y, w, h);
    };
    const bar = (x: number, y: number, w: number, h: number, c = "#e9e6de") => { g.fillStyle = c; g.fillRect(x, y, w, h); n.fillStyle = "#000"; n.fillRect(x, y, w, h); };
    cell(0, (r) => { wall(r); g.fillStyle = "#9aa0a1"; g.fillRect(18, 44, 220, 212); for (let y = 44; y < 256; y += 9) { g.fillStyle = "rgba(30,34,38,.35)"; g.fillRect(18, y, 220, 3); g.fillStyle = "rgba(255,255,255,.25)"; g.fillRect(18, y + 3, 220, 2); } });
    cell(1, (r) => {
      wall(r); g.fillStyle = "#1c1917"; g.fillRect(14, 40, 228, 216); n.fillStyle = "#ffdca6"; n.fillRect(14, 40, 228, 216);
      for (let k = 0; k < 64; k++) { const h = 14 + r() * 20, x = 22 + (k % 16) * 13.4, y = [112, 160, 208, 252][Math.floor(k / 16)]! - h, c = `hsl(${r() < 0.7 ? 20 + r() * 40 : r() * 360} 34% ${26 + r() * 30}%)`, w = 11; g.fillStyle = c; g.fillRect(x, y, w, h); n.globalAlpha = 0.8; n.fillStyle = c; n.fillRect(x, y, w, h); n.globalAlpha = 1; }
      for (const y of [112, 160, 208]) bar(18, y, 220, 4, "#6b5a45");
    });
    cell(2, (r) => { wall(r); pane(16, 46, 142, 206, "#fff0cf"); bar(84, 46, 6, 206); pane(172, 46, 68, 210, "#ffe0ae"); });
    cell(3, (r) => { wall(r); g.fillStyle = "#6d4a30"; g.fillRect(150, 76, 74, 180); g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(158, 90, 26, 70); g.fillRect(190, 90, 26, 70); pane(26, 88, 98, 84); bar(72, 88, 5, 84); for (let x = 32; x < 122; x += 13) bar(x, 88, 2, 84, "#5b5b58"); });
    cell(4, (r) => { wall(r); pane(28, 66, 88, 112); bar(70, 66, 5, 112); pane(142, 66, 88, 112); bar(184, 66, 5, 112); g.fillStyle = "rgba(30,25,20,.35)"; g.fillRect(22, 184, 100, 7); g.fillRect(136, 184, 100, 7); });
    cell(5, (r) => { wall(r); pane(34, 52, 188, 176); bar(126, 52, 6, 176); g.fillStyle = "#d7d2c6"; g.fillRect(8, 168, 240, 74); n.fillStyle = "#000"; n.fillRect(8, 168, 240, 74); for (let x = 14; x < 244; x += 15) { g.fillStyle = "rgba(50,45,38,.65)"; g.fillRect(x, 176, 7, 58); } });
    cell(6, (r) => { wall(r); g.fillStyle = "#7c654c"; g.fillRect(52, 58, 152, 134); for (let y = 62; y < 190; y += 8) { g.fillStyle = "rgba(30,20,12,.4)"; g.fillRect(56, y, 70, 3); g.fillRect(132, y, 68, 3); } n.globalAlpha = 0.25; n.fillStyle = "#ffcf8a"; n.fillRect(56, 60, 144, 130); n.globalAlpha = 1; });
    cell(7, (r) => { wall(r); pane(36, 66, 84, 104); g.fillStyle = "#d9d9d4"; g.fillRect(148, 120, 76, 52); g.strokeStyle = "#7d7d79"; g.lineWidth = 3; g.beginPath(); g.arc(180, 146, 19, 0, 7); g.stroke(); g.fillStyle = "rgba(70,60,50,.4)"; g.fillRect(160, 172, 5, 84); });
    cell(8, (r) => { wall(r, 236); pane(10, 34, 236, 180); bar(124, 34, 7, 180); g.fillStyle = "rgba(170,205,215,.6)"; g.fillRect(4, 164, 248, 66); g.fillStyle = "#f2f0ea"; g.fillRect(0, 158, 256, 8); g.fillRect(0, 230, 256, 26); });
    cell(9, (r) => { wall(r, 236); pane(22, 44, 96, 170); pane(138, 44, 96, 170); g.fillStyle = "#f2f0ea"; g.fillRect(0, 226, 256, 30); });
    cell(10, () => { g.fillStyle = "#54707c"; g.fillRect(0, 0, S, S); for (let k = 0; k < 2; k++) pane(4 + k * 128, 10, 120, 226, "#ffe6bd", 0.85); g.fillStyle = "#cfd3d2"; g.fillRect(0, 238, 256, 18); });
    cell(11, (r) => { wall(r, 232); pane(60, 60, 136, 130); bar(125, 60, 6, 130); });
    cell(12, (r) => { g.fillStyle = grey(196); g.fillRect(0, 0, S, S); for (let y = 0; y < S; y += 16) { g.fillStyle = "rgba(40,25,20,.4)"; g.fillRect(0, y, S, 4); for (let x = (y / 16) % 2 ? 0 : 8; x < S; x += 16) { g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,240,225"},${r() * 0.16})`; g.fillRect(x, y + 4, 15, 12); } } });
    cell(13, (r) => { g.fillStyle = grey(200); g.fillRect(0, 0, S, S); for (let x = 0; x < S; x += 10) { g.fillStyle = "rgba(40,45,50,.3)"; g.fillRect(x, 0, 4, S); g.fillStyle = "rgba(255,255,255,.3)"; g.fillRect(x + 5, 0, 2, S); } speckle(g, S, S, 130, r, "rgba(130,70,35,.30)", "rgba(130,70,35,.16)", 26); });
    cell(14, (r) => { g.fillStyle = grey(176); g.fillRect(0, 0, S, S); speckle(g, S, S, 1500, r, "rgba(30,28,24,.15)", "rgba(255,255,250,.13)", 12); });
    cell(15, (r) => wall(r, 222));
  });
  return { day, night: glow };
}

/** Shop signs, eight of them, two across. Ordinary trades and no real business. */
export const SIGNS: [string, string, string, string][] = [
  ["ก๋วยเตี๋ยว", "Noodles", "#b3261e", "#ffe9a8"], ["นวดแผนไทย", "Thai massage", "#1f6a4c", "#ffffff"], ["เช่ามอเตอร์ไซค์", "Motorbikes for rent", "#f3c21a", "#1d1d1b"], ["ร้านกาแฟ", "Coffee", "#4a3021", "#f4dfc0"],
  ["ร้านขายยา", "Pharmacy", "#f5f5f0", "#0f7a47"], ["ซักรีด", "Laundry", "#1d5fa8", "#ffffff"], ["อาหารตามสั่ง", "Food", "#d9652b", "#ffffff"], ["ร้านตัดผม", "Barber", "#22333f", "#ffffff"],
];
export const signs = () => canvas(1024, 1024, (g) => {
  g.textAlign = "center"; g.textBaseline = "middle";
  SIGNS.forEach(([th, en, ground, ink], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 256;
    g.fillStyle = ground; g.fillRect(x, y, 512, 256); g.strokeStyle = ink; g.lineWidth = 8; g.strokeRect(x + 12, y + 12, 488, 232);
    g.fillStyle = ink; g.font = `600 ${th.length > 11 ? 74 : 92}px Kanit, sans-serif`; g.fillText(th, x + 256, y + 104); g.font = "500 44px Kanit, sans-serif"; g.fillText(en, x + 256, y + 200);
  });
});

/** A board beside the road. Two languages, as Thai road signs are. */
export function board(lines: { th: string; en: string; right?: string }[], ground: string): HTMLCanvasElement {
  return canvas(1024, 40 + lines.length * 210, (g) => {
    const h = g.canvas.height;
    g.fillStyle = "#f4f4ef"; g.fillRect(0, 0, 1024, h); g.fillStyle = ground; g.fillRect(14, 14, 996, h - 28);
    g.fillStyle = "#fff"; g.textBaseline = "middle";
    lines.forEach((l, i) => {
      const y = 20 + i * 210, room = l.right ? 700 : 900;
      g.textAlign = l.right ? "left" : "center";
      const x = l.right ? 60 : 512;
      g.font = "600 104px Kanit, sans-serif"; g.fillText(l.th, x, y + 76, room); g.font = "500 74px Kanit, sans-serif"; g.fillText(l.en, x, y + 164, room);
      if (l.right) { g.textAlign = "right"; g.font = "600 116px Kanit, sans-serif"; g.fillText(l.right, 966, y + 112); }
    });
  });
}

export const spot = () => canvas(128, 128, (g) => {
  const f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  f.addColorStop(0, "rgba(255,255,255,1)"); f.addColorStop(0.35, "rgba(255,255,255,.42)"); f.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = f; g.fillRect(0, 0, 128, 128);
});
