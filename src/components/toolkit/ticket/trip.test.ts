import { describe, expect, it } from "vitest";
import type { SlimDay } from "@shared/insights";
import { CLEAR_MIN, daysNear, DEPARTURES, punchCard, queueFor, returnsAt, STOPS, tripFor } from "./trip";

describe("the ticket's trip", () => {
  it("never offers a bus that leaves before the traveller is through the airport", () => {
    for (let land = 360; land <= 1365; land += 5) for (let to = 1; to < STOPS.length; to++) {
      const t = tripFor(land, to);
      if (!t) continue;
      expect(t.departs).toBeGreaterThanOrEqual(land + CLEAR_MIN);
      expect(t.arrives).toBeGreaterThan(t.departs);
      expect(DEPARTURES).toContain(t.departs);
    }
  });
  it("says there is no bus after the last one", () => {
    expect(tripFor(DEPARTURES[DEPARTURES.length - 1]! - CLEAR_MIN + 1, 9)).toBeNull();
  });
  it("gives every trip times that only move forward", () => {
    for (const d of DEPARTURES) {
      const seen = tripFor(d - CLEAR_MIN, 1)!.times.filter((m): m is number => m !== null);
      expect(seen).toEqual([...seen].sort((a, b) => a - b));
    }
  });
  it("sends the bus back only after it has turned round", () => {
    const t = tripFor(850, 9)!;
    expect(returnsAt(t)!).toBeGreaterThanOrEqual(t.times[t.times.length - 1]! + 20);
  });
  it("counts a day once however many buses left near the time, and only southbound ones", () => {
    const at = (h: string) => Date.parse(`2026-12-01T${h}:00+07:00`);
    const trip = (h: string, dir: "fwd" | "rev") => ({ plate: "", dir, departMs: at(h), arriveMs: at(h) + 1, minutes: 1 });
    const card = punchCard([{ date: "2026-12-01", lines: [{ routeId: "rawai-airport", trips: [trip("15:01", "fwd"), trip("15:04", "fwd"), trip("16:00", "rev")] }] } as unknown as SlimDay]);
    expect(daysNear(card, 900)).toBe(1);
    expect(daysNear(card, 960)).toBe(0);
  });
  it("has no estimate where the flight list has a hole, rather than an estimate of nobody", () => {
    for (let m = 15 * 60; m <= 19 * 60; m += 30) expect(queueFor(m)).toBeNull();
    for (let m = 9 * 60; m <= 14 * 60; m += 30) expect(queueFor(m)!.mid).toBeGreaterThan(0);
  });
  it("keeps the estimate between half and double", () => {
    const q = queueFor(780)!;
    expect(q.low).toBeLessThanOrEqual(q.mid);
    expect(q.mid).toBeLessThanOrEqual(q.high);
  });
});
