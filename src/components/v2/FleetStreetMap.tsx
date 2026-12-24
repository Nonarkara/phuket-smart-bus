/** The street map behind the drawing on /fleet: street names, and room to pull the town apart. */
import { useEffect, useRef } from "react";
import L from "leaflet";
import { attachBasemap } from "../../lib/basemap";
import { CORRIDOR_BOUNDS, CORRIDOR_LANDMARKS, LINES, STATE_WORD, type Row } from "./fleetRows";
import "./fleetStreetMap.css";

function busIcon(r: Row, focus: boolean): L.DivIcon {
  const cls = `fc-mapbus fc-mapbus--${r.state}${focus ? " is-focus" : ""}`;
  const html = r.state === "driving"
    ? `<span class="fc-mapbus__arrow" style="transform: rotate(${Math.round(r.bus.heading)}deg)"></span>`
    : `<span class="fc-mapbus__dot"></span>`;
  const label = focus ? `<span class="fc-mapbus__label">${r.bus.plate}</span>` : "";
  return L.divIcon({ className: cls, html: html + label, iconSize: [0, 0], iconAnchor: [0, 0] }); // sized in em by CSS, centred there
}

export function FleetStreetMap({ rows, focus, onFocus }: { rows: Row[]; focus: string | null; onFocus: (p: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, {
      center: [7.93, 98.33],
      zoom: 11,
      zoomSnap: 0.1,
      zoomDelta: 0.25,
      minZoom: 9,
      maxZoom: 18,
      worldCopyJump: false,
      attributionControl: true,
    });
    attachBasemap(m);
    for (const line of LINES) {
      L.polyline(line.poly.map((p) => [p[0]!, p[1]!] as [number, number]), { className: "fc-route", weight: 3, interactive: false }).addTo(m);
    }
    for (const lm of CORRIDOR_LANDMARKS) {
      L.marker([lm.lat, lm.lng], {
        interactive: false,
        icon: L.divIcon({
          className: `fc-landmark-pin fc-landmark-pin--${lm.role}`,
          html: `<span>${lm.name}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(m);
    }
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // Leaflet measures its box once; the layout settles after. Re-measure on every resize
    // or the tiles only fill the first size (the black half-map).
    // Open on the whole island, and keep it framed as the map settles to full height —
    // until someone pans or scrolls the map themselves.
    let touched = false;
    m.on("dragstart", () => { touched = true; });
    el.current.addEventListener("wheel", () => { touched = true; }, { passive: true });
    const frame = () => { m.invalidateSize(); if (!touched) m.fitBounds(CORRIDOR_BOUNDS, { paddingTopLeft: [16, 44], paddingBottomRight: [16, 28] }); };
    frame();
    const ro = new ResizeObserver(frame);
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    const shown = rows.filter((r) => r.state !== "off"); // a days-old parked position isn't news
    for (const r of shown) {
      L.marker([r.bus.lat, r.bus.lng], { icon: busIcon(r, focus === r.bus.plate), keyboard: false, zIndexOffset: focus === r.bus.plate ? 1000 : 0 })
        .bindTooltip(`${r.bus.plate} · ${STATE_WORD[r.state]}${r.near ? ` · near ${r.near}` : ""}`, { direction: "top", offset: [0, -10] })
        .on("click", () => onFocus(r.bus.plate))
        .addTo(g);
    }
  }, [rows, focus, onFocus]);

  useEffect(() => {
    const r = rows.find((x) => x.bus.plate === focus);
    if (r && map.current) map.current.setView([r.bus.lat, r.bus.lng], Math.max(map.current.getZoom(), 14));
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fc-mapwrap">
      <div ref={el} className="fc-map" role="application" aria-label="Map of the fleet" />
      <div className="fc-legend" aria-hidden>
        <span><i className="fc-legend__arrow" /> driving</span>
        <span><i className="fc-legend__dot" /> standing</span>
        <span><i className="fc-legend__dot fc-legend__dot--late" /> late signal</span>
        <span><i className="fc-legend__dot fc-legend__dot--quiet" /> no signal</span>
      </div>
    </div>
  );
}
