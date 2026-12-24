#!/usr/bin/env node
// slop-check.mjs — Dr Non Arkara's edition (v2026.12-non.3, Phuket Smart Bus expanded build).
// Evidence, not scores. Validates layout MSH, geometry faults, Thai rendered fonts (CDP §18.9),
// slop-allowlist.json waivers (§13.3), and automated preservation diffs (§13.5).
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const URL_ = argv.find((a) => !a.startsWith("--"));
const flag = (n) => argv.includes(n);
const argVal = (n, fallback = null) => {
  const i = argv.indexOf(n);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};

const outDir = argVal("--out", "./slop-out");
const allowlistPath = argVal("--allowlist", null);
const inventoryOut = argVal("--inventory-out", null);
const preservationBeforePath = argVal("--preservation-diff", null);
const MAP = flag("--map");
const WIDE = flag("--wide");
const SHOTS = flag("--shots");
const STRESS = flag("--stress");
const target = URL_ ? new URL(URL_) : null;
const route = target?.pathname;
const riderHome = route === "/" && target.hostname.startsWith("bus.");
const toolkit = route === "/toolkit" || route?.startsWith("/toolkit/")
  || (route === "/" && ["usdot.nonarkara.org", "depa-usdot.nonarkara.org", "depa-usdot.localhost", "depa-usdot-nonarkara-org.phuket-smart-bus.pages.dev"].includes(target.hostname));
const toolkitTab = /^#(overview|phuket|evidence|build|fieldnotes|paper)$/.test(target?.hash ?? "")
  ? target.hash.slice(1) : null;
const ops = route === "/ops" || route === "/v2";
const mode = target?.searchParams.get("source");
const opsSource = mode === "live" || mode === "sim" ? `[data-source="${mode}"]` : "";
const expected = argVal("--expect", riderHome ? ".pa-tray .pa-pass" :
  toolkit ? `.toolkit-hub ${toolkitTab ? `#panel-${toolkitTab}` : ".hub-panel"} > *` :
    ops ? `.v2${opsSource} > main` : null);
const MAP_SELECTOR = "#map,[data-map],.leaflet-container,.maplibregl-map";

if (!URL_) {
  console.error(
    "usage: node tools/slop-check.mjs <url> [--map] [--expect selector] [--wide] [--shots] [--stress] [--allowlist file] [--inventory-out file] [--preservation-diff before.json] [--out dir]"
  );
  process.exit(64);
}

// Resolve Playwright: prefer PW_MODULE, then playwright-core, then playwright (installed in devDependencies).
async function loadPlaywright() {
  const candidates = [process.env.PW_MODULE, "playwright-core", "playwright"].filter(Boolean);
  for (const mod of candidates) {
    try {
      return await import(mod);
    } catch {
      // try next
    }
  }
  throw new Error("Playwright not found. Install playwright or playwright-core.");
}

const { chromium } = await loadPlaywright();
const exe = process.env.CHROME_PATH || undefined;
const VPS = [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
].concat(WIDE ? [[1920, 1080]] : []);

fs.mkdirSync(outDir, { recursive: true });

// Load slop-allowlist.json (§13.3)
const todayIso = new Date().toISOString().slice(0, 10);
let allowlist = [];
const expiredWaivers = [];
if (allowlistPath && fs.existsSync(allowlistPath)) {
  const raw = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (entry.expires && entry.expires < todayIso) {
        expiredWaivers.push(entry);
      } else {
        allowlist.push(entry);
      }
    }
  }
}

function isAllowlisted(pattern, selector, severity, viewport, evidence) {
  // Never suppress S0 blockers (§13.3)
  if (severity === "S0") return false;
  return allowlist.some((entry) => {
    if (entry.pattern !== pattern) return false;
    if (severity === "S1" && !entry.owner) return false;
    if (pattern === "MP-01") {
      return entry.path === evidence.pathname && entry.hostname === evidence.hostname
        && Number.isFinite(entry.maxWidth) && viewport <= entry.maxWidth
        && entry.selector === evidence.taskMode && evidence.mapLinkReachable;
    }
    if (!entry.selector || entry.selector === "*") return true;
    const parts = entry.selector.split(",").map((s) => s.trim()).filter(Boolean);
    return parts.some((p) => selector.includes(p.replace(/^\./, "")) || selector === p);
  });
}

const browser = await chromium.launch({ executablePath: exe, headless: true });
const findings = [];
const advisory = [];
const net4xx = [];
const consoleMsgs = [];
let latestInventory = null;

for (const exp of expiredWaivers) {
  findings.push({
    pattern: "EXPIRED-WAIVER",
    severity: "S1",
    viewport: 0,
    selector: exp.selector || "*",
    evidence: { pattern: exp.pattern, expires: exp.expires, styleAnchor: exp.styleAnchor },
    lane: "S",
    fix: "Renew with owner sign-off or fix the underlying finding",
  });
}

const add = (pattern, severity, viewport, selector, evidence, fix) => {
  if (isAllowlisted(pattern, selector, severity, viewport, evidence)) {
    advisory.push({ pattern, viewport, evidence: { ...evidence, allowlisted: true, selector }, lane: "R" });
    return;
  }
  findings.push({ pattern, severity, viewport, selector, evidence, lane: "R", fix });
};
const adv = (pattern, viewport, evidence) => advisory.push({ pattern, viewport, evidence, lane: "R" });

const PAGE_FN = function (opts) {
  const doc = document.documentElement;
  const vw = doc.clientWidth;
  const vh = innerHeight;
  const F = [];
  const A = [];

  const sel = (el) => {
    if (!el || el === document.body) return "body";
    let s = el.tagName.toLowerCase();
    if (el.id) return s + "#" + el.id;
    if (typeof el.className === "string" && el.className) {
      s += "." + el.className.trim().split(/\s+/).slice(0, 3).join(".");
    }
    const p = el.parentElement;
    if (p && p !== document.body) {
      const i = [...p.children].indexOf(el) + 1;
      s = p.tagName.toLowerCase() + ">" + s + ":nth-child(" + i + ")";
    }
    return s;
  };
  const clipAnc = (el) => {
    let p = el.parentElement;
    while (p) {
      const s = getComputedStyle(p);
      if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) return p;
      p = p.parentElement;
    }
    return null;
  };
  const opaque = (el) => {
    const s = getComputedStyle(el);
    const bg = s.backgroundColor;
    const m = bg.match(/rgba?\(([^)]+)\)/);
    const a =
      m && m[1].split(",")[3] !== undefined
        ? parseFloat(m[1].split(",")[3])
        : bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent"
          ? 1
          : 0;
    return a >= 0.5 || /^(IMG|CANVAS|VIDEO|SVG)$/.test(el.tagName) || (el.textContent || "").trim().length > 0;
  };
  const hitTop = (el, x, y) => {
    const top = document.elementsFromPoint(x, y)[0];
    return Boolean(top && (top === el || el.contains(top)));
  };
  const hitTarget = (el, x, y) => {
    const st = document.elementsFromPoint(x, y);
    return st.some((n) => n === el || el.contains(n));
  };

  // SP-01 offenders + SP-12 text spill
  const overflowX = doc.scrollWidth - vw;
  if (overflowX > 2) {
    const off = [];
    for (const el of document.querySelectorAll("body *")) {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && (b.right > vw + 1 || b.left < -1)) {
        const c = clipAnc(el);
        const pos = getComputedStyle(el).position;
        if (!c || pos === "fixed") {
          off.push({ sel: sel(el), left: Math.round(b.left), right: Math.round(b.right), pos });
        }
      }
    }
    F.push({
      pattern: "SP-01",
      severity: "S0",
      selector: "html",
      evidence: { overflowX, offenders: off.slice(0, 15) },
      fix: "RB-01: fix offender at source; body clip is guard only",
    });
  }

  for (const el of document.querySelectorAll("p,h1,h2,h3,li,td,button,a,span")) {
    if (!el.textContent.trim() || el.children.length) continue;
    const r = document.createRange();
    r.selectNodeContents(el);
    const u = r.getClientRects();
    if (!u.length) continue;
    let L = 1e9,
      R = -1e9,
      T = 1e9,
      B = -1e9;
    for (const q of u) {
      L = Math.min(L, q.left);
      R = Math.max(R, q.right);
      T = Math.min(T, q.top);
      B = Math.max(B, q.bottom);
    }
    const b = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    const pl = parseFloat(s.paddingLeft),
      pr = parseFloat(s.paddingRight),
      pb = parseFloat(s.paddingBottom);
    if (R > b.right - pr + 2 || L < b.left + pl - 2 || B > b.bottom - pb + 2) {
      F.push({
        pattern: "SP-12",
        severity: opts.stress ? "S2" : "S1",
        selector: sel(el),
        evidence: { spillRight: Math.round(R - (b.right - pr)), spillBottom: Math.round(B - (b.bottom - pb)) },
        fix: "overflow-wrap:anywhere; grapheme-safe clamp (TH-07); never fixed height",
      });
    }
  }

  // SP-04/13 occlusion + AX-02 effective tap
  const controls = [...document.querySelectorAll('a,button,[role="button"],input,select,textarea')];
  for (const el of controls) {
    const b = el.getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0 || b.bottom < 0 || b.top > vh) continue;
    const cx = b.left + b.width / 2,
      cy = b.top + b.height / 2;
    if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) continue;
    if (!hitTop(el, cx, cy)) {
      F.push({
        pattern: "SP-13",
        severity: "S0",
        selector: sel(el),
        evidence: { centre: [Math.round(cx), Math.round(cy)], top: sel(document.elementsFromPoint(cx, cy)[0]) },
        fix: "pointer-events:none on decoration; wire or remove; RB-02",
      });
      continue;
    }
    const probes = [
      [cx - 21, cy],
      [cx + 21, cy],
      [cx, cy - 21],
      [cx, cy + 21],
    ];
    const hitOk = probes.every(([x, y]) => x < 0 || y < 0 || x > vw || y > vh || hitTarget(el, x, y));
    if ((b.width < 24 || b.height < 24) && !hitOk) {
      F.push({
        pattern: "AX-02",
        severity: "S1",
        selector: sel(el),
        evidence: { w: Math.round(b.width), h: Math.round(b.height), hit44: hitOk },
        fix: "extend hit area invisibly (O16); >=44 primary touch",
      });
    } else if (b.width < 24 || b.height < 24) {
      A.push({
        pattern: "AX-02",
        evidence: { sel: sel(el), w: Math.round(b.width), h: Math.round(b.height), hit44: hitOk, note: "small visual, hit>=44 (O16)" },
      });
    }
  }

  // CH-01 / MP-02 chrome union
  const fixed = [...document.querySelectorAll("*")].filter((el) => {
    const p = getComputedStyle(el).position;
    return p === "fixed" || p === "sticky";
  });
  let topStack = 0,
    botStack = 0;
  for (const el of fixed) {
    const b = el.getBoundingClientRect();
    if (b.width < vw * 0.6 || b.height <= 0) continue;
    if (b.top <= 2 && b.bottom < vh * 0.6) topStack = Math.max(topStack, b.bottom);
    if (b.bottom >= vh - 2 && b.top > vh * 0.4) botStack = Math.max(botStack, vh - b.top);
  }
  const chromePct = Math.round(((topStack + botStack) / vh) * 100);
  if (opts.map) {
    if (topStack > 56) {
      F.push({ pattern: "MP-02", severity: "S1", selector: "header/fixed", evidence: { topStack: Math.round(topStack), rule: "<=56" }, fix: "RB-06 merge bands; symbols over prose" });
    }
    if (botStack > 56) {
      F.push({ pattern: "MP-02", severity: "S1", selector: "footer/fixed", evidence: { bottomStack: Math.round(botStack), rule: "<=56" }, fix: "RB-06; consent band counts (O20)" });
    }
  } else if ((vh < 800 && chromePct > 18) || (vh >= 800 && chromePct > 12)) {
    F.push({
      pattern: "CH-01",
      severity: "S1",
      selector: "fixed/sticky",
      evidence: { chromePct, topStack: Math.round(topStack), bottomStack: Math.round(botStack) },
      fix: "RB-06 chrome diet",
    });
  }

  // Treat a blank app root or the wrong mounted route as blocking evidence.
  const rendered = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    && el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().height > 1;
  const surfaces = [...document.querySelectorAll(opts.expected || "#root, body")];
  const ready = surfaces.some((el) => {
    // Prefer the application root over incidental text outside it.
    if (!opts.expected && el === document.body && document.querySelector("#root")) return false;
    return rendered(el) && (el.innerText.trim() ||
      [...el.querySelectorAll("img,canvas,svg,video")].some(rendered));
  });
  const pendingMode = opts.ops && opts.mode === "live" &&
    !document.querySelector(".v2-livebar:not(.v2-livebar--connecting)");
  if (!ready || pendingMode) {
    F.push({ pattern: "RENDER-01", severity: "S0", selector: opts.expected || "#root, body",
      evidence: { href: location.href, candidates: surfaces.length, pendingMode },
      fix: "Verify the expected surface mounts before checking the layout" });
  } else if (opts.expected) {
    A.push({ pattern: "RENDER-01", evidence: { selector: opts.expected, status: "pass" } });
  }

  if (opts.toolkit) {
    const masthead = document.querySelector(".toolkit-hub .hub-nav");
    if (masthead && rendered(masthead)) {
      const height = Math.round(masthead.getBoundingClientRect().height);
      const budget = vw <= 560 ? 100 : vw < 960 ? 104 : 95;
      const evidence = { height, budget };
      if (height > budget) {
        F.push({ pattern: "CH-TOOLKIT", severity: "S1", selector: ".hub-nav", evidence,
          fix: "Keep the host marks and live link in one row, with section navigation immediately below" });
      } else {
        A.push({ pattern: "CH-TOOLKIT", evidence: { ...evidence, status: "pass" } });
      }
    }
  }

  if (opts.map) {
    const maps = [...document.querySelectorAll(opts.mapSelector)].filter(rendered);
    if (!maps.length || (opts.ops && !maps.some((map) => map.querySelector(".leaflet-overlay-pane path")))) {
      F.push({ pattern: "MP-01", severity: "S0", selector: opts.mapSelector,
        evidence: { visibleMapCount: maps.length, requireRouteGeometry: opts.ops }, fix: "Mount the expected map and its route geometry" });
    } else {
      const bounds = maps.map((el) => el.getBoundingClientRect());
      const paint = new Map();
      const hasPaint = (el) => {
        if (!paint.has(el)) {
          const style = getComputedStyle(el);
          const rgb = style.backgroundColor.match(/^rgba?\(([^)]+)\)$/);
          const alpha = rgb ? Number(rgb[1].split(",")[3] ?? 1) : Number(style.backgroundColor !== "transparent");
          let opacity = 1;
          for (let ancestor = el; ancestor; ancestor = ancestor.parentElement) {
            opacity *= Number(getComputedStyle(ancestor).opacity);
          }
          paint.set(el, opacity >= 0.8 && (
            (alpha * opacity >= 0.8 || style.backgroundImage !== "none")
            || el.matches("canvas, video, iframe") || (el instanceof HTMLImageElement && el.naturalWidth > 0)
          ));
        }
        return paint.get(el);
      };
      // Hit-testing normally omits pointer-transparent elements, even when
      // they paint over a map. Include them for this synchronous paint sample.
      const pointerTransparent = [...document.querySelectorAll("body *")]
        .filter((el) => el.style && getComputedStyle(el).pointerEvents === "none")
        .map((el) => [el, el.style.getPropertyValue("pointer-events"), el.style.getPropertyPriority("pointer-events")]);
      for (const [el] of pointerTransparent) el.style.setProperty("pointer-events", "auto", "important");
      const steps = 64;
      const samples = steps ** 2;
      let exposed = 0;
      let covered = 0;
      let coveredExternally = 0;
      let inViewport = 0;
      try {
        for (let iy = 0; iy < steps; iy++) {
          for (let ix = 0; ix < steps; ix++) {
            const x = ((ix + 0.5) * vw) / steps;
            const y = ((iy + 0.5) * vh) / steps;
            if (!bounds.some((b) => x >= b.left && x < b.right && y >= b.top && y < b.bottom)) continue;
            inViewport++;
            const stack = document.elementsFromPoint(x, y);
            for (const el of stack) {
              const map = maps.find((m) => m === el || m.contains(el));
              const controls = el.closest(".leaflet-control, .maplibregl-ctrl, [data-map-overlay]");
              if (map && !controls) {
                exposed++;
                break;
              }
              if (hasPaint(el)) {
                covered++;
                if (!map && !el.closest("[data-map-overlay]")) coveredExternally++;
                break;
              }
            }
          }
        }
      } finally {
        for (const [el, value, priority] of pointerTransparent) el.style.setProperty("pointer-events", value, priority);
      }

      const pct = Math.round((exposed / samples) * 100);
      const taskMode = ".pa-shell[data-step='home']";
      const mapLink = document.querySelector(`${taskMode} #rider-map .pa-maptile__open`);
      const link = mapLink?.getBoundingClientRect();
      const mapLinkReachable = Boolean(coveredExternally === 0 && link && rendered(mapLink)
        && link.left >= 0 && link.right <= vw && link.top >= 0 && link.bottom <= vh
        && hitTop(mapLink, link.left + link.width / 2, link.top + link.height / 2)
        && maps.some((map) => map.closest("#rider-map")));
      const evidence = {
        firstScreenPct: pct, inViewportPct: Math.round((inViewport / samples) * 100),
        coveredPct: Math.round((covered / samples) * 100), rule: ">=60",
        maps: maps.map(sel), taskMode: mapLink ? taskMode : null, mapLinkReachable,
        pathname: location.pathname, hostname: location.hostname,
      };
      if (exposed / samples < 0.6) {
        F.push({ pattern: "MP-01", severity: "S1", selector: maps.map(sel).join(", "),
          evidence, fix: "RB-04 dock panels; slim bars; remove load modal" });
      } else {
        A.push({ pattern: "MP-01", evidence: { ...evidence, status: "pass" } });
      }
    }
  }

  // LG-01 logo boxing
  const logos = [...document.querySelectorAll("img,svg")].filter(
    (el) =>
      /logo|brand|wordmark/i.test((el.getAttribute("alt") || "") + (el.getAttribute("src") || "") + el.id + (typeof el.className === "string" ? el.className : "")) ||
      el.closest('header a[href="/"]')
  );
  for (const lg of logos) {
    let p = lg;
    while (p && p !== document.body && !/^(SECTION|MAIN)$/.test(p.tagName)) {
      const s = getComputedStyle(p);
      const bw = parseFloat(s.borderTopWidth) + parseFloat(s.borderLeftWidth);
      const bg = s.backgroundColor;
      const hasBg = bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
      if (bw > 0 || s.outlineStyle !== "none" || s.boxShadow !== "none" || (hasBg && parseFloat(s.borderRadius) > 0)) {
        F.push({
          pattern: "LG-01",
          severity: "S1",
          selector: sel(p),
          evidence: { border: bw, shadow: s.boxShadow !== "none", bg: hasBg, radius: s.borderRadius },
          fix: "RB-07: logo directly on surface; strip chip/box/shadow",
        });
        break;
      }
      p = p.parentElement;
    }
  }

  // MSH-03 void occupancy (interior voids only; the page's tail below the last
  // occupied row is the end of the page, not a hole — STYLE.md).
  {
    const rows = [];
    for (let iy = 0; iy < 32; iy++) {
      let occ = 0;
      for (let ix = 0; ix < 48; ix++) {
        const st = document.elementsFromPoint(((ix + 0.5) * vw) / 48, ((iy + 0.5) * vh) / 32);
        const d = st.find(opaque);
        if (d && d !== document.body && d !== doc) occ++;
      }
      rows.push(occ >= 48 * 0.25);
    }
    const firstOcc = rows.indexOf(true);
    const lastOcc = rows.lastIndexOf(true);
    let run = 0,
      maxRun = 0;
    if (firstOcc !== -1 && lastOcc > firstOcc) {
      for (let i = firstOcc; i <= lastOcc; i++) {
        run = rows[i] ? 0 : run + 1;
        maxRun = Math.max(maxRun, run);
      }
    }
    const voidPct = Math.round((maxRun / 32) * 100);
    if (voidPct > 33) {
      F.push({ pattern: "MSH-03", severity: "S1", selector: "first-screen", evidence: { voidPct, rule: "<=33" }, fix: "RB-03: shrink first expansion; named job or remove void" });
    }
  }

  // TH-01/02/03 + census (exclude U+0E3F ฿ currency sign from Thai script detection)
  const TH = /[\u0E01-\u0E3A\u0E40-\u0E5B]/;
  const fonts = {},
    radii = {},
    shadows = new Set();
  let boxes = 0,
    pills = 0,
    upper = 0,
    thaiNodes = 0;
  const sizes = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const t = n.textContent;
    if (!t.trim()) continue;
    const el = n.parentElement;
    if (!el) continue;
    const s = getComputedStyle(el);
    const fs = parseFloat(s.fontSize);
    const lh = parseFloat(s.lineHeight) || fs * 1.2;
    const f = s.fontFamily.split(",")[0].replace(/["']/g, "");
    fonts[f] = (fonts[f] || 0) + 1;
    sizes.add(Math.round(fs));
    if (s.textTransform === "uppercase") upper++;
    if (TH.test(t)) {
      thaiNodes++;
      const langOk = el.closest('[lang="th"],[lang^="th-"]') || /^th/i.test(doc.lang);
      if (!langOk) F.push({ pattern: "TH-01", severity: "S1", selector: sel(el), evidence: { text: t.slice(0, 30) }, fix: "lang=th on block" });
      if (lh / fs < 1.3) F.push({ pattern: "TH-02", severity: "S1", selector: sel(el), evidence: { ratio: +(lh / fs).toFixed(2) }, fix: "Thai line-height >=1.5 body / >=1.3 heading" });
      else if (lh / fs < 1.5 && !/^(H1|H2|H3|H4)$/.test(el.tagName)) F.push({ pattern: "TH-02", severity: "S1", selector: sel(el), evidence: { ratio: +(lh / fs).toFixed(2), role: "body" }, fix: "Thai body >=1.5" });
      if (s.letterSpacing !== "0px" && s.letterSpacing !== "normal") F.push({ pattern: "TH-03", severity: "S1", selector: sel(el), evidence: { letterSpacing: s.letterSpacing }, fix: "no tracking on Thai" });
      if (s.fontStyle === "italic") F.push({ pattern: "TH-03", severity: "S1", selector: sel(el), evidence: { italic: true }, fix: "no synthetic italic on Thai" });
    }
  }

  for (const el of document.querySelectorAll("body *")) {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    if (b.width <= 0) continue;
    if (s.borderRadius !== "0px") radii[s.borderRadius] = (radii[s.borderRadius] || 0) + 1;
    if (s.boxShadow !== "none") shadows.add(s.boxShadow);
    const isBox = parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== "none" || (s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent");
    if (isBox && b.top < vh && !el.closest('table,[role="grid"],.leaflet-container,.maplibregl-map') && !/^(TD|TH|TR)$/.test(el.tagName)) boxes++;
    if (parseFloat(s.borderRadius) >= b.height / 2 && b.height > 0 && b.width > b.height) pills++;
  }
  if (shadows.size > 3) F.push({ pattern: "ST-04", severity: "S1", selector: "page", evidence: { distinctShadows: shadows.size, rule: "<=3" }, fix: "shadow = elevation; <=3" });
  if (boxes > 15) F.push({ pattern: "MSH-02", severity: "S1", selector: "first-screen", evidence: { boxes, rule: "<=15", note: "O17 definition applied" }, fix: "subtract chrome; data cells excluded" });
  if (pills > 5) F.push({ pattern: "ST-04", severity: "S1", selector: "page", evidence: { pills, rule: "<=5" }, fix: "<=5 pills" });
  A.push({ pattern: "CENSUS", evidence: { fonts: Object.keys(fonts), radii: Object.keys(radii).length, shadows: shadows.size, boxes, pills, typeSizes: sizes.size, uppercase: upper, thaiNodes } });

  // FM-01 input zoom
  if (vw <= 430) {
    for (const el of document.querySelectorAll("input,select,textarea")) {
      const b = el.getBoundingClientRect();
      if (b.width <= 0 || b.height <= 0) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16) F.push({ pattern: "FM-01", severity: "S1", selector: sel(el), evidence: { fontSize: fs }, fix: ">=16px on focusable fields; never maximum-scale=1" });
    }
  }

  // SP-03 dup 3-gram
  const sections = [...document.querySelectorAll("section,main>div")];
  const secs = sections.map((s) => (s.innerText || "").replace(/\s+/g, " ").trim().toLowerCase());
  const grams = (t) => {
    const g = new Set();
    for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3));
    return g;
  };
  const substantial = (t) => {
    const w = t.split(/\s+/).filter(Boolean).length;
    const cjk = /[\u0E00-\u0E7F\u4E00-\u9FFF]/.test(t);
    return cjk ? t.length >= 350 : w >= 180 || t.length >= 350;
  };
  for (let i = 0; i < secs.length; i++) {
    for (let j = i + 1; j < secs.length; j++) {
      if (!secs[i] || !secs[j] || sections[i].contains(sections[j]) || sections[j].contains(sections[i])) continue;
      const a = grams(secs[i]),
        b = grams(secs[j]);
      let inter = 0;
      for (const g of a) if (b.has(g)) inter++;
      const cont = inter / Math.max(1, Math.min(a.size, b.size));
      if (cont > 0.8) {
        const sev = cont > 0.9 && substantial(secs[i]) && substantial(secs[j]) ? "S0" : "S1";
        F.push({
          pattern: "SP-03",
          severity: sev,
          selector: `sections[${i},${j}]`,
          evidence: { containment: +cont.toFixed(2), substantial: substantial(secs[i]) && substantial(secs[j]) },
          fix: "dedupe; every section answers a unique question",
        });
      }
    }
  }

  // SP-14 scroll sweep
  const prev = doc.style.scrollBehavior;
  doc.style.scrollBehavior = "auto";
  const max = doc.scrollHeight - vh;
  let last = -1,
    stall = 0,
    ok = true;
  if (max > 10) {
    for (let i = 0; i < 20; i++) {
      scrollTo(0, Math.round((i * max) / 19));
      const y = scrollY;
      if (y < last - 2) ok = false;
      if (Math.abs(y - last) < 2 && y < max - 2) stall++;
      last = y;
    }
    scrollTo(0, 0);
  } else {
    last = max;
  }
  doc.style.scrollBehavior = prev;
  if (max > 10 && (!ok || stall > 2 || last < max - 2)) {
    F.push({ pattern: "SP-14", severity: "S0", selector: "html", evidence: { monotonic: ok, stall, reachedBottom: last >= max - 2 }, fix: "no scroll-jacking; cooperative map gestures" });
  }

  // meta / motion / page height
  if (!document.querySelector('meta[name="viewport"]')) F.push({ pattern: "AX-06", severity: "S1", selector: "head", evidence: { viewportMeta: false }, fix: "add viewport meta" });
  if (/user-scalable=no|maximum-scale=1/.test(document.querySelector('meta[name="viewport"]')?.content || "")) {
    F.push({ pattern: "AX-06", severity: "S1", selector: "meta[viewport]", evidence: { content: document.querySelector('meta[name="viewport"]').content }, fix: "allow zoom" });
  }
  let rm = false;
  for (const ss of document.styleSheets) {
    try {
      rm ||= [...ss.cssRules].some((r) => (r.cssText || "").includes("prefers-reduced-motion"));
    } catch {
      // cross-origin stylesheet
    }
  }
  if (!rm) F.push({ pattern: "MO-07", severity: "S1", selector: "styles", evidence: { reducedMotion: false }, fix: "prefers-reduced-motion path" });

  const ratio = +(doc.scrollHeight / vh).toFixed(1);
  if (!opts.map && (vw === 1440 || vw === 390)) {
    if (ratio > 20) F.push({ pattern: "SP-02", severity: "S0", selector: "html", evidence: { viewportHeights: ratio }, fix: "RB-08 compaction without deletion" });
    else if (ratio > 10) F.push({ pattern: "SP-02", severity: "S1", selector: "html", evidence: { viewportHeights: ratio }, fix: "RB-08; MSH-05 scroll honesty" });
  }

  // Preservation inventory (§13.5)
  const headings = [...document.querySelectorAll("h1,h2,h3")].map((h) => h.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
  const ctas = [...document.querySelectorAll("a,button")].map((c) => c.textContent.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 80);

  return {
    findings: F,
    advisory: A,
    inventory: { headings, ctas },
    meta: { vw, vh, overflowX, pageHeight: doc.scrollHeight, viewportHeights: ratio, topStack: Math.round(topStack), bottomStack: Math.round(botStack), lang: doc.lang },
  };
};

// CDP Thai rendered-font probe (§18.9)
const ALLOWED_THAI_FONT = /IBM Plex Sans Thai|Prompt|Kanit|Noto Sans Thai|Thonburi|Leelawadee|Tahoma|Ayuthaya|Sukhumvit/i;
async function checkThaiRenderedFonts(page, width) {
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const evalRes = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const TH = /[\\u0E01-\\u0E3A\\u0E40-\\u0E5B]/;
        const els = [];
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode()) && els.length < 8) {
          if (TH.test(n.textContent || '') && n.parentElement) els.push(n.parentElement);
        }
        return els;
      })()`,
      objectGroup: "thai-probe",
    });
    if (evalRes.result?.objectId) {
      const props = await cdp.send("Runtime.getProperties", { objectId: evalRes.result.objectId, ownProperties: true });
      for (const p of props.result || []) {
        if (!/^\d+$/.test(p.name) || !p.value?.objectId) continue;
        const { nodeId } = await cdp.send("DOM.requestNode", { objectId: p.value.objectId });
        if (!nodeId) continue;
        const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
        const families = (fonts || []).map((f) => f.familyName);
        if (families.length > 0 && !families.some((f) => ALLOWED_THAI_FONT.test(f))) {
          add("TH-05", "S1", width, `thai-node[${p.name}]`, { renderedFonts: families }, "Load IBM Plex Sans Thai / Prompt / Kanit subset");
        }
      }
      await cdp.send("Runtime.releaseObjectGroup", { objectGroup: "thai-probe" });
    }
    await cdp.detach();
  } catch {
    // CDP optional if non-Chromium
  }
}

for (const [width, height] of VPS) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) consoleMsgs.push(`[${width}] ${m.text().slice(0, 200)}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) {
      const u = r.url();
      const same = new URL(u).host === new URL(URL_).host;
      const tile = /tile|tiles|basemaps|mapbox|maptiler|openstreetmap|arcgis/i.test(u);
      net4xx.push({ url: u, status: r.status(), width });
      add("SP-17", same ? "S1" : "S2", width, u, { status: r.status(), sameSite: same, tile }, same ? "fix asset path" : "third-party/tile: degrade silently (MP-06)");
    }
  });
  try {
    const response = await page.goto(URL_, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!response?.ok()) {
      add("RENDER-01", "S0", width, "document", { status: response?.status() }, "Verify the route loads successfully");
    }
  } catch (error) {
    add("RENDER-01", "S0", width, "document", { error: String(error) }, "Verify the route loads successfully");
    await page.close();
    continue;
  }
  // Lazy route and map chunks can mount after DOMContentLoaded. Evidence below
  // still fails when readiness never arrives.
  if (expected) await page.locator(expected).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  if (ops && mode === "live") {
    await page.locator(".v2-livebar:not(.v2-livebar--connecting)")
      .waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
  }
  if (MAP && ops) {
    await page.locator(`.v2${opsSource} .leaflet-overlay-pane path`).filter({ visible: true })
      .first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  }
  if (MAP) await page.locator(MAP_SELECTOR).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 1500))]));
  if (STRESS) {
    await page.evaluate(() => {
      const S = " Donaudampfschifffahrtsgesellschaftskapitän สถานีตรวจวัดระดับน้ำลุ่มน้ำเจ้าพระยาตอนล่างบริเวณปากคลองประปา 智慧城市数据平台综合监测预警系统";
      document.querySelectorAll("h1,h2,h3,p,button,a,td,li,span").forEach((el) => {
        if (!el.children.length && el.textContent.trim()) el.textContent += S;
      });
    });
  }
  const r = await page.evaluate(PAGE_FN, { map: MAP, stress: STRESS, expected, mapSelector: MAP_SELECTOR, toolkit, ops, mode });
  if (width === 1440) {
    latestInventory = r.inventory;
    await checkThaiRenderedFonts(page, width);
  }
  for (const f of r.findings) add(f.pattern, f.severity, width, f.selector, f.evidence, f.fix);
  for (const a of r.advisory) adv(a.pattern, width, a.evidence);
  if (SHOTS) {
    await page.screenshot({ path: path.join(outDir, `first-${width}.png`) });
  }
  await page.close();
}
await browser.close();

if (inventoryOut && latestInventory) {
  fs.writeFileSync(inventoryOut, JSON.stringify(latestInventory, null, 2));
}
if (preservationBeforePath && fs.existsSync(preservationBeforePath) && latestInventory) {
  const before = JSON.parse(fs.readFileSync(preservationBeforePath, "utf8"));
  const afterSet = new Set(latestInventory.headings || []);
  const missingHeadings = (before.headings || []).filter((h) => !afterSet.has(h));
  if (missingHeadings.length > 0) {
    add("MSH-10", "S1", 1440, "headings", { missingHeadings }, "Compaction must preserve earned headings/facts behind disclosure");
  }
}

const packet = {
  url: URL_,
  widths: VPS,
  findings,
  advisory,
  net4xx,
  console: consoleMsgs,
  meta: { map: MAP, wide: WIDE, stress: STRESS, version: "2026.12-non.3", edition: "Dr Non Arkara" },
};
fs.writeFileSync(path.join(outDir, "findings.json"), JSON.stringify(packet, null, 2));

const s0 = findings.filter((f) => f.severity === "S0").length;
const s1 = findings.filter((f) => f.severity === "S1").length;
for (const f of findings) console.log(`${f.severity} ${f.pattern} @${f.viewport} ${f.selector} ${JSON.stringify(f.evidence)}`);
for (const a of advisory) console.log(`ADVISORY ${a.pattern} @${a.viewport} ${JSON.stringify(a.evidence)}`);
console.log(`SUMMARY S0=${s0} S1=${s1} advisory=${advisory.length} out=${outDir}`);
process.exit(s0 ? 2 : s1 ? 1 : 0);
