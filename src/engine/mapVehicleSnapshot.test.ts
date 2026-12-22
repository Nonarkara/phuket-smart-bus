import { describe, expect, it } from "vitest";
import { countOnMap, getMapVehicles, getOwnMapVehicles } from "./mapVehicleSnapshot";

describe("map vehicle snapshot", () => {
  it("uses the full route-aware fleet shape for embedded and console maps", () => {
    const vehicles = getMapVehicles(12 * 60);

    expect(vehicles.length).toBeGreaterThan(0);
    expect(vehicles.some((vehicle) => vehicle.route === "rawai-airport")).toBe(true);
    expect(vehicles.some((vehicle) => vehicle.route === "patong-old-bus-station")).toBe(true);
    expect(vehicles.every((vehicle) => Number.isFinite(vehicle.lat) && Number.isFinite(vehicle.lng))).toBe(true);
    expect(vehicles.every((vehicle) => vehicle.pax !== null && vehicle.pax >= 0)).toBe(true);
  });

  it("keeps the competitor off the console map, and the key counts every bus drawn", () => {
    expect(getMapVehicles(12 * 60).some((v) => v.id.startsWith("orange-"))).toBe(true);
    const own = getOwnMapVehicles(12 * 60);
    expect(own.some((v) => v.id.startsWith("orange-"))).toBe(false);
    const buses = own.filter((v) => ["rawai-airport", "patong-old-bus-station", "dragon-line"].includes(v.route));
    const { moving, boarding, standing } = countOnMap(own);
    expect(moving + boarding + standing).toBe(buses.length);
  });
});
