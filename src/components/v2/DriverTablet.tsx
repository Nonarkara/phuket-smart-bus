/**
 * The driver's screen (/driver/[plate]): the next stop, the minutes to it, and
 * the road ahead. It shows a simulated bus on the published timetable. No
 * lateness and no passenger count: nothing measures either for this bus.
 */
import { useEffect, useRef, useState } from "react";
import { getVehicleDetail, getVehiclesNow, type DriverStopRow } from "../../engine/fleetSimulator";
import { simClock } from "../../engine/simulation";
import { appPath } from "../../lib/paths";
import { BusShape } from "../passenger/IslandMap";
import { ems } from "../passenger/view";
import "@fontsource/kanit/latin-400.css";
import "@fontsource/kanit/latin-500.css";
import "@fontsource/kanit/latin-600.css";
import "@fontsource/kanit/thai-400.css";
import "@fontsource/kanit/thai-600.css";
import "./sea.css";
import "./systems.css";
import "./driverTablet.css";

/** Stops a driver names first when there is no room for all of them. */
const KNOWN = /^(Phuket Airport|Laguna|Surin Beach|Kamala|Patong|Bangla|Karon Circle|Kata|Rawai Beach|Phuket Bus Terminal|Big C|Old Town)/;

const simulatedBuses = () => getVehiclesNow().filter(
  (v) => !v.vehicleId.startsWith("ferry-") && !v.vehicleId.startsWith("orange-") && v.polylineMeters != null
);
const roadLeft = (plate: string) => getVehicleDetail(plate)?.stops.filter((s) => !s.passed).length ?? 0;

type Ahead = { stop: DriverStopRow; min: number; at: number };

/** The stops ahead that fit, spaced by their minutes. The next one and the last one always stay. */
export function stopsAhead(stops: readonly DriverStopRow[], length: number, half: (s: DriverStopRow) => number): Ahead[] {
  const left = stops.filter((s) => !s.passed && s.etaMinutes != null);
  const last = left.at(-1);
  if (!last) return [];
  const end = Math.max(1, last.etaMinutes!);
  const place = (stop: DriverStopRow): Ahead => ({ stop, min: stop.etaMinutes!, at: (stop.etaMinutes! / end) * length });
  const kept = [place(left[0]!)];
  if (left.length > 1) kept.push(place(last));
  // The next stop is named in full above the road, so its mark needs less room.
  const room = (a: Ahead) => (a.stop === left[0] ? 16 : half(a.stop));
  for (const known of [true, false]) for (const s of left.slice(1, -1)) {
    if (KNOWN.test(s.name.en) !== known || kept.some((k) => k.stop === s)) continue;
    const p = place(s);
    if (kept.every((k) => Math.abs(k.at - p.at) >= room(k) + room(p) + 14)) kept.push(p);
  }
  return kept.sort((a, b) => a.at - b.at);
}

function Road({ stops, w, h, tall }: { stops: readonly DriverStopRow[]; w: number; h: number; tall: boolean }) {
  const start = 74;
  const length = (tall ? h - 20 : w - 70) - start;
  const ahead = stopsAhead(stops, length, (s) => (tall ? 15 : ems(s.name.en.trim()) * 11.5));
  const to = start + length;
  return (
    <svg className="dt-road" width={w} height={h} role="img" aria-label={`The stops ahead: ${ahead.map((a) => `${a.stop.name.en.trim()}, ${a.min} min`).join("; ")}`}>
      <path className="dt-line" d={tall ? `M24 30V${to}` : `M30 34H${to}`} />
      <g transform={tall ? "translate(24 26)" : "translate(28 34)"}><BusShape moving scale={tall ? 2 : 2.6} turn={tall ? 90 : 0} /></g>
      {ahead.map(({ stop, min, at }, i) => {
        const p = start + at;
        const name = stop.name.en.trim();
        return tall ? (
          <g key={stop.stopId}><circle className="dt-stop" cx="24" cy={p} r={i ? 8 : 11} /><text x="54" y={p + 7}>{name}</text><text className="is-min" x={w - 4} y={p + 7} textAnchor="end">{min} min</text></g>
        ) : (
          <g key={stop.stopId}><circle className="dt-stop" cx={p} cy="34" r={i ? 9 : 13} />{i > 0 && <><text x={Math.min(p, w - ems(name) * 11)} y="82" textAnchor="middle">{name}</text><text className="is-min" x={Math.min(p, w - ems(name) * 11)} y="112" textAnchor="middle">{min} min</text></>}</g>
        );
      })}
    </svg>
  );
}

function useScreen() {
  const el = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    if (!el.current) return;
    const read = () => el.current && setBox({ w: el.current.clientWidth, h: el.current.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);
  // Drawn for a 1280 by 760 tablet, or a 390-wide phone, and scaled to the screen.
  const tall = box.w < 900 || box.w < box.h;
  const zoom = Math.max(1, tall ? box.w / 600 : Math.min(box.w / 1280, box.h / 760));
  return { el, tall, zoom, w: Math.floor(box.w / zoom), h: Math.floor(box.h / zoom) };
}

export function DriverTablet({ plate: asked }: { plate: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  // With no plate in the address, follow the bus with the most road ahead of it until its trip ends.
  const picked = useRef("");
  if (!asked && !roadLeft(picked.current)) {
    picked.current = simulatedBuses().map((v) => v.licensePlate).sort((a, b) => roadLeft(b) - roadLeft(a))[0] ?? "";
  }
  const plate = asked || picked.current;
  const detail = getVehicleDetail(plate);
  const { el, tall, zoom, w, h } = useScreen();
  const pad = tall ? 20 : 48;

  const body = () => {
    if (!detail) {
      const others = simulatedBuses().slice(0, 6).map((v) => v.licensePlate);
      return (
        <main className="dt-none">
          <h1>{plate ? <>Bus <span lang="th">{plate}</span> is not running in the simulation</> : "No simulated bus is running now"}</h1>
          <p>This screen shows a simulated bus on the published timetable. It says nothing about where a real bus is.</p>
          {others.length > 0 && <><h2>Simulated buses running now</h2><ul>{others.map((p) => <li key={p}><a href={appPath(`/driver/${encodeURIComponent(p)}`)} lang="th">{p}</a></li>)}</ul></>}
          <p><a href={appPath("/fleet")}>See the real buses</a></p>
        </main>
      );
    }
    const next = detail.stops[detail.nextStopIdx];
    const last = detail.stops.at(-1)!;
    const name = (next ?? last).name;
    const size = Math.min(tall ? 60 : 118, (w - pad * 2 - (tall ? 0 : 330)) / Math.max(1, ems(name.en.trim())));
    return (
      <>
        <header className="dt-top">
          <p><b lang="th">{detail.vehicle.licensePlate.replace(/\s*ภูเก็ต$/, "")}</b> to {last.name.en.trim()}</p>
          <p className="dt-label">Simulated bus, not a real one</p>
          <p><b>{simClock()}</b></p>
        </header>
        <main className="dt-next">
          <div>
            <p className="dt-small">{next ? "Next stop" : "End of the trip"}</p>
            <h1 style={{ fontSize: size }}>{name.en.trim()}</h1>
            <p className="dt-thai" lang="th">{name.th.trim()}</p>
          </div>
          {next && <p className="dt-min">{detail.etaToNextStopMin ? <><span>{detail.etaToNextStopMin}</span> min</> : <>now</>}</p>}
        </main>
        {next && <Road stops={detail.stops} w={w - pad * 2} h={tall ? Math.max(300, Math.min(520, h - 430)) : 124} tall={tall} />}
      </>
    );
  };

  return (
    <div className={`sea is-sim dt ${tall ? "is-tall" : "is-wide"}`} ref={el}>
      <div className="dt-page" style={{ zoom, minHeight: h, padding: `${tall ? 14 : 30}px ${pad}px` }}>{body()}</div>
    </div>
  );
}
