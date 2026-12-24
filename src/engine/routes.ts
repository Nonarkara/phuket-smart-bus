import type {
  FeatureCollection,
  GeoJsonProperties,
  LineString,
  MultiLineString,
  Point
} from "geojson";
import {
  flattenBoundsSegments,
  flattenLineSegments,
  getBounds,
  haversineDistanceMeters,
  toLatLng
} from "./geo";
import { ROUTE_DEFINITIONS } from "./config";
import { buildTimetableSummary } from "./time";
import { text } from "./i18n";
import type {
  DataSourceStatus,
  LatLngTuple,
  OperationalRouteId,
  Route,
  Stop
} from "@shared/types";

import busStopsData from "../data/upstream/bus_stop_all.json";
import ferryStopsData from "../data/upstream/ferry_stops.json";
import rawaiAirportLine from "../data/upstream/rawai_airport_line.json";
import patongLine from "../data/upstream/patong_old_bus_station_line.json";
import dragonLine from "../data/upstream/dragon_line.json";

type StopCollection = FeatureCollection<Point, GeoJsonProperties>;
type LineCollection = FeatureCollection<LineString | MultiLineString, GeoJsonProperties>;

const busStops = busStopsData as unknown as StopCollection;
const ferryStops = ferryStopsData as unknown as StopCollection;
const stopsCollection: StopCollection = {
  type: "FeatureCollection",
  features: [...busStops.features, ...ferryStops.features]
};

// Ferry pier and timetable records do not identify sailing tracks.
const lineCollections: Partial<Record<OperationalRouteId, LineCollection>> = {
  "rawai-airport": rawaiAirportLine as unknown as LineCollection,
  "patong-old-bus-station": patongLine as unknown as LineCollection,
  "dragon-line": dragonLine as unknown as LineCollection
};

function buildStops(routeId: OperationalRouteId) {
  const config = ROUTE_DEFINITIONS[routeId];

  return stopsCollection.features
    .filter(
      (
        feature
      ): feature is typeof feature & {
        properties: NonNullable<typeof feature.properties>;
      } => feature.properties !== null && feature.properties.route === config.sourceRoute
    )
    .sort((a, b) => Number(a.properties.no) - Number(b.properties.no))
    .map<Stop>((feature) => {
      const scheduleText = String(feature.properties.time);
      const timetableState = buildTimetableSummary(scheduleText, config.timetableSource);

      return {
        id: `${routeId}-${feature.properties.no}`,
        routeId,
        sequence: Number(feature.properties.no),
        name: text(
          String(feature.properties.stop_name_eng),
          String(feature.properties.stop_name_th)
        ),
        direction: text(
          String(feature.properties.direction),
          routeId === "dragon-line"
            ? "รถวนเมืองเก่า"
            : String(feature.properties.direction)
                .replace("Bus to Airport", "รถไปสนามบิน")
                .replace("Bus to Rawai", "รถไปราไวย์")
                .replace("Bus to Patong", "รถไปป่าตอง")
                .replace("Bus to Terminal 1", "รถไปสถานีขนส่ง 1")
        ),
        routeDirection: text(
          String(feature.properties.route_direction),
          String(feature.properties.route_direction)
        ),
        coordinates: toLatLng(feature.geometry.coordinates),
        scheduleText,
        nextBus: timetableState.nextBus,
        timetable: timetableState.timetable,
        nearbyPlace: {
          name: String(feature.properties.near_place.place_name),
          mapUrl: String(feature.properties.near_place.place_link),
          openingHours: String(feature.properties.near_place.open_close).trim(),
          distanceMeters: Number(feature.properties.near_place.distance_from_place ?? 0),
          walkMinutes: Number(feature.properties.near_place.time_from_place ?? 0)
        }
      };
    });
}

const stopsByRoute = Object.fromEntries(
  Object.keys(ROUTE_DEFINITIONS).map((routeId) => [
    routeId,
    buildStops(routeId as OperationalRouteId)
  ])
) as Record<OperationalRouteId, Stop[]>;

const routeBase = Object.fromEntries(
  Object.entries(ROUTE_DEFINITIONS).map(([routeId, config]) => {
    const line = lineCollections[routeId as OperationalRouteId];
    const stops = stopsByRoute[routeId as OperationalRouteId];
    const segments = line ? flattenLineSegments(line) : [];
    const boundsPoints = segments.length ? flattenBoundsSegments(segments) : stops.map((stop) => stop.coordinates);
    const defaultStop =
      stopsByRoute[routeId as OperationalRouteId].find(
        (stop) => stop.name.en === config.defaultStopName
      ) ?? stopsByRoute[routeId as OperationalRouteId][0];

    return [
      routeId,
      {
        id: routeId as OperationalRouteId,
        name: config.name,
        shortName: config.shortName,
        overview: config.overview,
        axis: config.axis,
        axisLabel: config.axisLabel,
        tier: config.tier,
        color: config.color,
        accentColor: config.accentColor,
        bounds: getBounds(boundsPoints),
        pathSegments: segments,
        stopCount: stopsByRoute[routeId as OperationalRouteId].length,
        defaultStopId: defaultStop.id
      }
    ];
  })
) as Omit<Route, "activeVehicles" | "status" | "sourceStatus"> extends infer Base
  ? Record<OperationalRouteId, Base>
  : never;

export function getStopsForRoute(routeId: OperationalRouteId) {
  const config = ROUTE_DEFINITIONS[routeId];

  return stopsByRoute[routeId].map((stop) => {
    const timetableState = buildTimetableSummary(stop.scheduleText, config.timetableSource);

    return {
      ...stop,
      nextBus: timetableState.nextBus,
      timetable: timetableState.timetable
    };
  });
}

export function getStopById(routeId: OperationalRouteId, stopId: string) {
  return getStopsForRoute(routeId).find((stop) => stop.id === stopId) ?? null;
}

/** Return the geometric length of a segment in meters. */
function segmentLengthMeters(seg: LatLngTuple[]): number {
  let len = 0;
  for (let i = 1; i < seg.length; i++) {
    len += haversineDistanceMeters(seg[i - 1]!, seg[i]!);
  }
  return len;
}

/**
 * Stitch multiple segments together, reversing them if necessary to minimize jumping.
 * Filters out degenerate (zero-length) segments first — these appear in some GeoJSON
 * exports as artifacts and create polyline spikes that make buses fly off-route.
 */
function stitchSegments(segments: LatLngTuple[][]): LatLngTuple[] {
  const valid = segments.filter((seg) => segmentLengthMeters(seg) > 1);
  if (valid.length === 0) return [];
  const remaining = [...valid];
  const stitched: LatLngTuple[] = remaining.shift()!.slice();

  while (remaining.length > 0) {
    const startPt = stitched[0]!;
    const endPt = stitched[stitched.length - 1]!;
    
    let bestDist = Infinity;
    let bestIdx = -1;
    let reverse = false;
    let prepend = false;
    
    for (let i = 0; i < remaining.length; i++) {
      const seg = remaining[i]!;
      const segStart = seg[0]!;
      const segEnd = seg[seg.length - 1]!;
      
      const distEndToStart = haversineDistanceMeters(endPt, segStart);
      const distEndToEnd = haversineDistanceMeters(endPt, segEnd);
      const distStartToStart = haversineDistanceMeters(startPt, segStart);
      const distStartToEnd = haversineDistanceMeters(startPt, segEnd);
      
      if (distEndToStart < bestDist) {
        bestDist = distEndToStart;
        bestIdx = i;
        reverse = false;
        prepend = false;
      }
      if (distEndToEnd < bestDist) {
        bestDist = distEndToEnd;
        bestIdx = i;
        reverse = true;
        prepend = false;
      }
      if (distStartToStart < bestDist) {
        bestDist = distStartToStart;
        bestIdx = i;
        reverse = true;
        prepend = true;
      }
      if (distStartToEnd < bestDist) {
        bestDist = distStartToEnd;
        bestIdx = i;
        reverse = false;
        prepend = true;
      }
    }
    
    const bestSeg = remaining[bestIdx]!;
    if (reverse) bestSeg.reverse();
    
    if (prepend) {
      stitched.unshift(...bestSeg);
    } else {
      stitched.push(...bestSeg);
    }
    remaining.splice(bestIdx, 1);
  }
  
  return stitched;
}

/** Phuket Bus Terminal 1, where the Patong run starts and the Terminal 2 shuttle meets it. */
const TERMINAL_1: LatLngTuple = [7.884101493, 98.39575082];

/** The pieces of one drawn line in driving order, turned round if asked. */
function piecesOf(collection: LineCollection, feature: number, turned = false): LatLngTuple[][] {
  const geo = collection.features[feature]!.geometry;
  const pieces = (geo.type === "MultiLineString" ? geo.coordinates : [geo.coordinates]).map((piece) => piece.map(toLatLng));
  return turned ? pieces.map((piece) => piece.reverse()).reverse() : pieces;
}

/** One drawing cut in two at the vertex nearest a point; both halves keep it. */
function cutAt(poly: LatLngTuple[], at: LatLngTuple): [LatLngTuple[], LatLngTuple[]] {
  let best = 0;
  poly.forEach((p, i) => { if (haversineDistanceMeters(p, at) < haversineDistanceMeters(poly[best]!, at)) best = i; });
  return [poly.slice(0, best + 1), poly.slice(best)];
}

/**
 * The roads a line drives, one array for each run.
 *
 * Old Town and Patong: the operator draws Terminal 2, Terminal 1, Patong as one
 * line, and the way back as three pieces, one of them the circuit through
 * Terminal 1. The buses never run it in one go (every Patong bus of 23 December
 * 2026 turned at Terminal 1; one bus shuttles between the terminals), so each
 * drawing is cut there into its two runs.
 *
 * Dragon: the operator draws the loop as two pieces, and both are the line. It
 * starts at Wanlamun and goes against the published order, as it always has here.
 */
function drawnRuns(routeId: OperationalRouteId): LatLngTuple[][] {
  const collection = lineCollections[routeId];
  if (!collection) return [];
  if (routeId === "patong-old-bus-station") {
    const [toTown, toPatong] = cutAt(piecesOf(collection, 0).flat(), TERMINAL_1);
    const [fromPatong, toTerminal2, circuit] = piecesOf(collection, 1);
    const [home, on] = cutAt([...fromPatong!, ...circuit!, ...toTerminal2!], TERMINAL_1);
    return [toPatong, home, toTown, on];
  }
  if (routeId === "dragon-line") return [[...piecesOf(collection, 0, true), ...piecesOf(collection, 1, true)].flat()];
  return collection.features.map((_, i) => stitchSegments(piecesOf(collection, i)));
}

const polylineCache = new Map<string, LatLngTuple[]>();

/**
 * The road of the run that starts nearest the first stop. Give the last stop too
 * where runs share a terminal, as the Patong run and the Terminal 2 shuttle do.
 */
export function getDirectionPolyline(routeId: OperationalRouteId, firstStop: LatLngTuple, lastStop?: LatLngTuple): LatLngTuple[] {
  const key = [routeId, firstStop, lastStop ?? ""].join(":");
  const cached = polylineCache.get(key);
  if (cached) return cached;

  const runs = drawnRuns(routeId).filter((run) => run.length > 0);
  if (runs.length === 0) return [];
  const miss = (run: LatLngTuple[]) => haversineDistanceMeters(run[0]!, firstStop) + (lastStop ? haversineDistanceMeters(run[run.length - 1]!, lastStop) : 0);
  const best = runs.reduce((a, b) => (miss(b) < miss(a) ? b : a));
  polylineCache.set(key, best);
  return best;
}

export function getRoutes(
  sourceStatus: DataSourceStatus,
  activeVehicles: Record<OperationalRouteId, number>
) {
  return (Object.keys(routeBase) as OperationalRouteId[])
    .sort((left, right) => {
      const tierOrder = { core: 0, auxiliary: 1, ferry: 2 } as const;
      return (tierOrder[routeBase[left].tier] ?? 9) - (tierOrder[routeBase[right].tier] ?? 9);
    })
    .map<Route>((routeId) => ({
      ...routeBase[routeId],
      activeVehicles: activeVehicles[routeId] ?? 0,
      status:
        activeVehicles[routeId] > 0
          ? routeBase[routeId].tier === "ferry"
            ? text(
                `${activeVehicles[routeId]} ferries active`,
                `มีเรือออนไลน์ ${activeVehicles[routeId]} ลำ`
              )
            : text(
                `${activeVehicles[routeId]} buses reporting live`,
                `มีรถออนไลน์ ${activeVehicles[routeId]} คัน`
              )
          : routeBase[routeId].tier === "ferry" && routeBase[routeId].pathSegments.length === 0
            ? text("Sailing track unavailable", "ไม่มีข้อมูลเส้นทางเดินเรือ")
            : text("Falling back to schedule confidence", "กำลังใช้ความเชื่อมั่นจากตารางเวลาแทน"),
      sourceStatus
    }));
}
