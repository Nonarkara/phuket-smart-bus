import { exclusionMin } from "./demandSupplyEngine";
import { afterEach, describe, expect, it } from "vitest";
import { applyEdit, baseScenario, busesForGap, CAPTURE_SCALES, gapMidpoint, planDay, tierOne, tierTwo, type Scenario } from "./planner";
import { getFleetScenario, runDayScenario } from "./demandSupplyEngine";
import { getPublishedAirportDepartures } from "./fleetSimulator";
import { getSimulationDay, setSimulationDay } from "./opsFlightSchedule";

const original = getSimulationDay();
afterEach(() => setSimulationDay(original));

const tiny = (over: Partial<Scenario> = {}): Scenario => ({
  dow: 1, source: "published",
  southbound: [480, 540, 660],
  northbound: [{ originDepMin: 500, airportArriveMin: 640 }, { originDepMin: 600, airportArriveMin: 740 }],
  runMin: { fwd: 130, rev: 140 },
  ...over,
});

describe("planner edits", () => {
  it("adds, removes and moves a departure without changing the scenario it was given", () => {
    const s = tiny();
    const added = applyEdit(s, { kind: "add", dir: "fwd", atMin: 600 });
    expect(added.scenario.southbound).toEqual([480, 540, 600, 660]);
    expect(s.southbound).toEqual([480, 540, 660]);
    expect(applyEdit(added.scenario, { kind: "remove", dir: "fwd", atMin: 540 }).scenario.southbound).toEqual([480, 600, 660]);
    expect(applyEdit(s, { kind: "move", dir: "fwd", fromMin: 660, toMin: 600 }).scenario.southbound).toEqual([480, 540, 600]);
  });

  it("a new northbound trip runs the direction's time; a moved one keeps its own", () => {
    const s = tiny();
    const add = applyEdit(s, { kind: "add", dir: "rev", atMin: 700 }).scenario;
    expect(add.northbound.at(-1)).toEqual({ originDepMin: 700, airportArriveMin: 840 });
    const move = applyEdit(s, { kind: "move", dir: "rev", fromMin: 500, toMin: 520 }).scenario;
    expect(move.northbound[0]).toEqual({ originDepMin: 520, airportArriveMin: 660 });
  });

  it("fill-gap puts a departure in the middle of the longest gap, or of the named one", () => {
    const s = tiny(); // gaps: 60, 120
    expect(gapMidpoint(s, "fwd")).toBe(600);
    expect(applyEdit(s, { kind: "fill-gap", dir: "fwd" }).scenario.southbound).toEqual([480, 540, 600, 660]);
    expect(applyEdit(s, { kind: "fill-gap", dir: "fwd", afterMin: 480 }).scenario.southbound).toEqual([480, 510, 540, 660]);
  });

  it("refuses an edit it cannot make, and says why", () => {
    const s = tiny();
    expect(applyEdit(s, { kind: "add", dir: "fwd", atMin: 540 }).error).toMatch(/already a departure/);
    expect(applyEdit(s, { kind: "add", dir: "fwd", atMin: 2000 }).error).toMatch(/outside the day/);
    expect(applyEdit(s, { kind: "remove", dir: "fwd", atMin: 999 }).error).toMatch(/no departure/);
    expect(applyEdit(tiny({ southbound: [480] }), { kind: "remove", dir: "fwd", atMin: 480 }).error).toMatch(/last departure/);
    expect(applyEdit(s, { kind: "move", dir: "fwd", fromMin: 480, toMin: 540 }).error).toMatch(/already a departure/);
    for (const edit of [{ kind: "add", dir: "fwd", atMin: 540 }, { kind: "remove", dir: "fwd", atMin: 999 }] as const) {
      expect(applyEdit(s, edit).scenario).toBe(s);
    }
  });
});

describe("tier one: the timetable's own properties", () => {
  it("average wait follows the gaps; filling the longest gap shortens it", () => {
    const s = tiny(); // fwd gaps 60, 120 → (3600 + 14400) / (2 × 180) = 50
    expect(tierOne(s).fwd).toMatchObject({ departures: 3, gapsMin: [60, 120], longestGapMin: 120 });
    expect(tierOne(s).fwd.averageWaitMin).toBeCloseTo(50, 6);
    const filled = applyEdit(s, { kind: "fill-gap", dir: "fwd" }).scenario; // gaps 60, 60, 60
    expect(tierOne(filled).fwd.averageWaitMin).toBeCloseTo(30, 6);
  });

  it("buses needed for a target gap is the round-trip cycle over the gap", () => {
    expect(busesForGap(tiny({ runMin: { fwd: 130, rev: 147 } }), 30)).toBe(10); // 297 / 30
  });
});

describe("tier two: the engine's demand, as a range", () => {
  it("the published timetable at central capture is the engine's own baseline day", () => {
    for (const dow of [1, 6]) {
      setSimulationDay(dow);
      const s = baseScenario(dow, "published");
      const central = tierTwo(s).central;
      const engine = getFleetScenario(0);
      expect([central.boarded, central.lost]).toEqual([engine.boarded, engine.lost]);
    }
  });

  it("conserves every passenger, direction by direction, at every capture scale and after edits", () => {
    for (const dow of [0, 3, 6]) {
      setSimulationDay(dow);
      let s = baseScenario(dow, "published");
      s = applyEdit(s, { kind: "fill-gap", dir: "fwd" }).scenario;
      s = applyEdit(s, { kind: "remove", dir: "rev", atMin: s.northbound[3]!.originDepMin }).scenario;
      for (const scale of [0, 0.25, 0.5, 1, 1.5, 2, 3]) {
        const r = runDayScenario(dow, { southbound: s.southbound, northbound: s.northbound, captureScale: scale });
        expect(r.inbound.demand, `dow ${dow} ×${scale} inbound`).toBe(r.inbound.boarded + r.inbound.abandoned + r.inbound.waiting);
        expect(r.outbound.demand, `dow ${dow} ×${scale} outbound`).toBe(r.outbound.boarded + r.outbound.lost);
        expect(r.boarded + r.lost).toBe(r.demand);
      }
    }
  });

  it("demand rises with the capture scale, so the band is ordered low ≤ central ≤ high", () => {
    const t = tierTwo(baseScenario(1, "published"));
    expect(t.low.demand).toBeLessThanOrEqual(t.central.demand);
    expect(t.central.demand).toBeLessThanOrEqual(t.high.demand);
    expect(t.low.boarded).toBeLessThanOrEqual(t.high.boarded);
    expect(CAPTURE_SCALES).toEqual({ low: 0.5, central: 1, high: 2 });
  });

  it("a timetable edit moves the result the way the edit says", () => {
    setSimulationDay(1);
    const base = baseScenario(1, "published");
    const fewer = applyEdit(base, { kind: "remove", dir: "fwd", atMin: base.southbound[5]! }).scenario;
    expect(tierTwo(fewer).central.boarded).toBeLessThanOrEqual(tierTwo(base).central.boarded);
  });
});

describe("planDay: three questions, hour by hour", () => {
  const FARE = 100, COST = 2192;
  it("the two ends add up to the hour, and the on-demand trips are whole loads at each end", () => {
    for (const dow of [1, 4]) {
      setSimulationDay(dow);
      const p = planDay(dow, "published", COST, FARE);
      for (const h of p.hours) {
        for (const k of ["low", "central", "high"] as const) {
          expect(h.end.in.missed[k] + h.end.out.missed[k]).toBeCloseTo(h.missed[k], 6);
          expect(h.end.in.residual[k] + h.end.out.residual[k]).toBeCloseTo(h.residual[k], 6);
          expect(h.end.in.onDemandTrips[k] + h.end.out.onDemandTrips[k]).toBe(h.onDemandTrips[k]);
        }
      }
      for (const end of ["in", "out"] as const) {
        expect(p.endTotals[end].missed.central).toBeCloseTo(p.hours.reduce((a, h) => a + h.end[end].missed.central, 0), 6);
      }
      expect(p.endTotals.in.missed.central + p.endTotals.out.missed.central).toBeCloseTo(p.missedTotal.central, 6);
      expect(p.start.southbound.length).toBeLessThanOrEqual(p.recommended.southbound.length);
      expect(p.firstAirportArrivalMin).toBeGreaterThan(0);
    }
  });

  it("hours sum to the day, in every band, and the band is ordered", () => {
    for (const dow of [0, 2, 6]) {
      setSimulationDay(dow);
      const p = planDay(dow, "published", COST, FARE);
      for (const k of ["low", "central", "high"] as const) {
        expect(p.hours.reduce((a, h) => a + h.missed[k], 0)).toBe(p.curve[0]!.missed[k]);
        expect(p.hours.reduce((a, h) => a + h.residual[k], 0)).toBe(p.curve[p.recommendedBuses]!.missed[k]);
      }
      expect(p.missedTotal.low).toBeLessThanOrEqual(p.missedTotal.central);
      expect(p.missedTotal.central).toBeLessThanOrEqual(p.missedTotal.high);
    }
  });
  it("each recommended bus pays for itself at the demand it is judged at; the next one would not", () => {
    setSimulationDay(6);
    const p = planDay(6, "published", COST, FARE);
    for (const key of ["low", "central", "high"] as const) {
      const gain = (k: number) => (p.curve[k]!.boarded[key] - p.curve[k - 1]!.boarded[key]) * FARE;
      const n = p.recommendedBand[key];
      for (let k = 1; k <= n; k++) expect(gain(k)).toBeGreaterThanOrEqual(COST);
      if (n < 24) expect(gain(n + 1)).toBeLessThan(COST);
    }
    expect(p.recommendedBand.low).toBeLessThanOrEqual(p.recommendedBand.central);
    expect(p.recommendedBand.central).toBeLessThanOrEqual(p.recommendedBand.high);
    expect(p.recommendedBuses).toBe(p.recommendedBand.low);
  });
  it("says a band is unsettled exactly when the engine ran out of slots before the demand ran out of riders", () => {
    for (const dow of [0, 1, 6]) {
      const p = planDay(dow, "published", COST, FARE);
      expect(p.scheduleFullAt).toBeGreaterThan(0);
      for (const key of ["low", "central", "high"] as const) {
        expect(p.settled[key]).toBe(p.recommendedBand[key] < p.scheduleFullAt);
      }
      // Past the point the schedule is full, a bigger fleet changes nothing.
      expect(p.curve.at(-1)!.boarded.central).toBe(p.curve[p.scheduleFullAt]!.boarded.central);
    }
  });
  it("on-demand trips are whole bus loads of what is still missed at each end", () => {
    setSimulationDay(6);
    const p = planDay(6, "published", COST, FARE);
    // A bus carries one end's queue, not the airport's and Rawai's together: whole loads at each end.
    for (const h of p.hours) expect(h.onDemandTrips.central).toBe(Math.floor(h.end.in.residual.central / 25) + Math.floor(h.end.out.residual.central / 25));
  });
  it("added buses leave only inside the hours the published timetable runs, and more buses never lengthen a gap", () => {
    for (const dow of [1, 4]) {
      setSimulationDay(dow);
      const pub = getPublishedAirportDepartures();
      const [from, to] = [Math.min(...pub), Math.max(...pub)];
      const p = planDay(dow, "published", COST, FARE);
      const before = tierOne(baseScenario(dow, "published"));
      const after = tierOne(p.recommended);
      for (const m of p.recommended.southbound) {
        expect(m).toBeGreaterThanOrEqual(from);
        expect(m).toBeLessThanOrEqual(to);
      }
      for (const dir of ["fwd", "rev"] as const) {
        expect(after[dir].longestGapMin!).toBeLessThanOrEqual(before[dir].longestGapMin!);
      }
    }
  });
  it("added buses leave only inside the hours the published timetable runs, and more buses never lengthen a gap", () => {
    for (const dow of [1, 4]) {
      setSimulationDay(dow);
      const pub = getPublishedAirportDepartures();
      const [from, to] = [Math.min(...pub), Math.max(...pub)];
      const p = planDay(dow, "published", COST, FARE);
      const before = tierOne(baseScenario(dow, "published"));
      const after = tierOne(p.recommended);
      for (const m of p.recommended.southbound) {
        expect(m).toBeGreaterThanOrEqual(from);
        expect(m).toBeLessThanOrEqual(to);
      }
      for (const dir of ["fwd", "rev"] as const) {
        expect(after[dir].longestGapMin!).toBeLessThanOrEqual(before[dir].longestGapMin!);
      }
    }
  });
});

describe("the planner's room for an added bus follows the headway", () => {
  it("a bus every 30 min leaves a free slot between buses; the old flat ±20 left none", () => {
    const half = Array.from({ length: 29 }, (_, i) => 9 * 60 + i * 30); // 09:00 … 23:00
    const clear = exclusionMin(half);
    expect(clear).toBeLessThan(15);
    // Midway between two departures must be free: 15 min from each neighbour.
    expect(15).toBeGreaterThan(clear);
    // And with the old, sparser timetable the clearance is the old 20.
    expect(exclusionMin([495, 540, 600, 660, 720, 780])).toBe(20);
  });
});

describe("two northbound trips at the same minute", () => {
  // The January 2026 timetable has a 07:45 from Kata Palm and a 07:45 from Rawai.
  const base = tiny({ northbound: [
    { originDepMin: 465, airportArriveMin: 592 },
    { originDepMin: 465, airportArriveMin: 622 },
    { originDepMin: 525, airportArriveMin: 652 },
  ] });
  const arrivals = (e: Parameters<typeof applyEdit>[1]) => applyEdit(base, e).scenario.northbound.map((t) => t.airportArriveMin);

  it("each keeps its own arrival, and an edit touches one of them", () => {
    expect(arrivals({ kind: "add", dir: "rev", atMin: 700 }).slice(0, 3)).toEqual([592, 622, 652]);
    expect(arrivals({ kind: "remove", dir: "rev", atMin: 465 })).toEqual([592, 652]);
    expect(arrivals({ kind: "move", dir: "rev", fromMin: 465, toMin: 480 })).toEqual([592, 637, 652]);
  });
});
