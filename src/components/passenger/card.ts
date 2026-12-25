/**
 * The card a traveller sends on: the island, their road, the bus with its
 * eight windows, the money and the CO₂. Drawn here on the phone, so nothing
 * about the trip leaves it until its owner shares it. It names the area and
 * never the hotel. Loaded only when somebody asks for it.
 */
import island from "../../data/island.json";
import { LETTERS, type Way } from "./grades";
import { toKm, toPage, type View } from "./view";

const W = 1080, H = 1350, FACE = `Kanit, "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
const [SEA, DEEP, YELLOW] = ["#8fd4cd", "#07262e", "#ffdf2b"];
const LAND = ["#175f50", "#1e6f5b", "#2d8267", "#439674", "#62ab85", "#88c09a", "#b2d6b4"];
const PAINT: Partial<Record<Way["id"], string>> = { smart: YELLOW, town: "#f0803c", inland: "#ffffff" };

export type Card = { head: string; place: string; money: string; carbon: string; way: Way; road: { lat: number; lng: number }[]; site: string };

export async function drawCard(card: Card): Promise<Blob> {
  const words = [card.head, card.place, card.money, card.carbon, "ABCDEFGH"].join("");
  await Promise.all([400, 500, 600].map((w) => document.fonts?.load(`${w} 60px Kanit`, words))).catch(() => {});
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [W, H];
  const c = canvas.getContext("2d")!;
  c.fillStyle = SEA;
  c.fillRect(0, 0, W, H);

  const view: View = { turned: false, k: 20.5, ox: 720, oy: 110 };
  const m = new DOMMatrix([0, view.k / 100, -view.k / 100, 0, view.ox, view.oy]); // as matrixOf in view.ts
  const shape = (d: string) => { const p = new Path2D(); p.addPath(new Path2D(d), m); return p; };
  c.strokeStyle = DEEP;
  c.lineWidth = 2;
  island.water.forEach((d, i) => { c.globalAlpha = [0.61, 0.47, 0.33, 0.19][i]!; c.stroke(shape(d)); });
  c.globalAlpha = 1;
  island.land.forEach((d, i) => { c.fillStyle = LAND[i]!; c.fill(shape(d), "evenodd"); });
  const pts = card.road.map((p) => toPage(view, toKm(p.lat, p.lng)));
  c.lineJoin = c.lineCap = "round";
  for (const [colour, wide] of [[DEEP, 22], [PAINT[card.way.id] ?? YELLOW, 13]] as const) {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.strokeStyle = colour;
    c.lineWidth = wide;
    c.stroke();
  }
  for (const p of [pts[0]!, pts.at(-1)!]) { c.beginPath(); c.arc(p.x, p.y, 17, 0, 7); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = DEEP; c.lineWidth = 8; c.stroke(); }

  /** Sets a line as large as asked, or smaller until it fits. */
  const say = (text: string, x: number, y: number, size: number, weight: number, room: number) => {
    do c.font = `${weight} ${size}px ${FACE}`; while (c.measureText(text).width > room && (size -= 2) > 28);
    c.fillText(text, x, y);
  };
  c.fillStyle = DEEP;
  c.textBaseline = "alphabetic";
  say(card.head, 64, 150, 62, 400, 470);
  say(card.place, 60, 262, 118, 600, 480);
  say(card.money, 64, 560, 72, 600, 480);
  if (card.carbon) say(card.carbon, 64, 640, 54, 500, 480);

  // The foot of the card: the bus on its road, with a grade in every window.
  c.fillStyle = "#fff";
  c.fillRect(0, 960, W, H - 960);
  c.save();
  c.translate(60, 1000);
  c.lineWidth = 7;
  c.strokeStyle = DEEP;
  c.fillStyle = PAINT[card.way.id] ?? YELLOW;
  const body = new Path2D("M0 176V26Q0 0 26 0H908Q936 0 940 26L960 112V176Z");
  c.fill(body);
  c.stroke(body);
  LETTERS.forEach((l, i) => {
    const x = 26 + i * 108;
    c.fillStyle = "#fff";
    c.fillRect(x, 24, 98, 108);
    c.strokeRect(x, 24, 98, 108);
    c.fillStyle = DEEP;
    c.textAlign = "center";
    c.font = `600 56px ${FACE}`;
    c.fillText(l, x + 49, 82);
    for (let n = 0; n < 3; n++) { c.beginPath(); c.arc(x + 23 + n * 26, 108, 9, 0, 7); c.lineWidth = 3; if (n < card.way.grades![l]) c.fill(); c.stroke(); }
    c.lineWidth = 7;
  });
  for (const x of [170, 780]) { c.beginPath(); c.arc(x, 178, 38, 0, 7); c.fillStyle = DEEP; c.fill(); c.beginPath(); c.arc(x, 178, 14, 0, 7); c.fillStyle = "#fff"; c.fill(); }
  c.restore();
  c.textAlign = "left";
  c.fillStyle = DEEP;
  say(card.site, 60, 1285, 46, 500, 960);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("no image"))), "image/png"));
}

/** The phone's own share sheet where it takes pictures; a download everywhere else. */
export async function sendCard(blob: Blob, text: string, url: string): Promise<void> {
  const file = new File([blob], "phuket-bus.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: `${text} ${url}` }); } catch (e) { if ((e as Error).name !== "AbortError") throw e; }
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
