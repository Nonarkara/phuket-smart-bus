import { useEffect } from "react";
import { appPath } from "../../lib/paths";
import "./systems.css";

/** /ops, the real day: what the buses did, and an estimate of who was missed. */
export type OpsPlace = "now" | "dispatch" | "buses" | "trips";
/** /opsim, the what-if: a modelled day, and what changing it would do and cost. */
export type SimPlace = "fleet" | "case" | "replay" | "day" | "money" | "roads" | "seat";
export type Place = OpsPlace | SimPlace;

const OPS: [OpsPlace, string, string][] = [
  ["now", "Now", "/ops"],
  ["dispatch", "Dispatch", "/ops/dispatch"],
  ["buses", "Buses", "/fleet"],
  ["trips", "Research", "/research"],
];
const SIM: [SimPlace, string, string][] = [
  ["fleet", "Add buses", "/opsim"],
  ["case", "The case", "/opsim/case"],
  ["replay", "Run a day", "/opsim/replay"],
  ["day", "Hour by hour", "/opsim/day"],
  ["money", "One trip", "/roi"],
  ["roads", "Road safety", "/governor"],
  ["seat", "Driver's seat", "/opsim/drive"],
];

export const isSim = (place: Place) => SIM.some(([id]) => id === place);
/** The name at the top left. It is the first word on which system this is. */
export const systemName = (place: Place) => (isSim(place) ? "Smart Bus Simulator" : "Phuket Smart Bus");
export const systemHome = (place: Place) => appPath(isSim(place) ? "/opsim" : "/ops");

/** The places of this system, then the one door to the other, painted in the other's colour. */
export function MainNav({ current, className }: { current: Place; className?: string }) {
  const sim = isSim(current);
  useEffect(() => {
    document.title = `${[...OPS, ...SIM].find(([id]) => id === current)![1]} · ${systemName(current)}`;
  }, [current]);
  return (
    <nav className={`now-nav ${className ?? ""}`} aria-label="Main">
      {(sim ? SIM : OPS).map(([id, label, href]) => (
        <a key={id} href={appPath(href)} aria-current={id === current ? "page" : undefined}>{label}</a>
      ))}
      <a className="now-nav__door" href={appPath(sim ? "/ops" : "/opsim")}>{sim ? "Live buses" : "Simulator"}</a>
    </nav>
  );
}
