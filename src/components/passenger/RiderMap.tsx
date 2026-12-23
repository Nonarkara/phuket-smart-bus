/**
 * Where the real buses are, for a rider: their line in the operator's red,
 * their stop, and every bus that reported in the last 15 minutes. The marks
 * are the ones the operations map uses: an arrow is moving, a hollow square is
 * standing, a number is several standing together. Buses on other lines are faint.
 */
import { useEffect, useRef } from "react";
import L from "leaflet";
import type { LiveBus } from "@shared/pksbFeed";
import { attachBasemap } from "../../lib/basemap";
import { LINES, stateOf, type Line } from "../v2/fleetRows";
import type { Stop } from "./arrivals";
import { placeName, type RiderLang, type RiderText } from "./riderText";

const CLUSTER_PX = 26;
const OTHER_LINE = { color: "#6d6d66", weight: 3, opacity: 0.6 } as const;

export function RiderMap({ buses, onLine, line, stop, now, roaming, lang, t }: {
  buses: readonly LiveBus[];
  /** Plates placed on the rider's line. */
  onLine: ReadonlySet<string>;
  line: Line;
  stop: Stop;
  now: number;
  /** False while the map sits inside a scrolling phone page: a thumb moves the page, not the map. */
  roaming: boolean;
  lang: RiderLang;
  t: RiderText;
}) {
  const el = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const routes = useRef(new Map<string, { casing: L.Polyline; line: L.Polyline }>());
  const labels = useRef<L.LayerGroup | null>(null);
  const busLayer = useRef<L.LayerGroup | null>(null);
  const frame = useRef(() => {});

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { center: [7.93, 98.33], zoom: 11, minZoom: 8, maxZoom: 18, zoomSnap: 0.25, zoomControl: false });
    L.control.zoom({ position: "topleft" }).addTo(m);
    const lines = routes.current;
    for (const l of LINES) {
      const path = l.poly.map((p) => [p[0]!, p[1]!] as [number, number]);
      lines.set(l.routeId, {
        casing: L.polyline(path, { color: "#fff", weight: 8, opacity: 0, interactive: false }).addTo(m),
        line: L.polyline(path, { ...OTHER_LINE, interactive: false }).addTo(m),
      });
    }
    labels.current = L.layerGroup().addTo(m);
    busLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    // Growing to the full screen, or coming back, is a new frame for the same line.
    const ro = new ResizeObserver(() => { m.invalidateSize({ animate: false }); frame.current(); });
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; lines.clear(); };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !base.current) return;
    return attachBasemap(m, { host: base.current, streetClassName: "pa-street", labels: { street: t.street, satellite: t.satellite } });
  }, [t]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    for (const h of [m.dragging, m.touchZoom, m.scrollWheelZoom, m.doubleClickZoom]) roaming ? h?.enable() : h?.disable();
  }, [roaming]);

  // The rider's line and stop: highlight, name, and frame them.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    for (const [id, pair] of routes.current) {
      const mine = id === line.routeId;
      pair.casing.setStyle({ opacity: mine ? 1 : 0 });
      pair.line.setStyle(mine ? { color: "#a23a26", weight: 4, opacity: 1 } : OTHER_LINE);
      if (mine) { pair.casing.bringToFront(); pair.line.bringToFront(); }
    }
    const group = labels.current!;
    group.clearLayers();
    const name = (s: Stop, mine: boolean) => {
      L.marker([s.lat, s.lng], { keyboard: false, interactive: false, zIndexOffset: mine ? 2000 : 0, icon: L.divIcon({ className: `pa-stop${mine ? " is-mine" : ""}`, html: "<i></i>", iconSize: [0, 0] }) })
        .bindTooltip(placeName(s.name, lang, s.nameTh), { permanent: true, direction: "left", offset: [-14, 0], className: `pa-map__name${mine ? " is-mine" : ""}` })
        .addTo(group);
    };
    if (!line.loop) for (const end of [line.stops[0]!, line.stops[line.stops.length - 1]!]) if (end !== stop) name(end, false);
    name(stop, true);
    const bounds = routes.current.get(line.routeId)!.line.getBounds().extend([stop.lat, stop.lng]);
    frame.current = () => { if (m.getSize().x > 0) m.fitBounds(bounds, { paddingTopLeft: [60, 34], paddingBottomRight: [40, 34], animate: false }); };
    frame.current();
  }, [line, stop, lang]);

  useEffect(() => {
    const m = map.current;
    const g = busLayer.current;
    if (!m || !g) return;
    const draw = () => {
      g.clearLayers();
      const standing: { x: number; y: number; mine: boolean; buses: LiveBus[] }[] = [];
      const mark = (at: [number, number], kind: string, mine: boolean, label: string, html: string) =>
        L.marker(at, { keyboard: false, zIndexOffset: (mine ? 1000 : 0) + (kind === "many" ? 500 : 0), icon: L.divIcon({ className: `pa-bus is-${kind}${mine ? "" : " is-faint"}`, html, iconSize: [0, 0] }) })
          .bindTooltip(label, { direction: "top", offset: [0, -12], className: "pa-map__tip" }).addTo(g);
      for (const b of buses) {
        const s = stateOf(b, now);
        if (s === "quiet" || s === "off") continue;
        const mine = onLine.has(b.plate);
        if (s === "driving") { mark([b.lat, b.lng], "moving", mine, b.plate, `<i style="transform:rotate(${Math.round(b.heading)}deg)"></i>`); continue; }
        // A late signal has no known movement, so it is drawn as the place it was last seen.
        const { x, y } = m.latLngToContainerPoint([b.lat, b.lng]);
        const near = standing.find((c) => Math.hypot(c.x - x, c.y - y) < CLUSTER_PX);
        if (near) { near.buses.push(b); near.mine ||= mine; } else standing.push({ x, y, mine, buses: [b] });
      }
      for (const c of standing) {
        const at: [number, number] = [c.buses[0]!.lat, c.buses[0]!.lng];
        const plates = c.buses.map((b) => b.plate).join(", ");
        if (c.buses.length === 1) mark(at, "standing", c.mine, plates, "<i></i>");
        else mark(at, "many", c.mine, plates, `<i>${c.buses.length}</i>`).on("click", () => m.setView(at, m.getZoom() + 2));
      }
    };
    draw();
    m.on("zoomend", draw);
    return () => { m.off("zoomend", draw); };
  }, [buses, onLine, now]);

  return (
    <>
      <div ref={el} className="pa-map" role="application" aria-label={t.map} />
      <div ref={base} className="pa-map__base" />
    </>
  );
}
