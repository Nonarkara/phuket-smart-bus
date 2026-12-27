/**
 * The airport line against its printed timetable, from every recorded day.
 * Writes src/data/punctual.json, which /study/printed draws.
 *
 *   npm run paper:fetch -- 2026-10-02 2026-12-26    (about five minutes, about 100 MB)
 *   npx tsx scripts/build-punctual.mts paper/data/fixes 2026-10 2026-12
 *
 * The last two are the month compared with, and the month the page is about.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { analyzeDay } from "../shared/research.ts";
import { quantile } from "../shared/insights.ts";
import { AIRPORT, passedMs, printedTrip, RAWAI, runsOf, type Way } from "../shared/punctual.ts";
import south from "../src/data/timetables/airport-to-rawai.json" with { type: "json" };
import north from "../src/data/timetables/rawai-to-airport.json" with { type: "json" };

const [dir, THEN, NOW] = process.argv.slice(2);
if (!dir || !THEN || !NOW) throw new Error("usage: build-punctual.mts <folder of fixes> <month to compare with> <month>");
const LINE = "rawai-airport";
/** Fewer passes than this give no figure. */
const ENOUGH = 8;

type Stop = { id: string; name: string; lat: number; lng: number; fwd: string; rev: string; fwdLat?: number };
/** Where a stop's two sides differ, `lat` is the one towards the airport. Positions: the operator's own map. */
const STOPS: Stop[] = [
  { id: "kata", name: "Kata Palm", lat: 7.81874, lng: 98.3001, fwd: "kata-palm", rev: "kata-palm" },
  { id: "karon", name: "Karon Circle", lat: 7.84776, lng: 98.29331, fwd: "karon-circle", rev: "karon-circle" },
  { id: "patong", name: "Patong", lat: 7.89407, lng: 98.29513, fwd: "pea-patong", rev: "bangla-patong", fwdLat: 7.89108 },
  { id: "kamala", name: "Big C Kamala", lat: 7.94748, lng: 98.28051, fwd: "bigc-kamala", rev: "bigc-kamala", fwdLat: 7.94656 },
  { id: "surin", name: "Surin Beach", lat: 7.97543, lng: 98.2806, fwd: "surin-beach", rev: "surin-beach" },
  { id: "cherngtalay", name: "Cherngtalay School", lat: 7.99462, lng: 98.30728, fwd: "cherngtalay-school", rev: "cherngtalay-school" },
];
const latOf = (s: Stop, way: Way) => (way === "fwd" ? s.fwdLat ?? s.lat : s.lat);
const ENDS = { fwd: { id: "rawai", name: "Rawai Beach", ...RAWAI }, rev: { id: "airport", name: "Airport", ...AIRPORT } };

const clock = (t: string) => { const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); return m < 180 ? m + 1440 : m; };
const PRINTED = Object.fromEntries((["fwd", "rev"] as const).map((way) => {
  const tt = way === "fwd" ? south : north;
  return [way, tt.departures.map((d) => {
    const at: Record<string, number> = {};
    tt.stops.forEach((s, i) => { const t = d.times[i]; if (t) at[s.id] = clock(t); });
    return { trip: d.trip, fromEnd: d.times[0] !== null, depart: at[tt.stops[0]!.id] ?? NaN, at };
  })];
})) as Record<Way, { trip: number; fromEnd: boolean; depart: number; at: Record<string, number> }[]>;

/** Buses to the airport stand at the Bangla stop. From 130 m before it to 150 m past it, in minutes. */
const BANGLA = { before: 7.8925 - 150 / 110_570, stop: 7.89407 };
const stood: { month: string; at: number; min: number }[] = [];

type Seen = { month: string; date: string; way: Way; trip: number | null; at: Record<string, number>; end: number | null };
const seen: Seen[] = [];
const months: Record<string, { days: number; left: number; buses: number[] }> = {};
let fixes = 0, first = "", last = "";
for (const file of readdirSync(dir).sort()) {
  const date = file.slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) continue;
  const raw = readFileSync(`${dir}/${file}`);
  const rows = (file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8").trim().split("\n").slice(1).map((l) => {
    const c = l.split(",");
    return { plate: c[1]!, fixMs: Number(c[2]), lat: Number(c[3]), lng: Number(c[4]), speedKph: c[5] === "" ? null : Number(c[5]), routeId: c[9] || null, feed: c[14]! };
  });
  if (rows.length < 5000) continue; // the collector was being switched on
  first ||= date; last = date; fixes += rows.length;
  const month = date.slice(0, 7);
  const line = analyzeDay(date, rows).lines.find((l) => l.routeId === LINE)!;
  const midnight = Date.parse(`${date}T00:00:00+07:00`);
  const min = (ms: number) => (ms - midnight) / 60_000;
  const m = (months[month] ??= { days: 0, left: 0, buses: [] });
  m.days++; m.left += line.departures.filter((d) => d.dir === "fwd").length;
  m.buses.push(new Set(line.departures.map((d) => d.plate)).size);
  for (const { plate } of line.buses) {
    const own = rows.filter((r) => r.plate === plate).map((r) => ({ ms: r.fixMs, lat: r.lat, lng: r.lng })).sort((a, b) => a.ms - b.ms);
    for (const run of runsOf(own)) {
      const at: Record<string, number> = {};
      for (const s of STOPS) { const t = passedMs(run, latOf(s, run.way)); if (t !== null) at[s.id] = min(t); }
      if (run.way === "rev") {
        const a = passedMs(run, BANGLA.before), b = passedMs(run, BANGLA.stop);
        if (a !== null && b !== null) stood.push({ month, at: min(a), min: (b - a) / 60_000 });
      }
      const trips = PRINTED[run.way].filter((t) => t.fromEnd);
      seen.push({ month, date, way: run.way, trip: run.leftMs === null ? null : printedTrip(trips, min(run.leftMs))?.trip ?? null, at, end: run.reachedMs === null ? null : min(run.reachedMs) });
    }
  }
}

const r0 = (n: number | null) => (n === null ? null : Math.round(n));
const spread = (list: number[]) => (list.length < ENOUGH ? null : { n: list.length, early: r0(quantile(list, 0.1))!, mid: r0(quantile(list, 0.5))!, late: r0(quantile(list, 0.9))! });
const share = (list: number[], test: (v: number) => boolean) => Math.round((list.filter(test).length / list.length) * 100) / 100;

const ways = Object.fromEntries((["fwd", "rev"] as const).map((way) => {
  const order = way === "fwd" ? [...STOPS].reverse() : STOPS;
  const all = [...order.map((s) => ({ id: s.id, name: s.name, lat: latOf(s, way), lng: s.lng, key: s[way] })), { ...ENDS[way], key: way === "fwd" ? "rawai-beach" : "phuket-airport" }];
  const timeAt = (s: Seen, id: string) => (id === ENDS[way].id ? s.end : s.at[id] ?? null);
  const off = (month: string, stop: (typeof all)[number]) => seen.flatMap((s) => {
    if (s.way !== way || s.month !== month || s.trip === null) return [];
    const real = timeAt(s, stop.id), printed = PRINTED[way].find((t) => t.trip === s.trip)!.at[stop.key];
    return real === null || printed === undefined ? [] : [real - printed];
  });
  const stops = all.map((stop) => {
    const now = off(NOW, stop), then = off(THEN, stop);
    return {
      id: stop.id, name: stop.name, lat: stop.lat, lng: stop.lng,
      n: now.length, gone: share(now, (v) => v < 0),
      /** Come this many minutes before the printed time and nine buses in ten have not left. */
      come: Math.max(0, -Math.floor(quantile(now, 0.1)!)),
    };
  });
  // Minutes from each place to the next, by the hour the bus left the first.
  const legs = all.slice(0, -1).map((a, i) => {
    const b = all[i + 1]!;
    const took = (month: string) => seen.flatMap((s) => {
      const t0 = s.way === way && s.month === month ? timeAt(s, a.id) : null, t1 = timeAt(s, b.id);
      return t0 === null || t1 === null || t1 <= t0 ? [] : [{ hour: Math.floor(t0 / 60), min: t1 - t0 }];
    });
    const now = took(NOW), then = took(THEN);
    return {
      from: a.id, to: b.id,
      /** One bus in ten is this quick: the road when it is clear. */
      clear: r0(quantile([...now, ...then].map((v) => v.min), 0.1))!,
      hours: Array.from({ length: 19 }, (_, k) => k + 5).map((hour) => ({ hour, now: spread(now.filter((v) => v.hour === hour).map((v) => v.min)), then: spread(then.filter((v) => v.hour === hour).map((v) => v.min)) })).filter((h) => h.now || h.then),
    };
  });
  // From each stop to the end of the line.
  const toEnd = all.slice(0, -1).map((a) => {
    const took = (month: string) => seen.flatMap((s) => {
      const t0 = s.way === way && s.month === month ? timeAt(s, a.id) : null;
      return t0 === null || s.end === null || s.end <= t0 ? [] : [{ hour: Math.floor(t0 / 60), min: s.end - t0 }];
    });
    const now = took(NOW), then = took(THEN);
    const during = (list: typeof now, from: number) => list.filter((v) => v.hour >= from && v.hour < from + 3).map((v) => v.min);
    /** The three hours together in which the usual bus takes longest. */
    const slowFrom = Array.from({ length: 13 }, (_, k) => k + 7).reduce((a, h) => ((quantile(during(now, h), 0.5) ?? 0) > (quantile(during(now, a), 0.5) ?? 0) ? h : a), 7);
    const printed = PRINTED[way].flatMap((t) => { const x = t.at[a.key]; return x === undefined ? [] : [t.at[way === "fwd" ? "rawai-beach" : "phuket-airport"]! - x]; });
    return { from: a.id, printed: quantile(printed, 0.5)!, slow: { from: slowFrom, to: slowFrom + 3, now: spread(during(now, slowFrom))!, then: spread(during(then, slowFrom)) }, hours: Array.from({ length: 19 }, (_, k) => k + 5).map((hour) => ({ hour, now: spread(now.filter((v) => v.hour === hour).map((v) => v.min)), then: spread(then.filter((v) => v.hour === hour).map((v) => v.min)) })).filter((h) => h.now) };
  });
  return [way, { stops, legs, toEnd }];
}));

const out = {
  from: first, through: last, fixes, now: NOW, then: THEN,
  months: Object.fromEntries(Object.entries(months).map(([k, v]) => [k, { days: v.days, leftAirport: Math.round((v.left / v.days) * 10) / 10, buses: quantile(v.buses, 0.5) }])),
  bangla: { all: spread(stood.filter((s) => s.month === NOW).map((s) => s.min))!, slow: spread(stood.filter((s) => s.month === NOW && s.at >= 15.5 * 60 && s.at < 18 * 60).map((s) => s.min))! },
  ways,
};
writeFileSync("src/data/punctual.json", `${JSON.stringify(out)}\n`);
console.log(first, last, fixes, out.months, out.bangla);
for (const way of ["fwd", "rev"] as const) {
  const w = (ways as Record<string, any>)[way];
  for (const s of w.stops) console.log(way, s.id, "n", s.n, "gone before printed", s.gone, "come", s.come);
  for (const l of w.legs) console.log(way, l.from, ">", l.to, "clear", l.clear, l.hours.map((h: any) => `${h.hour}:${h.then?.mid ?? "-"}/${h.now?.mid ?? "-"}/${h.now?.late ?? "-"}`).join(" "));
  for (const l of w.toEnd) console.log(way, "toEnd", l.from, l.printed, JSON.stringify(l.slow), l.hours.map((h: any) => `${h.hour}:${h.then?.mid ?? "-"}/${h.now.mid}/${h.now.late}(${h.now.n})`).join(" "));
}
