import { usePhuketWeather } from "../../engine/weatherFeed";
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import { createPortal } from "react-dom";
import { ISLAND_BOUNDS, CORRIDOR_BOUNDS, CORRIDOR_LANDMARKS } from "./fleetRows";
import L from "leaflet";
import { attachBasemap } from "../../lib/basemap";
import { MapContainer, TileLayer, Polyline, useMap, CircleMarker, Tooltip } from "react-leaflet";
import type { LatLngTuple, OperationalRouteId } from "@shared/types";
import { getDirectionPolyline } from "../../engine/routes";
import type { SimState } from "../../engine/simulation";
import { getMapVehicles } from "../../engine/mapVehicleSnapshot";
import {
  ADSB_POLL_MS,
  fetchAdsbAroundHkt,
  buildScheduleFlightBeads,
  type AdsbAircraft,
  type ScheduleFlightBead,
} from "../../engine/adsbFlights";
import { getOpsFlightSchedule } from "../../engine/opsFlightSchedule";
import { getSimulatedMinutes } from "../../engine/fleetSimulator";
import { getEnvironmentSnapshot } from "../../engine/environmentSimulator";
import { getMaritimeOverview, PHUKET_PIERS } from "../../engine/maritimeData";
import { isLiveGpsActive, getLiveTelemetryVehicles } from "../../engine/liveGpsReceiver";

/** Imperative handle: the parent's per-frame rAF loop calls syncNow() with the
 *  vehicles it sampled for THIS frame's minute. No prop-driven tweening — the
 *  engine already snaps every bus to the road polyline, so painting each
 *  frame's exact position traces the road at any speed with zero interpolation. */
export type V2MapHandle = { syncNow: (vehicles: SimState["vehicles"]) => void };

export type MapLayerId = "buses" | "flights" | "piers" | "rain" | "incidents";

/** The two framings the wall offers, and what each one is FOR.
 *
 *  - `island` fits the whole coastline — 7.72°N to 8.155°N, the island's real
 *    48 km length. This is the default, because a wall that shows an operator a
 *    cropped island has failed at the only job a map has on a wall: show the
 *    whole place the buses live in.
 *  - `corridor` fits the strip the PKSB lines actually run, Airport to Rawai
 *    (~36 km). Tighter, and the frame to use when you want the working routes
 *    rather than the geography.
 *
 * The `center`/`zoom` here are only the pre-fit starting view; `SyncMapView`
 * calls fitBounds immediately, so the real framing is the bounds, not these. */
export type MapFrame = "corridor" | "island";

const FRAMES: Record<MapFrame, { center: [number, number]; zoom: number }> = {
  corridor: { center: [7.945, 98.335], zoom: 11 },
  island: { center: [7.9375, 98.353], zoom: 10.6 },
};

type V2LiveMapProps = {
  layers?: Partial<Record<MapLayerId, boolean>>;
  onLayersChange?: (layers: Record<MapLayerId, boolean>) => void;
  /** Called with a vehicle id on hover/click, null on leave. The parent owns
   *  the plan panel; the map only reports focus. */
  onFocusVehicle?: (id: string | null, pinned: boolean) => void;
  focusedVehicleId?: string | null;
  onOpenTelemetryModal?: () => void;
  controlsDock?: HTMLElement | null;
  /** Embedded maps own their animation loop. The operations console leaves
   * this false because its single heartbeat drives map, money and clock. */
  autonomous?: boolean;
  /** Passenger embeds keep the working corridor and buses, without the
   * operator's aircraft, pier, rain and incident controls competing for it. */
  variant?: "operations" | "passenger";
  /** Real buses on the map. The trackers send motion, not load, so the key
   * explains the outline (solid or dashed) instead of the fill. */
  live?: boolean;
};

const DEFAULT_LAYERS: Record<MapLayerId, boolean> = {
  buses: true,
  flights: true,
  piers: true,
  rain: false,
  incidents: false,
};

/**
 * GISTDA's incident tiles need a key, and the key is a BUILD-TIME value. A
 * build without one cannot render the layer at all, so the control that
 * turns it on must not be offered either: a toggle that flips a flag and
 * puts nothing on the map is a lie told with a button.
 *
 * The key is a public tile key — it is visible in every tile URL the
 * browser requests — so it is a rate-limit token, not a secret. It is also
 * a build input, which means it has to be the SAME in every build: the
 * local one in .env and the CI one in the repository secret. When they
 * differ, the two builds of the same commit are different products, and
 * scripts/verify-assets.mjs will (correctly) report the difference.
 */
const GISTDA_KEY = import.meta.env.VITE_GISTDA_API_KEY ?? "";

const FERRY_ROUTES = new Set(["rassada-phi-phi", "rassada-ao-nang", "bang-rong-koh-yao", "chalong-racha"]);
const BUS_CAP = 25;

// ---------------------------------------------------------------------------
// Vehicle instrument — a bus you can read from across the room.
//
// The marker is a small vehicle silhouette. Its FILL height is the load
// (empty = hairline outline, full = solid) — in LIVE it stays empty unless a
// passenger counter has read. A wedge marks the front, rotated
// to heading. Amber is reserved for the bus that is at the curb loading right
// now (`isBoarding`) — every other bus is ink on the dark tile, so the one
// thing that deserves the eye is the only thing that gets the accent.
// No transition on the icon: the engine repaints per frame, so paint the
// truth per frame — a CSS ease on top of that is smear, not motion.
// ---------------------------------------------------------------------------
function buildBusMarkerIcon(vehicle: SimState["vehicles"][number]) {
  if (FERRY_ROUTES.has(vehicle.route)) {
    return L.divIcon({
      className: "v2-boat-icon",
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      html: `<div class="v2-boat ${vehicle.status === "moving" ? "is-moving" : ""}" style="--heading:${vehicle.heading}deg">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 7 11H5l2.3 7h9.4l2.3-7h-2L12 2Zm-2.4 9L12 6l2.4 5H9.6Z"/></svg>
      </div>`,
    });
  }
  return L.divIcon({
    className: "v2-bus-icon",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div class="v2-bus" style="--heading:${vehicle.heading}deg;--fill:${Math.min(1, (vehicle.pax ?? 0) / BUS_CAP)}">
      <span class="v2-bus__wedge" aria-hidden="true"></span>
      <span class="v2-bus__hull"><span class="v2-bus__load"></span></span>
    </div>`
  });
}

/** Leaflet tooltips render strings as HTML; aircraft text comes from a third-party feed. */
function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function busTooltip(vehicle: SimState["vehicles"][number]) {
  const isFerry = FERRY_ROUTES.has(vehicle.route);
  if (isFerry) return `⛴ ${vehicle.plate} · Scheduled ferry`;

  const isSouthbound = vehicle.heading > 90 && vehicle.heading < 270;
  // null = a real bus whose direction the tracker doesn't give: say nothing.
  const dir = vehicle.directionLabel !== undefined
    ? vehicle.directionLabel
    : isSouthbound
      ? "Southbound to Rawai"
      : "Northbound to Airport";

  const loadText = vehicle.pax === null ? "riders not measured" : `${vehicle.pax}/${BUS_CAP} pax`;

  const motionText = vehicle.isBoarding
    ? "Boarding at curb"
    : vehicle.status === "moving"
      ? vehicle.speedKph
        ? `${Math.round(vehicle.speedKph)} km/h`
        : "Moving"
      : "Standing";

  return [`🚌 ${vehicle.plate}`, dir && esc(dir), motionText, loadText].filter(Boolean).join(" · ");
}

function syncBusMarker(marker: L.Marker, vehicle: SimState["vehicles"][number], focused: boolean) {
  marker.setLatLng([vehicle.lat, vehicle.lng]);
  marker.setTooltipContent(busTooltip(vehicle));

  const element = marker.getElement();
  if (!element) return;

  const bus = element.querySelector<HTMLElement>(".v2-bus");
  const boat = element.querySelector<HTMLElement>(".v2-boat");
  if (bus) {
    bus.classList.toggle("is-moving", vehicle.status === "moving");
    bus.classList.toggle("is-boarding", Boolean(vehicle.isBoarding));
    bus.classList.toggle("is-focused", focused);
    bus.style.setProperty("--heading", `${vehicle.heading}deg`);
    bus.style.setProperty("--fill", String(Math.min(1, (vehicle.pax ?? 0) / BUS_CAP)));
  }
  if (boat) {
    boat.classList.toggle("is-moving", vehicle.status === "moving");
    boat.style.setProperty("--heading", `${vehicle.heading}deg`);
  }
  marker.setZIndexOffset(focused ? 900 : vehicle.isBoarding ? 600 : 0);
}

// ---------------------------------------------------------------------------
// Vehicle Layer — imperative Leaflet markers, driven per frame via syncNow().
// ---------------------------------------------------------------------------
const VehicleLayer = forwardRef<
  V2MapHandle,
  { enabled: boolean; autonomous: boolean; passenger: boolean; focusedId: string | null; onFocus?: (id: string | null, pinned: boolean) => void }
>(function VehicleLayer({ enabled, autonomous, passenger, focusedId, onFocus }, ref) {
  const map = useMap();
  const markers = useRef<Map<string, L.Marker>>(new Map());
  const focusedRef = useRef<string | null>(focusedId);
  focusedRef.current = focusedId;
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;

  const syncVehicles = useCallback((vehicles: SimState["vehicles"]) => {
    if (!enabled) {
      for (const [, marker] of markers.current) map.removeLayer(marker);
      markers.current.clear();
      return;
    }
    const visibleVehicles = passenger ? vehicles.filter((vehicle) => !FERRY_ROUTES.has(vehicle.route)) : vehicles;
    const seen = new Set(visibleVehicles.map((v) => v.id));
    for (const [key, marker] of markers.current) {
      if (!seen.has(key)) {
        map.removeLayer(marker);
        markers.current.delete(key);
      }
    }
    for (const vehicle of visibleVehicles) {
      let marker = markers.current.get(vehicle.id);
      if (!marker) {
        marker = L.marker([vehicle.lat, vehicle.lng], { icon: buildBusMarkerIcon(vehicle) }).addTo(map);
        marker.bindTooltip(busTooltip(vehicle), { direction: "top", className: "v2-bus-tip" });
        if (!FERRY_ROUTES.has(vehicle.route)) {
          const id = vehicle.id;
          marker.on("mouseover", () => onFocusRef.current?.(id, false));
          marker.on("mouseout", () => onFocusRef.current?.(null, false));
          marker.on("click", () => onFocusRef.current?.(id, true));
        }
        markers.current.set(vehicle.id, marker);
      }
      syncBusMarker(marker, vehicle, focusedRef.current === vehicle.id);
    }
  }, [enabled, map, passenger]);

  useImperativeHandle(ref, () => ({
    syncNow(vehicles) {
      syncVehicles(vehicles);
    },
  }), [syncVehicles]);

  useEffect(() => {
    if (!enabled || !autonomous) return;

    let frame = 0;
    let lastPaint = -Infinity;
    let stopped = false;
    const paint = (timestamp: number) => {
      if (stopped) return;
      // 30fps is visually continuous at corridor scale and avoids asking the
      // demand engine for 60 identical snapshots on slower travel laptops.
      if (timestamp - lastPaint >= 33) {
        const minute = getSimulatedMinutes();
        syncVehicles(getMapVehicles(minute));
        lastPaint = timestamp;
      }
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [autonomous, enabled, syncVehicles]);

  useEffect(() => {
    if (!enabled) {
      markers.current.forEach((marker) => map.removeLayer(marker));
      markers.current.clear();
    }
  }, [enabled, map]);

  useEffect(() => () => {
    markers.current.forEach((marker) => map.removeLayer(marker));
    markers.current.clear();
  }, [map]);

  return null;
});

function buildPlaneIcon(heading: number, live: boolean) {
  const color = live ? "#f59e0b" : "#94a3b8";
  return L.divIcon({
    className: "v2-plane-icon",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    html: `<div class="v2-plane" style="--heading:${heading}deg;--plane-color:${color}" title="">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path fill="${color}" d="M12 1.5c-.8 0-1.35.7-1.35 1.55v6.1L4 13v2l6.65-2.05v5.15l-2.05 1.45V21l3.4-.85 3.4.85v-1.45l-2.05-1.45v-5.15L20 15v-2l-6.65-3.85v-6.1C13.35 2.2 12.8 1.5 12 1.5Z"/>
      </svg>
    </div>`,
  });
}

/** Live ADS-B + schedule beads around HKT. Imperative markers (same lesson as buses). */
function AircraftLayer({
  enabled,
  onStatus,
}: {
  enabled: boolean;
  onStatus: (info: { liveCount: number; modelCount: number; status: "live" | "stale" | "empty" }) => void;
}) {
  const map = useMap();
  const liveMarkers = useRef<Map<string, L.Marker>>(new Map());
  const schedMarkers = useRef<Map<string, L.Marker>>(new Map());

  useEffect(() => {
    if (!enabled) {
      liveMarkers.current.forEach((m) => map.removeLayer(m));
      liveMarkers.current.clear();
      schedMarkers.current.forEach((m) => map.removeLayer(m));
      schedMarkers.current.clear();
      onStatus({ liveCount: 0, modelCount: 0, status: "empty" });
      return;
    }

    let cancelled = false;
    const ctrl = new AbortController();

    const syncLive = (list: AdsbAircraft[]) => {
      const seen = new Set(list.map((a) => a.hex));
      for (const [hex, marker] of liveMarkers.current) {
        if (!seen.has(hex)) {
          map.removeLayer(marker);
          liveMarkers.current.delete(hex);
        }
      }
      for (const ac of list) {
        let marker = liveMarkers.current.get(ac.hex);
        const alt = ac.altitudeFt == null ? "?" : `${Math.round(ac.altitudeFt)} ft`;
        const tip = `${esc(ac.callsign)} · ADS-B · ${esc(alt)}${ac.military ? " · MIL" : ""}`;
        if (!marker) {
          marker = L.marker([ac.lat, ac.lon], { icon: buildPlaneIcon(ac.heading, true), zIndexOffset: 400 }).addTo(map);
          marker.bindTooltip(tip, { direction: "top" });
          liveMarkers.current.set(ac.hex, marker);
        } else {
          marker.setLatLng([ac.lat, ac.lon]);
          marker.setIcon(buildPlaneIcon(ac.heading, true));
          marker.setTooltipContent(tip);
        }
      }
    };

    const syncSchedule = (beads: ScheduleFlightBead[]) => {
      const seen = new Set(beads.map((b) => b.id));
      for (const [id, marker] of schedMarkers.current) {
        if (!seen.has(id)) {
          map.removeLayer(marker);
          schedMarkers.current.delete(id);
        }
      }
      for (const b of beads) {
        let marker = schedMarkers.current.get(b.id);
        const tip = `${esc(b.callsign)} · ${b.kind === "arr" ? "ARR" : "DEP"} ${esc(b.city)} · schedule ${b.minutesToEvent >= 0 ? `in ${b.minutesToEvent}m` : `${-b.minutesToEvent}m ago`}`;
        if (!marker) {
          marker = L.marker([b.lat, b.lon], { icon: buildPlaneIcon(b.heading, false), zIndexOffset: 300 }).addTo(map);
          marker.bindTooltip(tip, { direction: "top" });
          schedMarkers.current.set(b.id, marker);
        } else {
          marker.setLatLng([b.lat, b.lon]);
          marker.setIcon(buildPlaneIcon(b.heading, false));
          marker.setTooltipContent(tip);
        }
      }
    };

    const tick = async () => {
      const nowMin = getSimulatedMinutes();
      const flights = getOpsFlightSchedule();
      const beads = buildScheduleFlightBeads(
        flights.map((f) => ({
          flightNo: f.flightNo,
          type: f.type,
          city: f.city,
          schedMin: f.schedMin,
          mode: f.mode,
        })),
        nowMin
      );
      if (!cancelled) {
        syncSchedule(beads);
        onStatus({ liveCount: 0, modelCount: beads.length, status: "empty" });
      }

      const snap = await fetchAdsbAroundHkt(ctrl.signal);
      if (cancelled) return;
      syncLive(snap.aircraft);
      onStatus({ liveCount: snap.aircraft.length, modelCount: beads.length, status: snap.status });
    };

    void tick();
    const id = window.setInterval(() => void tick(), ADSB_POLL_MS);
    const schedId = window.setInterval(() => {
      const nowMin = getSimulatedMinutes();
      const flights = getOpsFlightSchedule();
      syncSchedule(
        buildScheduleFlightBeads(
          flights.map((f) => ({
            flightNo: f.flightNo,
            type: f.type,
            city: f.city,
            schedMin: f.schedMin,
            mode: f.mode,
          })),
          nowMin
        )
      );
    }, 2000);

    return () => {
      cancelled = true;
      ctrl.abort();
      window.clearInterval(id);
      window.clearInterval(schedId);
      liveMarkers.current.forEach((m) => map.removeLayer(m));
      liveMarkers.current.clear();
      schedMarkers.current.forEach((m) => map.removeLayer(m));
      schedMarkers.current.clear();
    };
  }, [enabled, map, onStatus]);

  return null;
}

function CorridorLandmarksLayer({ frame }: { frame: MapFrame }) {
  const map = useMap();
  useEffect(() => {
    const markers: L.Marker[] = [];
    // On the whole-island frame every badge is ~40% of the island's width, so
    // eight of them bury the geography they are meant to label. Keep the three
    // anchors that orient you — Airport north, Town east, Rawai south — and
    // drop the sub-line. The corridor frame is where the full set earns its
    // place, because there the map is zoomed to the strip they describe.
    const wholeIsland = frame === "island";
    const shown = wholeIsland
      ? CORRIDOR_LANDMARKS.filter((lm) => lm.role === "airport" || lm.role === "town" || lm.role === "terminus")
      : CORRIDOR_LANDMARKS;
    for (const lm of shown) {
      const isAirport = lm.role === "airport";
      const isTerminus = lm.role === "terminus";
      const isTown = lm.role === "town";
      const cls = `v2-landmark-badge v2-landmark-badge--${lm.role}${wholeIsland ? " is-compact" : ""}`;
      const icon = L.divIcon({
        className: "v2-landmark-icon",
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `<div class="${cls}">
          <span class="v2-landmark-dot"></span>
          <span class="v2-landmark-name">${lm.name}</span>
          ${lm.sub && !wholeIsland ? `<span class="v2-landmark-sub">${lm.sub}</span>` : ""}
        </div>`,
      });
      const marker = L.marker([lm.lat, lm.lng], {
        icon,
        interactive: false,
        zIndexOffset: isAirport ? 800 : isTerminus ? 700 : isTown ? 600 : 500,
      }).addTo(map);
      markers.push(marker);
    }
    return () => {
      for (const m of markers) map.removeLayer(m);
    };
  }, [map, frame]);
  return null;
}

// ---------------------------------------------------------------------------
// Route polyline
// ---------------------------------------------------------------------------
// On the dark tile the road geometry is context, not data (design.md §VII:
// "active data in amber, context geometry in hairline"). The Airport Line is
// the hero corridor and gets a heavier ink line. Vehicles carry the accent.
const ROUTE_POLYLINES: { routeId: OperationalRouteId; firstStop: LatLngTuple; color: string; weight: number }[] = [
  { routeId: "rawai-airport", firstStop: [8.108, 98.317], color: "#e6edf3", weight: 4.5 },
  { routeId: "patong-old-bus-station", firstStop: [7.884101493, 98.39575082], color: "#9aa8b6", weight: 2.5 },
  { routeId: "dragon-line", firstStop: [7.885774, 98.39478], color: "#9aa8b6", weight: 2.5 },
];

function RoutePolylines() {
  return (
    <>
      {ROUTE_POLYLINES.map(({ routeId, firstStop, color, weight }) => {
        const points = getDirectionPolyline(routeId, firstStop);
        if (points.length < 2) return null;
        return (
          <Polyline
            key={routeId}
            positions={points}
            pathOptions={{ color, weight, opacity: 0.9, lineCap: "round" }}
          />
        );
      })}
    </>
  );
}

/** Pier markers showing wave-model risk, not official maritime restrictions. */
function PiersLayer({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;
  const env = getEnvironmentSnapshot();
  const marine = env.waveHeightM == null ? null : getMaritimeOverview(env.waveHeightM, env.windKph);

  return (
    <>
      {PHUKET_PIERS.map((pier) => {
        const estimate = marine?.piers.find((row) => row.pierId === pier.id);
        const flagColor = !estimate ? "#89939e" : estimate.flag === "red" ? "#ff4d4f" : estimate.flag === "yellow" ? "#faad14" : "#52c41a";
        return (
          <CircleMarker
            key={pier.id}
            center={pier.coordinates}
            radius={7}
            pathOptions={{
              color: flagColor,
              fillColor: flagColor,
              fillOpacity: 0.9,
              weight: 2,
            }}
          >
            <Tooltip direction="top" offset={[0, -6]}>
              <div className="v2-pier-tip">
                <strong>{pier.nameEn} ({pier.nameTh})</strong>
                <span className={`v2-pier-flag-badge is-${estimate?.flag ?? "unknown"}`}>
                  {estimate?.statusLabelEn ?? "Sea estimate unavailable"}
                </span>
                {estimate && <span className="v2-pier-stat">Waves {estimate.waveHeightM} m · Wind {estimate.windSpeedKph} km/h</span>}
                <span className="v2-pier-dests">Destinations: {pier.destinations.join(", ")}</span>
                <span className="v2-pier-stat">Sailing tracks unavailable</span>
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </>
  );
}

function SyncMapView({ frame }: { frame: MapFrame }) {
  const map = useMap();
  useEffect(() => {
    let raf = 0;
    let touched = false;
    const onDrag = () => { touched = true; };
    map.on("dragstart", onDrag);

    // The map is not the whole frame: the layer/frame bar and the flight badge
    // sit across the top, the legend across the bottom. fitBounds knows nothing
    // about them, so an un-padded fit puts the island's two ends underneath —
    // which is precisely how this map looked permanently cropped, northern tip
    // hidden by the flight badge and Rawai hidden by the legend. Measure the
    // real chrome and fit into what is actually left.
    const chromePadding = () => {
      const host = map.getContainer().parentElement;
      const h = (sel: string) => host?.querySelector<HTMLElement>(sel)?.offsetHeight ?? 0;
      const top = h(".v2-map__top-controls") + 14;
      const legend = host?.querySelector<HTMLElement>(".v2-map__legend");
      const bottom = h(".v2-map__legend") + (legend ? parseFloat(getComputedStyle(legend).bottom) || 0 : 0) + 4;
      return { paddingTopLeft: [16, top] as [number, number], paddingBottomRight: [16, bottom] as [number, number] };
    };

    // Re-fits whenever the column resizes, until an operator pans it themselves.
    const fix = () => {
      map.invalidateSize();
      if (touched) return;
      const bounds = frame === "island" ? ISLAND_BOUNDS : CORRIDOR_BOUNDS;
      map.fitBounds(bounds, { ...chromePadding(), animate: false });
    };
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(fix);
    });
    const ro = new ResizeObserver(fix);
    ro.observe(map.getContainer());
    for (const selector of [".v2-map__top-controls", ".v2-map__legend"]) {
      const region = map.getContainer().parentElement?.querySelector(selector);
      if (region) ro.observe(region);
    }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); map.off("dragstart", onDrag); };
  }, [map, frame]);
  return null;
}

function RainOverlay({ enabled }: { enabled: boolean }) {
  // Frames come from our own relay (/api/weather), so the browser does not
  // call RainViewer's API itself. Only the tiles themselves load from them.
  // RainViewer serves past frames only (about two hours, 10 min apart): this
  // is what fell, not a forecast, and the control says so.
  const live = usePhuketWeather();
  const map = useMap();
  const radar = live?.radar ?? null;
  const count = radar?.frames.length ?? 0;
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const index = count === 0 ? 0 : Math.min(picked ?? count - 1, count - 1);

  useEffect(() => {
    if (!playing || count === 0) return;
    const id = setInterval(() => setPicked((i) => ((i ?? count - 1) + 1) % count), 700);
    return () => clearInterval(id);
  }, [playing, count]);
  useEffect(() => {
    if (!enabled) setPlaying(false);
  }, [enabled]);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, [enabled, count, map]);

  if (!enabled || !radar || count === 0) return null;
  const frame = radar.frames[index];
  const ageMin = Math.max(0, Math.round((Date.now() / 1000 - frame.time) / 60));
  const clock = new Date(frame.time * 1000).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Bangkok",
  });
  return (
    <>
      <TileLayer
        key={frame.path}
        url={`${radar.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`}
        opacity={0.55}
        attribution="RainViewer"
      />
      <div className="v2-radar-bar" ref={barRef} role="group" aria-label="Rain radar, past two hours">
        <button
          type="button"
          className="v2-radar-bar__play"
          aria-label={playing ? "Pause radar" : "Play radar"}
          onClick={() => setPlaying((p) => !p)}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          min={0}
          max={count - 1}
          value={index}
          aria-label="Radar frame"
          onChange={(e) => {
            setPlaying(false);
            setPicked(Number(e.target.value));
          }}
        />
        <span className="v2-radar-bar__time">
          {clock} · {ageMin <= 1 ? "now" : `${ageMin} min ago`} · observed, not forecast
        </span>
      </div>
    </>
  );
}

function Basemap() {
  const map = useMap();
  useEffect(() => attachBasemap(map, { streetClassName: "v2-basemap-tile" }), [map]);
  return null;
}

function IncidentOverlay({ enabled }: { enabled: boolean }) {
  if (!enabled || !GISTDA_KEY) return null;
  return (
    <TileLayer
      url={`https://api-gateway.gistda.or.th/api/2.0/resources/tiles/basemap_incident/{z}/{x}/{y}?api_key=${GISTDA_KEY}`}
      opacity={0.7}
      attribution="GISTDA"
    />
  );
}

function LayerToggles({
  layers,
  onChange,
  frame,
  onFrame,
  variant,
}: {
  layers: Record<MapLayerId, boolean>;
  onChange: (next: Record<MapLayerId, boolean>) => void;
  frame: MapFrame;
  onFrame: (next: MapFrame) => void;
  variant: "operations" | "passenger";
}) {
  const items = ([
    { id: "buses", label: "Buses" },
    { id: "flights", label: "Flights" },
    { id: "piers", label: "Piers & Sea" },
    { id: "rain", label: "Rain" },
    // Only offered when the build carries the key the layer needs.
    ...(GISTDA_KEY ? [{ id: "incidents" as MapLayerId, label: "Incidents" }] : []),
  ] satisfies { id: MapLayerId; label: string }[]).filter(
    ({ id }) => variant === "operations" || id === "buses",
  );
  return (
    <div
      className="v2-map__layers"
      role="group"
      aria-label="Map layers and frame"
      onFocus={(event) => {
        const strip = event.currentTarget;
        const button = event.target.getBoundingClientRect();
        const frame = strip.getBoundingClientRect();
        if (button.right > frame.right) strip.scrollLeft += button.right - frame.right + 2;
        if (button.left < frame.left) strip.scrollLeft -= frame.left - button.left + 2;
      }}
    >
      <button
        type="button"
        className={`v2-map__layer-btn v2-map__layer-btn--frame ${frame === "corridor" ? "is-active" : ""}`}
        aria-pressed={frame === "corridor"}
        onClick={() => onFrame("corridor")}
        title="Frame the Airport–Rawai corridor the PKSB lines run"
      >
        Corridor
      </button>
      <button
        type="button"
        className={`v2-map__layer-btn v2-map__layer-btn--frame ${frame === "island" ? "is-active" : ""}`}
        aria-pressed={frame === "island"}
        onClick={() => onFrame("island")}
        title="Frame Phuket and nearby piers"
      >
        Island
      </button>
      <span className="v2-map__layer-rule" aria-hidden="true" />
      {items.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          className={`v2-map__layer-btn ${layers[id] ? "is-active" : ""}`}
          aria-pressed={layers[id]}
          onClick={() => onChange({ ...layers, [id]: !layers[id] })}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// V2LiveMap
// ---------------------------------------------------------------------------
export const V2LiveMap = React.memo(forwardRef<V2MapHandle, V2LiveMapProps>(function V2LiveMap(
  { layers: layersProp, onLayersChange, onFocusVehicle, focusedVehicleId = null, onOpenTelemetryModal, autonomous = false, variant = "operations", controlsDock, live = false },
  ref
) {
  const [layers, setLayers] = useState<Record<MapLayerId, boolean>>(() => ({
    ...DEFAULT_LAYERS,
    ...(variant === "passenger" ? { flights: false, piers: false, rain: false, incidents: false } : {}),
    ...layersProp,
  }));
  const [frame, setFrame] = useState<MapFrame>(variant === "passenger" ? "corridor" : "island");
  const [flightInfo, setFlightInfo] = useState<{ liveCount: number; modelCount: number; status: "live" | "stale" | "empty" }>({
    liveCount: 0,
    modelCount: 0,
    status: "empty",
  });

  const [isGpsActive, setIsGpsActive] = useState(() => isLiveGpsActive());
  const [liveGpsCount, setLiveGpsCount] = useState(0);

  useEffect(() => {
    const check = () => {
      setIsGpsActive(isLiveGpsActive());
      setLiveGpsCount(getLiveTelemetryVehicles().size);
    };
    check();
    const interval = setInterval(check, 1500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (layersProp) setLayers((prev) => ({ ...prev, ...layersProp }));
  }, [layersProp]);

  const setAndNotify = (next: Record<MapLayerId, boolean>) => {
    setLayers(next);
    onLayersChange?.(next);
  };

  const env = getEnvironmentSnapshot();

  const controls = (
    <>
      <div className="v2-map__top-controls">
        <LayerToggles layers={layers} onChange={setAndNotify} frame={frame} onFrame={setFrame} variant={variant} />
        {onOpenTelemetryModal && (
          <button
            type="button"
            className={`v2-map__telemetry-badge ${isGpsActive ? "is-live" : "is-sim"}`}
            onClick={onOpenTelemetryModal}
            title="Click to view Live GPS Telemetry Console & Ingestion Settings"
          >
            <span className="v2-telemetry-dot" />
            {isGpsActive ? `LIVE GPS (${liveGpsCount} BUSES)` : "TIMETABLE SIMULATION"}
          </button>
        )}
        {layers.flights && (
          <div className="v2-map__flight-badge">
            {flightInfo.status === "live"
              ? `ADS-B · ${flightInfo.liveCount} live`
              : flightInfo.status === "stale"
                ? `ADS-B · ${flightInfo.liveCount} last seen`
                : "No live aircraft"}
            {" · "}{flightInfo.modelCount} modelled
          </div>
        )}
        {variant === "operations" && env.maritimeFlag === "red" && (
          <div className="v2-map__maritime-banner is-red">
            <strong>MODELLED SEA RISK:</strong> Waves {env.waveHeightM} m · Confirm sailings with the operator.
          </div>
        )}
      </div>

      <div className="v2-map__legend" aria-label="Map key">
        {live ? <>
          <span><i className="is-bus-empty" /> moving</span>
          <span><i className="is-bus-empty is-standing" /> standing</span>
        </> : <>
          <span><i className="is-bus-empty" /> empty</span>
          <span><i className="is-bus-full" /> full</span>
          <span><i className="is-bus-boarding" /> boarding now</span>
        </>}
        <span><i className="is-road" /> bus route</span>
        {variant === "operations" && <>
          <span><i className="is-pier" /> pier/harbor</span>
          <span><i className="is-live-plane" /> live aircraft</span>
        </>}
      </div>
    </>
  );

  return (
    <div className={`v2-map__frame ${autonomous ? "v2-map__frame--autonomous" : ""} ${variant === "passenger" ? "v2-map__frame--passenger" : ""}`}>
      {controlsDock ? createPortal(controls, controlsDock) : controls}
      <MapContainer
        center={FRAMES.island.center}
        zoom={FRAMES.island.zoom}
        zoomSnap={0.1}
        zoomDelta={0.25}
        minZoom={6}
        className="v2-map__canvas"
        zoomControl={false}
        scrollWheelZoom={true}
        worldCopyJump={false}
      >
        {/* The street map is the default and satellite is the reader's choice
            (src/lib/basemap.ts). The street tiles are plain OpenStreetMap,
            toned for the dark room by the .v2-basemap-tile filter in
            styles.css; CARTO's dark_all gated its tiles behind a key and was
            dropped. Satellite is never filtered. */}
        <Basemap />
        <RainOverlay enabled={layers.rain} />
        <IncidentOverlay enabled={layers.incidents} />
        <RoutePolylines />
        <PiersLayer enabled={layers.piers} />
        <CorridorLandmarksLayer frame={frame} />
        <VehicleLayer ref={ref} enabled={layers.buses} autonomous={autonomous} passenger={variant === "passenger"} focusedId={focusedVehicleId} onFocus={onFocusVehicle} />
        <AircraftLayer enabled={layers.flights} onStatus={setFlightInfo} />
        <SyncMapView frame={frame} />
      </MapContainer>
    </div>
  );
}));
