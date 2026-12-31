/**
 * The dispatch rule tried on every recorded day. Writes src/data/dispatch.json,
 * which /ops/dispatch draws.
 *
 *   for each day: curl "https://bus.nonarkara.org/api/research/day?date=YYYY-MM-DD" -o <folder>/YYYY-MM-DD.json
 *   npx tsx --tsconfig tsconfig.app.json scripts/build-dispatch.mts <folder>
 *
 * The first LEARN days only teach the usual road times. TUNED_FROM on is the
 * month the rule was written on; the days before it were never looked at.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { busNow, departuresOf, MIN_GAP, REST_CHOICES, visitsOf, type End } from "../shared/dispatch.ts";
import { serviceDayWindow, serviceMinute, type ResearchDay } from "../shared/research.ts";
import { asDriven, HOLD_MIN, long, quantile, recordedDay, replay, turnUp, usualRoad, waitsOf, LONG } from "../src/engine/dispatchReplay.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: build-dispatch.mts <folder of recorded days>");
const LEARN = 14, WINDOW = 28, TUNED_FROM = "2026-12-01", THIN = 30;
const ENDS = ["A", "R"] as const;
const r1 = (v: number) => Math.round(v * 10) / 10;

const raw = readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().map((f) => {
  const day = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as ResearchDay;
  const line = day.lines.find((l) => l.routeId === "rawai-airport")!;
  const start = serviceDayWindow(day.date)![0];
  const recorded = line.departures.map((d) => ({ plate: d.plate, end: (d.dir === "fwd" ? "A" : "R") as End, at: serviceMinute(d.departMs, start) }));
  return { date: day.date, km: line.lengthM / 1000, buses: line.buses, recorded };
});
const days = raw.map((d) => recordedDay(d.date, d.km, d.buses, d.recorded));
const runsIn = (i: number) => days[i]!.buses.reduce((n, b) => n + b.legs.length, 0);
/** A day the trackers hardly recorded teaches nothing. */
const thin = days.filter((_, i) => runsIn(i) < THIN).map((d) => d.date);
const used = days.map((d, i) => ({ d, i })).filter(({ d, i }) => i >= LEARN && !thin.includes(d.date));

const tried = used.map(({ d, i }) => {
  const usual = usualRoad(days.slice(Math.max(0, i - WINDOW), i));
  const was = asDriven(d);
  const by = Object.fromEntries(REST_CHOICES.map((rest) => [rest, replay(d, usual, rest)]));
  const runs = (x: { A: number[]; R: number[] }) => x.A.length + x.R.length;
  for (const rest of REST_CHOICES) if (runs(by[rest]!) !== runs(was)) throw new Error(`${d.date}: ${runs(by[rest]!)} runs with the rule, ${runs(was)} as driven`);
  return { date: d.date, was, by };
});

type Tried = (typeof tried)[number];
const sum = (set: Tried[], pick: (t: Tried) => { A: number[]; R: number[] }) => Object.fromEntries(ENDS.map((end) => {
  const w = set.map((t) => waitsOf(pick(t)[end], t.was[end][0]!, t.was[end].at(-1)!));
  return [end, { long: r1(w.reduce((n, x) => n + long(x), 0) / w.length), longest: Math.round(quantile(w.map((x) => Math.max(...x)), 0.5)!), turnUp: r1(w.reduce((n, x) => n + turnUp(x), 0) / w.length) }];
}));
const count = (t: Tried, x: { A: number[]; R: number[] }) => ENDS.reduce((n, end) => n + long(waitsOf(x[end], t.was[end][0]!, t.was[end].at(-1)!)), 0);
const describe = (set: Tried[]) => ({
  days: set.length, was: sum(set, (t) => t.was), rest: Object.fromEntries(REST_CHOICES.map((rest) => {
    const diff = set.map((t) => count(t, t.by[rest]!) - count(t, t.was));
    return [rest, { ...sum(set, (t) => t.by[rest]!), fewer: diff.filter((x) => x < 0).length, same: diff.filter((x) => x === 0).length, more: diff.filter((x) => x > 0).length }];
  })),
});

// What the record says without any rule: how long buses stand, and whether one was there in a long wait.
const stands: Record<End, number[]> = { A: [], R: [] };
const waits: Record<End, { long: number; there: number }> = { A: { long: 0, there: 0 }, R: { long: 0, there: 0 } };
for (const { i } of used) {
  const { km, buses, recorded } = raw[i]!;
  const legs = asDriven(days[i]!);
  const stays = buses.flatMap((b) => {
    const dep = departuresOf(b.points, km, recorded.filter((r) => r.plate === b.plate));
    return visitsOf(b.points, km).visits.filter((v) => v.from > b.points[0]![0] + 20).flatMap((v) => {
      const out = dep.find((l) => l.end === v.end && l.at >= v.from);
      return out && out.at - v.from < 360 ? [{ end: v.end, from: v.from, to: out.at }] : [];
    });
  });
  for (const end of ENDS) {
    stands[end].push(...stays.filter((s) => s.end === end).map((s) => s.to - s.from));
    legs[end].slice(1).forEach((to, n) => {
      const from = legs[end][n]!;
      if (to - from <= LONG) return;
      waits[end].long++;
      // Ready by the middle of the wait after the shortest rest, and still standing then.
      if (stays.some((s) => s.end === end && s.from + REST_CHOICES[0] <= (from + to) / 2 && s.to >= to - 0.1)) waits[end].there++;
    });
  }
}

// How well the live reading works: cut each day short at every half hour and ask it.
let asked = 0, right = 0;
const miss: { lead: number; min: number }[] = [];
for (const { d, i } of used.slice(-28)) {
  const { km, buses, recorded } = raw[i]!;
  const usual = usualRoad(days.slice(Math.max(0, i - WINDOW), i));
  for (const b of buses) {
    const { visits } = visitsOf(b.points, km);
    const dep = departuresOf(b.points, km, recorded.filter((r) => r.plate === b.plate));
    for (let now = 420; now < 1380; now += 30) {
      const seen = b.points.filter(([m]) => m <= now);
      const says = busNow(b.plate, seen, km, now, usual);
      if (!says || says.state === "silent") continue;
      const stay = visits.find((v, n) => v.from <= now && now <= (dep.find((l) => l.end === v.end && l.at >= v.from)?.at ?? visits[n + 1]?.from ?? v.to));
      const next = visits.find((v) => v.from > now);
      if (!stay && !next) continue;
      asked++;
      const truth = stay ? { state: "here", end: stay.end } : { state: "coming", end: next!.end };
      if (says.state === truth.state && says.end === truth.end) right++;
      if (says.state === "coming" && !stay && next!.end === says.end) miss.push({ lead: next!.from - now, min: Math.abs(says.arrives - next!.from) });
    }
  }
  void d;
}
const off = (lo: number, hi: number, q: number) => Math.round(quantile(miss.filter((m) => m.lead >= lo && m.lead < hi).map((m) => m.min), q)!);

const early = tried.filter((t) => t.date < TUNED_FROM);
const out = {
  from: used[0]!.d.date, through: used.at(-1)!.d.date, thin: thin.filter((t) => t >= days[LEARN]!.date), minGap: MIN_GAP, holdMin: HOLD_MIN,
  all: describe(tried), unseen: { through: early.at(-1)!.date, ...describe(early) }, tuned: { from: TUNED_FROM, ...describe(tried.filter((t) => t.date >= TUNED_FROM)) },
  stands: Object.fromEntries(ENDS.map((e) => [e, { n: stands[e].length, usual: Math.round(quantile(stands[e], 0.5)!), ...waits[e] }])),
  reading: { asked, right, offHour: { usual: off(30, 90, 0.5), tenth: off(30, 90, 0.9) }, offTwo: { usual: off(90, 150, 0.5), tenth: off(90, 150, 0.9) } },
  days: tried.map((t) => ({ date: t.date, was: { A: t.was.A.map(Math.round), R: t.was.R.map(Math.round) }, by: t.by })),
};
writeFileSync("src/data/dispatch.json", `${JSON.stringify(out)}\n`);
const { days: _, ...head } = out;
console.log(JSON.stringify(head, null, 1));
