import { describe, expect, it } from "vitest";
import { getRoutes as getServerRoutes, getStopsForRoute as getServerStops } from "../../server/services/routes";
import { buildScheduleMockFleet as buildServerFleet } from "../../server/services/providers/mockFleetProvider";
import { FERRY_ROUTE_IDS } from "./config";
import { buildScheduleMockFleet } from "./fleetSimulator";
import { text } from "./i18n";
import { getDirectionPolyline, getRoutes, getStopsForRoute } from "./routes";

const source = {
  source: "bus",
  state: "fallback",
  updatedAt: "2026-12-08T05:00:00Z",
  detail: text("Schedule", "ตารางเวลา"),
  freshnessSeconds: null,
  fallbackReason: "backend_offline",
} as const;
const routeCounts = {
  "rawai-airport": 0,
  "patong-old-bus-station": 0,
  "dragon-line": 0,
  "rassada-phi-phi": 0,
  "rassada-ao-nang": 0,
  "bang-rong-koh-yao": 0,
  "chalong-racha": 0,
};

describe("ferry connections without sailing tracks", () => {
  it.each(FERRY_ROUTE_IDS)("retains %s and its scheduled terminals without drawing a path", (id) => {
    const stops = getStopsForRoute(id);
    const serverStops = getServerStops(id);
    expect(stops).toHaveLength(4);
    expect(serverStops.map((stop) => [stop.name.en, stop.coordinates]))
      .toEqual(stops.map((stop) => [stop.name.en, stop.coordinates]));
    expect(new Set(stops.map((stop) => stop.name.en)).size).toBe(2);
    expect(stops.every((stop) => stop.scheduleText.length > 0)).toBe(true);
    for (const stop of stops) expect(getDirectionPolyline(id, stop.coordinates)).toEqual([]);
    for (const routes of [getRoutes(source, routeCounts), getServerRoutes(source, routeCounts)]) {
      const route = routes.find((candidate) => candidate.id === id);
      expect(route?.pathSegments).toEqual([]);
      expect(route?.bounds.flat().every(Number.isFinite)).toBe(true);
      expect(route?.status.en).toBe("Sailing track unavailable");
    }
  });

  it("emits no scheduled vessel positions and retains the airport road trace", () => {
    const now = new Date("2026-12-08T03:15:00Z");
    for (const fleet of [buildScheduleMockFleet(now, 615), buildServerFleet(now)]) {
      expect(fleet.some((vehicle) => vehicle.routeId === "rawai-airport")).toBe(true);
      expect(fleet.some((vehicle) => FERRY_ROUTE_IDS.includes(vehicle.routeId))).toBe(false);
    }
    const airport = buildScheduleMockFleet(now, 615).find((vehicle) =>
      vehicle.routeId === "rawai-airport" && vehicle.polylineFirstStop !== null);
    expect(airport?.polylineFirstStop).toBeTruthy();
    expect(getDirectionPolyline("rawai-airport", airport!.polylineFirstStop!).length).toBeGreaterThan(3000);
  });
});
