import { describe, expect, it } from "vitest";
import { allowedFrom, busNow, departuresOf, HOLD_MIN, MIN_GAP, nextGap, planAhead, PRINTED, uncovered, type BusNow } from "@shared/dispatch";
import { asDriven, recordedDay, replay, usualRoad } from "./dispatchReplay";
import told from "../data/dispatch.json";

const road = () => 140;
const here = (plate: string, end: "A" | "R", since: number): BusNow => ({ plate, state: "here", end, since, seen: since });

describe("the dispatch rule", () => {
  it("shares one late bus out over the ones before it", () => {
    // Ready at 12:30, 12:40 and 14:00 after a bus at 12:00: three waits of 40, not 30, 10 and 80.
    expect(nextGap(720, [750, 760, 840], "A")).toBe(40);
    expect(nextGap(720, [720, 720, 720], "A")).toBe(MIN_GAP);
  });

  it("does not count a bus that is ready only after the last printed departure", () => {
    const close = PRINTED.R.at(-1)!;
    expect(nextGap(close - 100, [close - 90, close - 60, close + 40], "R")).toBe(50);
  });

  it("never sends a bus before a printed time, nor long after one", () => {
    expect(allowedFrom("A", 841)).toBe(841); // 14:01, printed 14:00
    expect(allowedFrom("A", 857)).toBe(870); // 14:17 waits for 14:30
    expect(allowedFrom("A", PRINTED.A.at(-1)! + HOLD_MIN + 1)).toBeNull();
    const sends = planAhead({ now: 800, last: { A: 780, R: 770 }, rest: 45, road, buses: [here("a", "A", 700), here("b", "A", 760), here("c", "R", 740)] });
    for (const s of sends) expect(s.at - s.printed).toBeGreaterThanOrEqual(0);
    for (const s of sends) expect(s.at - s.printed).toBeLessThanOrEqual(HOLD_MIN);
    for (const s of sends) expect(s.at).toBeGreaterThanOrEqual(s.ready);
  });

  it("sends the bus that has stood longest, and counts it again at the other end", () => {
    const sends = planAhead({ now: 800, last: { A: 760, R: null }, rest: 30, road, buses: [here("young", "A", 765), here("old", "A", 700)], ahead: 300 });
    expect(sends[0]).toMatchObject({ plate: "old", end: "A", later: false });
    expect(sends.find((s) => s.end === "R")).toMatchObject({ plate: "old", later: true });
  });

  it("names the printed times no bus leaves for", () => {
    expect(uncovered("A", [], 840, 905)).toEqual([870, 900]);
  });
});

describe("reading one bus", () => {
  const drive = (from: number, a: number, b: number): [number, number][] => Array.from({ length: 28 }, (_, i) => [from + i * 5, a + ((b - a) * i) / 27]);
  it("knows a bus on the road, and when it gets there", () => {
    const bus = busNow("x", drive(600, 0.2, 54).slice(0, 15), 54.25, 671, road)!;
    expect(bus).toMatchObject({ state: "coming", end: "R" });
    if (bus.state === "coming") expect(Math.abs(bus.arrives - 735)).toBeLessThan(12);
  });
  it("knows a bus at its waiting place near the airport has not left", () => {
    const points: [number, number][] = [...drive(600, 54, 0.5), [738, 0.4], [742, 1.8], [744, 2.4]];
    expect(busNow("x", points, 54.25, 790, road)).toMatchObject({ state: "here", end: "A" });
  });
  it("does not count on a bus gone silent on the road", () => {
    expect(busNow("x", drive(600, 0.2, 54).slice(0, 10), 54.25, 700, road)).toMatchObject({ state: "silent" });
  });
  it("counts a departure the tracker missed when the run was seen", () => {
    expect(departuresOf(drive(600, 0.2, 54), 54.25, [])).toEqual([{ at: 600, end: "A" }]);
  });
});

describe("the recorded days, driven again", () => {
  it("keeps every run", () => {
    const back = (from: number, a: number, b: number): [number, number][] => Array.from({ length: 28 }, (_, i) => [from + i * 5, a + ((b - a) * i) / 27]);
    const day = recordedDay("2026-12-01", 54.25, [540, 600, 720].map((t, i) => ({ plate: `p${i}`, points: [...back(t, 0.2, 54), ...back(t + 200, 54, 0.2)] })), []);
    const was = asDriven(day), by = replay(day, usualRoad([day]), 45);
    expect([by.A.length, by.R.length]).toEqual([was.A.length, was.R.length]);
  });
  it("the page's figures add up from the days it draws", () => {
    const { days, all, unseen, tuned } = told;
    expect(days).toHaveLength(all.days);
    expect(unseen.days + tuned.days).toBe(all.days);
    for (const d of days) for (const rest of ["30", "45", "60"] as const) expect(d.by[rest].A.length + d.by[rest].R.length).toBe(d.was.A.length + d.was.R.length);
    for (const r of Object.values(all.rest)) expect(r.fewer + r.same + r.more).toBe(all.days);
  });
});
