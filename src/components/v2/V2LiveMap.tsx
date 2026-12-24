import { usePhuketWeather } from "../../engine/weatherFeed";
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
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
  /** Embedded maps own their animation loop. The operations console leaves
   * this false because its single heartbeat drives map, money and clock. */
  autonomous?: boolean;
  /** Passenger embeds keep the working corridor and buses, without the
   * operator's aircraft, pier, rain and incident controls competing for it. */
  variant?: "operations" | "passenger";
  /** Real buses on the map. The trackers send motion, not load, so the key
   * counts who is moving and who is standing instead of who is full. */
  live?: boolean;
  /** Moving and standing counts for the key; omitted when they are unknown. */
  moving?: number;
  standing?: number;
  boarding?: number;
};

/** The map opens on the buses. Every other layer is the reader's choice. */
const DEFAULT_LAYERS: Record<MapLayerId, boolean> = {
  buses: true,
  flights: false,
  piers: false,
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

/** Enter or Space on a focused marker does what a click does. */
function isPress(e: L.LeafletEvent): boolean {
  const key = (e as L.LeafletKeyboardEvent).originalEvent.key;
  return key === "Enter" || key === " ";
}

/** Leaflet tooltips render strings as HTML; aircraft text comes from a third-party feed. */
function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function busTooltip(vehicle: SimState["vehicles"][number]) {
  const isFerry = FERRY_ROUTES.has(vehicle.route);
  if (isFerry) return `${vehicle.plate} · Scheduled ferry`;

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

  return [vehicle.plate, dir && esc(dir), motionText, loadText].filter(Boolean).join(" · ");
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
/** Standing buses closer than this on screen are drawn as one numbered circle. */
const CLUSTER_PX = 26;

type Cluster = { key: string; lat: number; lng: number; count: number };

/** Groups standing land buses that would sit on top of each other. A moving
 *  bus is never grouped: its position is the thing the map is for. */
function clusterStanding(map: L.Map, vehicles: SimState["vehicles"]): { clusters: Cluster[]; hidden: Set<string> } {
  const groups: { x: number; y: number; members: SimState["vehicles"] }[] = [];
  for (const vehicle of vehicles) {
    if (vehicle.status === "moving" || vehicle.isBoarding || FERRY_ROUTES.has(vehicle.route)) continue;
    const { x, y } = map.latLngToContainerPoint([vehicle.lat, vehicle.lng]);
    const near = groups.find((g) => Math.hypot(g.x - x, g.y - y) < CLUSTER_PX);
    if (near) near.members.push(vehicle);
    else groups.push({ x, y, members: [vehicle] });
  }
  const crowded = groups.filter((g) => g.members.length > 1);
  return {
    clusters: crowded.map((g) => ({ key: g.members[0]!.id, lat: g.members[0]!.lat, lng: g.members[0]!.lng, count: g.members.length })),
    hidden: new Set(crowded.flatMap((g) => g.members.map((m) => m.id))),
  };
}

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

  // Clusters move only when a bus stops or the map zooms, so twice a second is enough.
  const clusterMarkers = useRef<Map<string, L.Marker>>(new Map());
  const clustered = useRef<{ at: number; hidden: Set<string> }>({ at: -Infinity, hidden: new Set() });
  const syncClusters = useCallback((vehicles: SimState["vehicles"]) => {
    if (performance.now() - clustered.current.at < 500) return;
    const { clusters, hidden } = clusterStanding(map, vehicles);
    clustered.current = { at: performance.now(), hidden };
    const keys = new Set(clusters.map((c) => c.key));
    for (const [key, marker] of clusterMarkers.current) {
      if (!keys.has(key)) { map.removeLayer(marker); clusterMarkers.current.delete(key); }
    }
    for (const { key, lat, lng, count } of clusters) {
      let marker = clusterMarkers.current.get(key);
      if (!marker) {
        marker = L.marker([lat, lng], {
          icon: L.divIcon({ className: "v2-bus-icon", iconSize: [32, 32], iconAnchor: [16, 16], html: `<div class="v2-cluster"></div>` }),
        }).addTo(map);
        marker.bindTooltip("", { direction: "top", className: "v2-bus-tip" });
        const zoomIn = () => map.setView(marker!.getLatLng(), map.getZoom() + 2);
        marker.on("click", zoomIn);
        marker.on("keypress", (e) => { if (isPress(e)) zoomIn(); });
        clusterMarkers.current.set(key, marker);
      }
      marker.setLatLng([lat, lng]);
      marker.setTooltipContent(`${count} buses standing here. Select to zoom in.`);
      const badge = marker.getElement()?.querySelector(".v2-cluster");
      if (badge) badge.textContent = String(count);
      marker.getElement()?.setAttribute("aria-label", `${count} buses standing here. Zoom in.`);
    }
  }, [map]);
  const clearClusters = useCallback(() => {
    clusterMarkers.current.forEach((marker) => map.removeLayer(marker));
    clusterMarkers.current.clear();
    clustered.current = { at: -Infinity, hidden: new Set() };
  }, [map]);
  useEffect(() => {
    const recluster = () => { clustered.current.at = -Infinity; };
    map.on("zoomend", recluster);
    return () => { map.off("zoomend", recluster); clearClusters(); };
  }, [map, clearClusters]);

  const syncVehicles = useCallback((vehicles: SimState["vehicles"]) => {
    if (!enabled) {
      clearClusters();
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
    if (!passenger) syncClusters(visibleVehicles);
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
          marker.on("keypress", (e) => { if (isPress(e)) onFocusRef.current?.(id, true); });
          marker.getElement()?.setAttribute("aria-label", `Bus ${vehicle.plate}`);
        }
        markers.current.set(vehicle.id, marker);
      }
      const focused = focusedRef.current === vehicle.id;
      syncBusMarker(marker, vehicle, focused);
      marker.getElement()?.classList.toggle("is-clustered", !passenger && !focused && clustered.current.hidden.has(vehicle.id));
    }
  }, [enabled, map, passenger, syncClusters, clearClusters]);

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

function CorridorLandmarksLayer({ frame, under }: { frame: MapFrame; under: boolean }) {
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
      const cls = `v2-landmark-badge v2-landmark-badge--${lm.role} v2-landmark-badge--${lm.id}${wholeIsland ? " is-compact" : ""}`;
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
        keyboard: false,
        // On the console a place name never covers a bus.
        zIndexOffset: under ? -1000 : isAirport ? 800 : isTerminus ? 700 : isTown ? 600 : 500,
      }).addTo(map);
      markers.push(marker);
    }
    return () => {
      for (const m of markers) map.removeLayer(m);
    };
  }, [map, frame, under]);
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
      const tall = host?.clientHeight ?? 0;
      // Controls and key can sit on either edge; each one pads the edge it is on.
      let top = 14, bottom = 4;
      for (const sel of [".v2-map__top-controls", ".v2-map__legend"]) {
        const el = host?.querySelector<HTMLElement>(sel);
        if (!el) continue;
        const middle = el.offsetTop + el.offsetHeight / 2;
        if (middle < tall / 2) top = Math.max(top, el.offsetTop + el.offsetHeight + 14);
        else bottom = Math.max(bottom, tall - el.offsetTop + 4);
      }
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

/** The chosen radar frame as a tile layer. Frames come from /api/weather, so the browser never calls RainViewer's API. */
function RainOverlay({ url }: { url: string | null }) {
  if (!url) return null;
  return <TileLayer key={url} url={url} opacity={0.55} attribution="RainViewer" />;
}

/**
 * One row in the map's own controls: play, the frame, and what the frame is.
 * RainViewer serves past frames only (about two hours, 10 minutes apart), so the
 * words say "observed, not forecast".
 */
function RadarBar({ count, index, time, playing, onPlay, onPick }: { count: number; index: number; time: number; playing: boolean; onPlay: () => void; onPick: (i: number) => void }) {
  const age = Math.max(0, Math.round((Date.now() / 1000 - time) / 60));
  const clock = new Date(time * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
  return (
    <div className="now-radar" role="group" aria-label="Rain radar, past two hours">
      <button type="button" onClick={onPlay}>{playing ? "Pause" : "Play"}</button>
      <input type="range" min={0} max={count - 1} value={index} aria-label="Radar frame" onChange={(e) => onPick(Number(e.target.value))} />
      <span>{clock} · {age <= 1 ? "now" : `${age} min ago`} · observed, not forecast</span>
    </div>
  );
}

/** `host` undefined = the map's own corner button; null = the control row is still mounting. */
function Basemap({ host }: { host?: HTMLElement | null }) {
  const map = useMap();
  useEffect(
    () => (host === null ? undefined : attachBasemap(map, { streetClassName: "v2-basemap-tile", host })),
    [map, host]
  );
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

const FRAME_LABEL: Record<MapFrame, string> = { corridor: "Airport line", island: "Whole island" };

/** Every map choice in one row: what to frame, which base map, what to add. */
function MapControls({
  layers,
  onChange,
  frame,
  onFrame,
  basemapHost,
  radar,
}: {
  layers: Record<MapLayerId, boolean>;
  onChange: (next: Record<MapLayerId, boolean>) => void;
  frame: MapFrame;
  onFrame: (next: MapFrame) => void;
  /** The base map pair is drawn by lib/basemap, which every map shares. */
  basemapHost: (el: HTMLElement | null) => void;
  /** Shown while the Rain layer is on and radar frames exist. */
  radar?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const items = [
    { id: "buses", label: "Buses" },
    { id: "flights", label: "Flights" },
    { id: "piers", label: "Piers and sea" },
    { id: "rain", label: "Rain" },
    // Only offered when the build carries the key the layer needs.
    ...(GISTDA_KEY ? [{ id: "incidents" as MapLayerId, label: "Incidents" }] : []),
  ] satisfies { id: MapLayerId; label: string }[];
  return (
    <div
      className="now-mapctl"
      role="group"
      aria-label="Map controls"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault(); // Escape closes this list, not the dialog the map may stand in.
        setOpen(false);
        toggleRef.current?.focus();
      }}
    >
      <div className="now-seg now-seg--frame" role="group" aria-label="Area shown">
        {(["corridor", "island"] as const).map((id) => (
          <button key={id} type="button" aria-pressed={frame === id} onClick={() => onFrame(id)}>{FRAME_LABEL[id]}</button>
        ))}
      </div>
      <div className="now-seg" role="group" aria-label="Base map" ref={basemapHost} />
      <div className="now-layers">
        <button ref={toggleRef} type="button" className="now-layers__toggle" aria-expanded={open} aria-controls="now-layers-list" onClick={() => setOpen((v) => !v)}>
          Map layers
        </button>
        {open && (
          <div className="now-layers__list" id="now-layers-list" role="group" aria-label="Map layers">
            {items.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={layers[id]} onClick={() => onChange({ ...layers, [id]: !layers[id] })}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {layers.rain && radar}
    </div>
  );
}

// ---------------------------------------------------------------------------
// V2LiveMap
// ---------------------------------------------------------------------------
export const V2LiveMap = React.memo(forwardRef<V2MapHandle, V2LiveMapProps>(function V2LiveMap(
  { layers: layersProp, onLayersChange, onFocusVehicle, focusedVehicleId = null, autonomous = false, variant = "operations", live = false, moving, standing, boarding },
  ref
) {
  const [layers, setLayers] = useState<Record<MapLayerId, boolean>>(() => ({
    ...DEFAULT_LAYERS,
    ...layersProp,
  }));
  const [frame, setFrame] = useState<MapFrame>("corridor");
  const [flightInfo, setFlightInfo] = useState<{ liveCount: number; modelCount: number; status: "live" | "stale" | "empty" }>({
    liveCount: 0,
    modelCount: 0,
    status: "empty",
  });

  const [basemapHost, setBasemapHost] = useState<HTMLElement | null>(null);

  // Rain radar: the frame the reader chose (default: the newest), and Play.
  const radar = usePhuketWeather()?.radar ?? null;
  const frameCount = radar?.frames.length ?? 0;
  const [radarPick, setRadarPick] = useState<number | null>(null);
  const [radarPlaying, setRadarPlaying] = useState(false);
  const radarIndex = frameCount === 0 ? 0 : Math.min(radarPick ?? frameCount - 1, frameCount - 1);
  const radarFrame = radar && frameCount ? radar.frames[radarIndex] : null;
  useEffect(() => {
    if (!radarPlaying || frameCount === 0 || !layers.rain) return;
    const id = setInterval(() => setRadarPick((i) => ((i ?? frameCount - 1) + 1) % frameCount), 700);
    return () => clearInterval(id);
  }, [radarPlaying, frameCount, layers.rain]);

  useEffect(() => {
    if (layersProp) setLayers((prev) => ({ ...prev, ...layersProp }));
  }, [layersProp]);

  const setAndNotify = (next: Record<MapLayerId, boolean>) => {
    setLayers(next);
    onLayersChange?.(next);
  };

  const env = getEnvironmentSnapshot();

  return (
    <div className={`v2-map__frame ${autonomous ? "v2-map__frame--autonomous" : ""} ${variant === "passenger" ? "v2-map__frame--passenger" : ""}`}>
      {variant === "operations" ? (
        <>
          <div className="v2-map__top-controls">
            <MapControls
              layers={layers}
              onChange={setAndNotify}
              frame={frame}
              onFrame={setFrame}
              basemapHost={setBasemapHost}
              radar={radarFrame && (
                <RadarBar
                  count={frameCount}
                  index={radarIndex}
                  time={radarFrame.time}
                  playing={radarPlaying}
                  onPlay={() => setRadarPlaying((p) => !p)}
                  onPick={(i) => { setRadarPlaying(false); setRadarPick(i); }}
                />
              )}
            />
          </div>
          <div className="v2-map__legend" aria-label="Map key">
            <span><i className="is-moving" />{moving !== undefined && <b>{moving}</b>} moving</span>
            <span><i className="is-standing" />{standing !== undefined && <b>{standing}</b>} standing</span>
            {!live && <span><i className="is-boarding" />{boarding !== undefined && <b>{boarding}</b>} boarding</span>}
            {layers.flights && (
              <span className="v2-map__flight-badge">
                <i className="is-live-plane" />
                {flightInfo.status === "empty" ? "no live aircraft" : `${flightInfo.liveCount} aircraft ${flightInfo.status === "live" ? "live" : "last seen"}`}, {flightInfo.modelCount} modelled
              </span>
            )}
            {layers.piers && <span><i className="is-pier" /> pier</span>}
            {layers.piers && env.maritimeFlag === "red" && (
              <span className="v2-map__maritime-banner">Modelled waves {env.waveHeightM} m. Confirm sailings with the operator.</span>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="v2-map__top-controls">
            <div className="v2-map__layers" role="group" aria-label="Map layers and frame">
              {(["corridor", "island"] as const).map((id) => (
                <button key={id} type="button" className={`v2-map__layer-btn v2-map__layer-btn--frame ${frame === id ? "is-active" : ""}`} aria-pressed={frame === id} onClick={() => setFrame(id)}>
                  {id === "corridor" ? "Corridor" : "Island"}
                </button>
              ))}
              <button type="button" className={`v2-map__layer-btn ${layers.buses ? "is-active" : ""}`} aria-pressed={layers.buses} onClick={() => setAndNotify({ ...layers, buses: !layers.buses })}>
                Buses
              </button>
            </div>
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
          </div>
        </>
      )}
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
        <Basemap host={variant === "operations" ? basemapHost : undefined} />
        <RainOverlay url={layers.rain && radar && radarFrame ? `${radar.host}${radarFrame.path}/256/{z}/{x}/{y}/2/1_1.png` : null} />
        <IncidentOverlay enabled={layers.incidents} />
        <RoutePolylines />
        <PiersLayer enabled={layers.piers} />
        <CorridorLandmarksLayer frame={frame} under={variant === "operations"} />
        <VehicleLayer ref={ref} enabled={layers.buses} autonomous={autonomous} passenger={variant === "passenger"} focusedId={focusedVehicleId} onFocus={onFocusVehicle} />
        <AircraftLayer enabled={layers.flights} onStatus={setFlightInfo} />
        <SyncMapView frame={frame} />
      </MapContainer>
    </div>
  );
}));
