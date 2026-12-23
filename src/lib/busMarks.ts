/** Draws real buses on a Leaflet map with the product's one marker key. */
import L from "leaflet";
import type { LiveBus } from "@shared/pksbFeed";
import { stateOf } from "../components/v2/fleetRows";
import "./busMarks.css";

/** Standing buses closer than this on screen become one numbered circle. */
const CLUSTER_PX = 26;

export type BusMarkOptions = {
  now: number;
  /** Buses that are not the reader's concern are drawn faint. */
  faint?: (plate: string) => boolean;
  /** This bus is never folded into a circle, and carries its plate. */
  selected?: string | null;
  onSelect?: (plate: string) => void;
};

/** Every bus that reported in the last 15 minutes. Clears `group` first. */
export function drawBusMarks(map: L.Map, group: L.LayerGroup, buses: readonly LiveBus[], { now, faint = () => false, selected = null, onSelect }: BusMarkOptions) {
  group.clearLayers();
  const standing: { x: number; y: number; faint: boolean; buses: LiveBus[] }[] = [];
  const mark = (at: [number, number], kind: "moving" | "standing" | "many", dim: boolean, label: string, html: string, lift = 0) =>
    L.marker(at, {
      keyboard: false,
      zIndexOffset: lift + (dim ? 0 : 1000) + (kind === "many" ? 500 : 0),
      icon: L.divIcon({ className: `bus-mark is-${kind}${dim ? " is-faint" : ""}`, html, iconSize: [0, 0] }),
    }).bindTooltip(label, { direction: "top", offset: [0, -12], className: "bus-tip" }).addTo(group);
  const one = (b: LiveBus, moving: boolean, dim: boolean) => {
    const heard = moving || stateOf(b, now) === "standing";
    const name = b.plate === selected ? `<b>${b.plate}${heard ? "" : ", last seen"}</b>` : "";
    const m = mark([b.lat, b.lng], moving ? "moving" : "standing", dim, b.plate,
      (moving ? `<i style="transform:rotate(${Math.round(b.heading)}deg)"></i>` : "<i></i>") + name, name ? 2000 : 0);
    if (onSelect) m.on("click", () => onSelect(b.plate));
  };

  for (const b of buses) {
    const s = stateOf(b, now);
    if (b.plate === selected) { one(b, s === "driving", s !== "driving" && s !== "standing"); continue; }
    if (s === "quiet" || s === "off") continue;
    if (s === "driving") { one(b, true, faint(b.plate)); continue; }
    // A late signal has no known movement, so it is drawn as the place it was last seen.
    const { x, y } = map.latLngToContainerPoint([b.lat, b.lng]);
    const near = standing.find((c) => Math.hypot(c.x - x, c.y - y) < CLUSTER_PX);
    if (near) { near.buses.push(b); near.faint &&= faint(b.plate); } else standing.push({ x, y, faint: faint(b.plate), buses: [b] });
  }
  for (const c of standing) {
    if (c.buses.length === 1) { one(c.buses[0]!, false, c.faint); continue; }
    const at: [number, number] = [c.buses[0]!.lat, c.buses[0]!.lng];
    mark(at, "many", c.faint, c.buses.map((b) => b.plate).join(", "), `<i>${c.buses.length}</i>`).on("click", () => map.setView(at, map.getZoom() + 2));
  }
}
