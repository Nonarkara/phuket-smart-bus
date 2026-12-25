/**
 * The two pictures of /opsim/case. Every bus that is out in one minute of
 * the day, on the two direct roads; and the day itself: who comes out of the
 * airport when, against the hours a Smart Bus runs, over the buses out at once.
 * A third, AnswerChart, sets the riders a gap between buses may bring against
 * the riders it needs.
 */
import { useMemo } from "react";
import { busRuns, clockOf, DAY, FIRST_BUS, LAST_BUS, minuteOf, NO_DATA_HOURS, PLACES, ROAD, whereIs, type Everyone, type Place } from "../../engine/everyone";
import { BusShape, roadPath, Terrain } from "../passenger/IslandMap";
import { ems, matrixOf, toKm, toPage, type View } from "../passenger/view";
import type { Versus } from "../../engine/electric";
import { SOUTH_KM } from "./NowDrawing";
import { LAND } from "./NowDrawing";
import { onRoad, trackOf } from "./OpsimDrawing";

export const PLACE_NAMES: Record<Place, string> = { patong: "Patong", oldtown: "Old Town" };
const PATHS = PLACES.map((p) => [p, roadPath(ROAD[p])] as const);
const TRACKS = { patong: trackOf(ROAD.patong.poly), oldtown: trackOf(ROAD.oldtown.poly) };
const END = { patong: ROAD.patong.poly.at(-1)!, oldtown: ROAD.oldtown.poly.at(-1)! };

export const hhmm = (clock: number) => `${String(Math.floor(clock / 60) % 24).padStart(2, "0")}:${String(Math.floor(clock % 60)).padStart(2, "0")}`;
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");

/** The island is 13 km across at these roads; the south past the two places is left to run off the page. */
const ACROSS_KM = 14.6;
export function EveryoneIsland({ day, minute, width, height, left, right, tall }: { day: Everyone; minute: number; width: number; height: number; left: number; right: number; tall: boolean }) {
  const view = useMemo<View>(() => {
    if (tall) { const k = width / 21; return { turned: false, k, ox: width / 2 - 6 * k, oy: 34 }; }
    const k = Math.min((width - left - right) / SOUTH_KM, height / ACROSS_KM);
    return { turned: true, k, ox: left + (width - left - right - k * SOUTH_KM) / 2, oy: height - 1.2 * k };
  }, [width, height, left, right, tall]);
  const m = matrixOf(view);
  const out = day.trips.flatMap((t, i) => {
    const at = whereIs(t, minute);
    return at ? [{ key: i, south: at.south, ...onRoad(view, at.share, TRACKS[t.place]) }] : [];
  });
  const names = PLACES.map((p) => {
    const at = toPage(view, toKm(END[p][0]!, END[p][1]!));
    const going = Math.round((day.riders * (p === "patong" ? day.choices.patong : 1 - day.choices.patong)) / 100) * 100;
    // On a phone the Old Town is close to the edge of the page.
    return { p, ...at, edge: tall && p === "oldtown", words: `${n0(going)} a day` };
  });
  const airport = toPage(view, toKm(ROAD.patong.poly[0]![0]!, ROAD.patong.poly[0]![1]!));
  return (
    <svg className="sd os-road" width={width} height={height} role="img" aria-label={`${out.length} buses out at ${hhmm(clockOf(minute))}, by estimate, on the roads from the airport to Patong and to the Old Town.`}>
      <Terrain matrix={m} land={LAND} />
      <g transform={m}>{PATHS.map(([p, d]) => <path key={p} d={d} className="sd-road is-casing" />)}{PATHS.map(([p, d]) => <path key={p} d={d} className="sd-road" />)}</g>
      {out.map((b) => <g key={b.key} className={b.south ? "is-picked" : ""} transform={`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)})`}><BusShape moving turn={b.south ? b.turn : b.turn + 180} scale={tall ? 0.62 : 0.85} /></g>)}
      <circle className="sd-stop" cx={airport.x} cy={airport.y} r="6" />
      <text className="sd-place" x={airport.x + (tall ? 0 : -14)} y={airport.y - (tall ? 14 : -6)} textAnchor={tall ? "middle" : "end"}>Airport</text>
      {names.map((n) => (
        <g key={n.p}>
          <circle className="sd-stop" cx={n.x} cy={n.y} r="6" />
          <text className="sd-place" x={n.edge ? width - 20 : n.x + 14} textAnchor={n.edge ? "end" : "start"} y={n.y + (tall ? 24 : 0)}>{PLACE_NAMES[n.p]}</text>
          <text x={n.edge ? width - 20 : n.x + 14} textAnchor={n.edge ? "end" : "start"} y={n.y + (tall ? 43 : 19)}>{n.words}</text>
        </g>
      ))}
    </svg>
  );
}

const STEP = 30;
export const chartSides = (width: number) => (width < 560 ? { left: 38, right: width - 4 } : { left: 58, right: width - 12 });

export function EveryoneDay({ day, arriving, minute, width, height, onPick }: { day: Everyone; arriving: number[]; minute: number; width: number; height: number; onPick: (minute: number) => void }) {
  const narrow = width < 560;
  const { left, right } = chartSides(width);
  const x = (m: number) => left + (m / DAY) * (right - left);
  const strip = 52;
  const split = Math.round(strip + (height - strip - 30) * 0.56);
  const base = height - 26;
  const bars = Array.from({ length: DAY / STEP }, (_, i) => {
    const mins = Array.from({ length: STEP }, (_, k) => i * STEP + k);
    return { at: i * STEP, met: mins.reduce((a, m) => a + (busRuns(m) ? arriving[m]! : 0), 0), missed: mins.reduce((a, m) => a + (busRuns(m) ? 0 : arriving[m]!), 0) };
  });
  const most = Math.max(1, ...bars.map((b) => b.met + b.missed));
  const h = (n: number) => (n / most) * (split - strip - 24);
  const top = split + 34;
  const y = (n: number) => base - (n / Math.max(1, day.peak.buses)) * (base - top);
  const line = Array.from({ length: DAY / 5 + 1 }, (_, i) => `${x(i * 5).toFixed(1)} ${y(day.busy[Math.min(DAY - 1, i * 5)]!).toFixed(1)}`).join("L");
  const [s0, s1] = [x(minuteOf(FIRST_BUS)), x(minuteOf(LAST_BUS))];
  // Landing hours with no list, moved on by the half hour it takes to come out.
  const [g0, g1] = [x(minuteOf(Math.min(...NO_DATA_HOURS) * 60 + 45)), x(minuteOf((Math.max(...NO_DATA_HOURS) + 1) * 60 + 20))];
  const hours = Array.from({ length: 24 }, (_, i) => i * 60).filter((m) => (clockOf(m) / 60) % (narrow ? 6 : 3) === 0);
  const now = day.busy[minute]!;
  const word = `${now} out at ${hhmm(clockOf(minute))}`;
  const wordRight = x(minute) + ems(word) * 17 + 14 > right;
  const runs = narrow ? "Smart Bus runs" : "Smart Bus runs today";
  return (
    <svg className="sd oe-day" width={width} height={height} role="img"
      aria-label={`The average day from 03:00 to 03:00. ${n0(day.riders)} passengers come out, ${n0(day.outsideHours)} of them when no Smart Bus runs. At most ${day.peak.buses} buses are out at once, at ${hhmm(clockOf(day.peak.minute))}.`}
      onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onPick(Math.max(0, Math.min(DAY - 5, Math.round((((e.clientX - box.left) / box.width) * width - left) / (right - left) * DAY / 5) * 5))); }}>
      <rect className="sd-hit" width={width} height={height} />
      <path className="oe-runs" d={`M${s0} 30H${s1}M${s0} 23V37M${s1} 23V37`} />
      <text className="oe-runsname" x={(s0 + s1) / 2} y="18" textAnchor="middle">{runs} {hhmm(FIRST_BUS)} to {hhmm(LAST_BUS)}</text>
      {hours.map((m) => <g key={m}><path className="oe-hour" d={`M${x(m)} ${strip}V${base}`} /><text className="os-axis" x={x(m)} y={height - 6} textAnchor="middle">{hhmm(clockOf(m))}</text></g>)}
      {bars.map((b) => (
        <g key={b.at}>
          <rect className="oe-met" x={x(b.at) + 1} width={x(STEP) - x(0) - 2} y={split - h(b.met)} height={h(b.met)} />
          <rect className="oe-missed" x={x(b.at) + 1} width={x(STEP) - x(0) - 2} y={split - h(b.met) - h(b.missed)} height={h(b.missed)} />
        </g>
      ))}
      {!day.choices.filled && <g className="oe-nodata"><path d={`M${g0} ${split - 9}V${split}H${g1}V${split - 9}`} />{(narrow ? ["No flight", "data"] : ["No flight data"]).map((t, i, all) => <text key={t} x={(g0 + g1) / 2} y={split - 16 - (all.length - 1 - i) * 18} textAnchor="middle">{t}</text>)}</g>}
      <path className="oe-base" d={`M${left} ${split}H${right}`} />
      <text className="os-axis" x={left - 7} y={split - h(most) + 5} textAnchor="end">{n0(most)}</text>
      <text className="os-axis" x={left - 7} y={y(day.peak.buses) + 5} textAnchor="end">{day.peak.buses}</text>
      <path className="oe-busy" d={`M${line}L${right} ${base}L${left} ${base}Z`} />
      <path className="oe-now" d={`M${x(minute)} ${strip}V${base}`} />
      <circle className="os-crossdot" cx={x(minute)} cy={y(now)} r="6" />
      <text className="oe-nowname" x={x(minute) + (wordRight ? -10 : 10)} y={split + 22} textAnchor={wordRight ? "end" : "start"}>{word}</text>
    </svg>
  );
}

/** Three airports, by the share of passengers who came by bus or coach. */
const ELSEWHERE: [string, number][] = [["Bristol", 0.196], ["Stansted", 0.158], ["East Midlands", 0.087]];
export function AnswerChart({ rows, headway, share, width, height }: { rows: { headway: number; soon: number; later: number; pays: number | null }[]; headway: number; share: number; width: number; height: number }) {
  const left = 44;
  const right = width - 104;
  const [top, base] = [16, height - 46];
  const most = 0.25;
  const x = (min: number) => left + ((min - 5) / 25) * (right - left);
  const y = (part: number) => base - (Math.min(most, part) / most) * (base - top);
  const path = (pts: [number, number][]) => pts.map(([a, b]) => `${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join("L");
  const pays = rows.flatMap((r): [number, number][] => (r.pays === null || r.pays > 25 ? [] : [[r.headway, r.pays / 100]]));
  const band = `M${path(rows.map((r) => [r.headway, r.later]))}L${path([...rows].reverse().map((r) => [r.headway, r.soon]))}Z`;
  return (
    <figure className="oe-chart" style={{ width }}>
      <svg className="sd" width={width} height={height} role="img" aria-label={`Share of passengers by minutes between buses. ${rows.map((r) => `Every ${r.headway}: ${Math.round(r.soon * 100)} to ${Math.round(r.later * 100)}% likely, ${r.pays === null ? "never pays" : `${r.pays}% needed`}`).join(". ")}.`}>
        {[0, 5, 10, 15, 20, 25].map((n) => <g key={n}><path className="oe-hour" d={`M${left} ${y(n / 100)}H${right}`} /><text className="os-axis" x={left - 7} y={y(n / 100) + 5} textAnchor="end">{n}%</text></g>)}
        {[5, 8, 12, 15, 20, 30].map((n) => <text key={n} className="os-axis" x={x(n)} y={base + 20} textAnchor="middle">{n}</text>)}
        <text className="os-axis" x={(left + right) / 2} y={base + 40} textAnchor="middle">minutes between buses</text>
        <path className="oe-likely" d={band} />
        <path className="oe-now" d={`M${x(headway)} ${top}V${base}`} />
        {pays.length > 1 && <path className="oe-need" d={`M${path(pays)}`} />}
        {share <= most && <circle className="os-crossdot" cx={x(headway)} cy={y(share)} r="6" />}
        {ELSEWHERE.map(([name, part]) => <g key={name}><path className="oe-base" d={`M${right} ${y(part)}h8`} /><text className="os-axis" x={right + 12} y={y(part) + 5}>{name}</text></g>)}
      </svg>
      <figcaption className="os-key">
        <span><i className="is-fares" />likely to ride, first year to long run</span>
        <span><i className="is-missed" />needed to pay for the fleet</span>
        <span>At the right, airports in England by the share who come by bus. The dot is the size chosen above.</span>
      </figcaption>
    </figure>
  );
}

/** Everything spent on one bus, year by year: bought, then driven. The lines cross when the savings have paid the higher price. */
export function ElectricChart({ v, width, height }: { v: Versus; width: number; height: number }) {
  const { electric: e, diesel: d, kmPerBusYear, evenYears } = v;
  const [left, right, top, base] = [40, width - 66, 16, height - 46];
  const at = (s: typeof e, year: number) => s.price + s.perKm * kmPerBusYear * year;
  const most = Math.max(at(e, 10), at(d, 10));
  const x = (year: number) => left + (year / 10) * (right - left);
  const y = (baht: number) => base - (baht / most) * (base - top);
  const cross = evenYears ?? 10;
  const gap = (from: number, to: number) => `M${x(from)} ${y(at(d, from))}L${x(to)} ${y(at(d, to))}L${x(to)} ${y(at(e, to))}L${x(from)} ${y(at(e, from))}Z`;
  const step = most > 40e6 ? 10 : most > 16e6 ? 5 : 2;
  const marks = Array.from({ length: Math.floor(most / 1e6 / step) + 1 }, (_, i) => i * step);
  const word = `ahead after ${cross.toFixed(1)} years`;
  return (
    <figure className="oe-chart" style={{ width }}>
      <svg className="sd" width={width} height={height} role="img" aria-label={`Spent on one bus over ten years. Electric starts at ฿${(e.price / 1e6).toFixed(1)} million and reaches ${(at(e, 10) / 1e6).toFixed(0)}; diesel starts at ${(d.price / 1e6).toFixed(1)} and reaches ${(at(d, 10) / 1e6).toFixed(0)}. ${evenYears === null ? "The lines do not cross." : `They cross after ${evenYears.toFixed(1)} years.`}`}>
        {marks.map((n) => <g key={n}><path className="oe-hour" d={`M${left} ${y(n * 1e6)}H${right}`} /><text className="os-axis" x={left - 7} y={y(n * 1e6) + 5} textAnchor="end">{n}</text></g>)}
        {[0, 2, 4, 6, 8, 10].map((n) => <text key={n} className="os-axis" x={x(n)} y={base + 20} textAnchor="middle">{n}</text>)}
        <text className="os-axis" x={(left + right) / 2} y={base + 40} textAnchor="middle">years after buying</text>
        <path className="oe-dearer" d={gap(0, cross)} />
        {evenYears !== null && <path className="oe-saved" d={gap(cross, 10)} />}
        <path className="oe-need" d={`M${x(0)} ${y(at(d, 0))}L${x(10)} ${y(at(d, 10))}`} />
        <path className="oe-electric" d={`M${x(0)} ${y(at(e, 0))}L${x(10)} ${y(at(e, 10))}`} />
        <text className="os-axis" x={right + 8} y={y(at(d, 10)) + 5}>Diesel</text>
        <text className="os-axis" x={right + 8} y={y(at(e, 10)) + 5}>Electric</text>
        {evenYears !== null && <><circle className="os-crossdot" cx={x(cross)} cy={y(at(e, cross))} r="6" /><text className="oe-nowname" x={x(cross) + 12} y={y(at(e, cross)) + 26}>{word}</text></>}
      </svg>
      <figcaption className="os-key"><span>Spent on one bus so far, ฿ million, by estimate</span></figcaption>
    </figure>
  );
}
