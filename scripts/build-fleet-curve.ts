/**
 * Rebuild src/data/fleetCurve.json: riders carried with 0 to 40 added buses, at
 * eight strengths of demand, averaged over every usable recorded day and then
 * over the seven weekdays.
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/build-fleet-curve.ts [period.json]
 *
 * With no file it reads the public record. Takes about three minutes.
 *
 * It runs twice, side by side: on the flight list as it is, and on the list with
 * its empty hours filled from the hours on either side. The filled one is a test
 * of how much the holes matter, never a source of flights for any other screen.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { leavings, type SlimDay } from "@shared/insights";
import { dayCurve, type DayCurve, type DaySupply } from "../src/engine/fleetCurve";
import { partitionDutyChains, TURNAROUND_MIN } from "../src/engine/demandSupplyEngine";
import { getPublishedAirportDepartures, getPublishedAirportboundTrips } from "../src/engine/fleetSimulator";
import { BASE_OPS_FLIGHTS, flightDataGapHours, getOpsFlightScheduleFor } from "../src/engine/opsFlightSchedule";
import { recordedDaysOf } from "../src/engine/planBasis";
import { AIRPORT_PUBLISHED } from "../src/engine/publishedRunning";

const MAX_ADDED = 40;
/** 1 is the airport's average day, as the engine scales it. */
const SCALES = [0.2, 0.35, 0.5, 0.7, 1, 1.4, 2, 2.8];
const FILLED = process.argv.includes("--filled");
const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
const period = file
  ? JSON.parse(readFileSync(file, "utf8"))
  : await fetch("https://bus.nonarkara.org/api/research/period").then((r) => r.json());
const days = period.days as SlimDay[];
const twin = FILLED ? null : promisify(execFile)(process.execPath, [...process.execArgv, ...process.argv.slice(1), "--filled"], { maxBuffer: 1e8 });
if (FILLED) fillGaps();

/** Each empty hour gets the average of the nearest hours with flights, copied from their own flights. */
function fillGaps() {
  const gaps = flightDataGapHours();
  for (const type of ["arr", "dep"] as const) {
    const inHour = (h: number) => BASE_OPS_FLIGHTS.filter((f) => f.type === type && f.mode === "flight" && Math.floor(f.schedMin / 60) === h);
    const extra = gaps[type].flatMap((h) => {
      let [a, b] = [h, h];
      while (gaps[type].includes(a)) a--;
      while (gaps[type].includes(b)) b++;
      const [before, after] = [inHour(a), inHour(b)];
      const pool = [...before, ...after];
      const count = Math.round(pool.length / 2);
      return Array.from({ length: count }, (_, k) => {
        const f = pool[Math.floor((k * pool.length) / count)]!;
        return { ...f, id: `${f.id}-fill${h}-${k}`, schedMin: h * 60 + Math.floor((k * 60) / count) };
      });
    });
    BASE_OPS_FLIGHTS.push(...extra);
  }
  BASE_OPS_FLIGHTS.sort((x, y) => x.schedMin - y.schedMin);
}
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const mean = (rows: number[][]) => rows[0]!.map((_, i) => rows.reduce((a, r) => a + r[i]!, 0) / rows.length);
const used: string[] = [];
let passengers = 0;
const weeks = { recorded: SCALES.map(() => [] as DayCurve[]), timetable: SCALES.map(() => [] as DayCurve[]) };
const timetable: DaySupply = { southbound: getPublishedAirportDepartures(), northbound: getPublishedAirportboundTrips(), medianTripMin: AIRPORT_PUBLISHED.rev };
for (let dow = 0; dow < 7; dow++) {
  passengers += getOpsFlightScheduleFor(dow).filter((f) => f.mode === "flight").reduce((a, f) => a + f.pax, 0) / 7;
  const mine = recordedDaysOf(days, dow, today).filter((r) => r.used);
  if (mine.length < 3) throw new Error(`Only ${mine.length} usable recorded days for weekday ${dow}`);
  used.push(...mine.map((r) => r.date));
  SCALES.forEach((scale, i) => {
    const curves = mine.map((r) => dayCurve(dow, r.supply!, scale, MAX_ADDED));
    weeks.timetable[i]!.push(dayCurve(dow, timetable, scale, MAX_ADDED));
    weeks.recorded[i]!.push({ riders: mean(curves.map((c) => c.riders)), fromAirport: mean(curves.map((c) => c.fromAirport)), waitMin: mean(curves.map((c) => c.waitMin)), gapMin: mean(curves.map((c) => c.gapMin)) });
  });
  console.error(`${FILLED ? "filled" : "listed"} weekday ${dow}: ${mine.length} days`);
}
used.sort();
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const airport = days.filter((d) => used.includes(d.date)).map((d) => d.lines.find((l) => l.routeId === "rawai-airport")!);
const line = airport.map((l) => l.trips);
/** Trips under way at the same moment, each with its 20-minute turnaround. */
const mostAtOnce = (trips: (typeof line)[number]) => {
  const steps = trips.flatMap((t) => [[t.departMs, 1], [t.arriveMs + TURNAROUND_MIN * 60_000, -1]] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let now = 0;
  return steps.reduce((most, [, change]) => Math.max(most, (now += change)), 0);
};
const round = (xs: number[]) => xs.map((x) => Math.round(x * 10) / 10);
const typical = (c: DayCurve[]) => ({ riders: round(mean(c.map((x) => x.riders))), fromAirport: round(mean(c.map((x) => x.fromAirport))), waitMin: round(mean(c.map((x) => x.waitMin))), gapMin: round(mean(c.map((x) => x.gapMin))) });
const out = {
  built: today,
  record: { from: used[0], to: used.at(-1), days: used.length },
  /** On a middling recorded day: the most buses driving or turning round at once, the different buses that finished a trip, the buses that left the airport, and the buses that came in to it. */
  today: { atOnce: median(line.map(mostAtOnce)), buses: median(line.map((t) => new Set(t.map((x) => x.plate)).size)), southbound: median(airport.map((l) => leavings(l, "fwd").length)), northbound: median(airport.map((l) => (l.reached ?? l.trips.filter((x) => x.dir === "rev")).length)) },
  /** The published timetable: the buses it needs on the road, and its departures. */
  published: { buses: partitionDutyChains(timetable.southbound).length, southbound: timetable.southbound.length, northbound: timetable.northbound.length },
  /** Passengers a day, both ways, in the flights the demand model runs on. */
  modelPassengersPerDay: Math.round(passengers),
  scales: SCALES,
  /** The service the buses are added to: the departures the trackers recorded (a floor), and the published timetable run in full. */
  curves: { recorded: weeks.recorded.map(typical), timetable: weeks.timetable.map(typical) },
};
if (FILLED) {
  process.stdout.write(JSON.stringify({ modelPassengersPerDay: out.modelPassengersPerDay, curves: out.curves }), () => process.exit(0));
  await new Promise(() => {});
}
const filled = JSON.parse((await twin!).stdout);
writeFileSync(new URL("../src/data/fleetCurve.json", import.meta.url), JSON.stringify({ ...out, filled }) + "\n");
console.log(out.record, out.today, out.published, out.modelPassengersPerDay, filled.modelPassengersPerDay);
for (const [name, curves] of Object.entries(out.curves)) for (const [i, c] of curves.entries()) console.log(name, SCALES[i], c.riders.join(" "));
