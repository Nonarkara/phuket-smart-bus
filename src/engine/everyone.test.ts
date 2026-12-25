import { describe, expect, it } from "vitest";
import roads from "../data/directRoads.json";
import { ARRIVALS, batteryBaht, BACK_FULL, bonusRows, DRIVER_DAYS, concession, busRuns, DAY, DEFAULT_CHOICES, everyone, kerbOf, KINDS, likelyShare, LOADING_MIN, minuteOf, NO_DATA_HOURS, shareToPay, TODAY, whereIs } from "./everyone";
import { AOT_YEAR, DEFAULTS } from "./fleetInvest";

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe("a direct bus every few minutes", () => {
  const day = everyone({ ...DEFAULT_CHOICES, share: 1 });
  const plan = everyone(DEFAULT_CHOICES);
  it("carries every landing passenger once, in seats that exist", () => {
    expect(sum(day.trips.map((t) => t.riders))).toBeCloseTo(sum(ARRIVALS.listed), 3);
    expect(Math.max(...day.trips.map((t) => t.riders))).toBeLessThanOrEqual(KINDS.coach.seats + 1e-6);
  });
  it("holds the day to about half the airport's passengers, landing and leaving", () => {
    expect(day.riders / (AOT_YEAR.passengers / 365)).toBeGreaterThan(0.45);
    expect(day.riders / (AOT_YEAR.passengers / 365)).toBeLessThan(0.55);
  });
  it("sends nobody off before they reach the kerb", () => {
    let out = 0;
    let gone = 0;
    for (let m = 0; m < DAY; m++) {
      out += ARRIVALS.listed[m]!;
      gone += sum(day.trips.filter((t) => t.leaves === m).map((t) => t.riders));
      expect(gone).toBeLessThanOrEqual(out + 1e-6);
    }
  });
  it("keeps the promise: never more than 8 minutes between two buses on a road", () => {
    for (const place of ["patong", "oldtown"] as const) {
      const at = plan.trips.filter((t) => t.place === place).map((t) => t.leaves);
      expect(Math.max(...at.slice(1).map((m, i) => m - at[i]!))).toBeLessThanOrEqual(DEFAULT_CHOICES.headway);
    }
    expect(plan.fleet).toBeLessThan(day.fleet);
    expect(everyone({ ...DEFAULT_CHOICES, headway: 16 }).fleet).toBeLessThan(plan.fleet);
  });
  it("sells no more seats going back than there are", () => {
    expect(plan.goingBack).toBeCloseTo(plan.riders, 3);
    const small = everyone({ ...DEFAULT_CHOICES, share: 1, kind: "small" });
    expect(small.goingBack).toBeLessThanOrEqual(small.trips.length * KINDS.small.seats * BACK_FULL + 1e-6);
  });
  it("leaves more people at the kerb with small buses, and everyone rides in the end", () => {
    const [coach, small] = (["coach", "small"] as const).map((kind) => kerbOf({ ...DEFAULT_CHOICES, kind }));
    expect(small!.left).toBeGreaterThan(coach!.left);
    expect(small!.left).toBeLessThanOrEqual(small!.riders);
    expect(kerbOf({ ...DEFAULT_CHOICES, share: 0.05 }).longestMin).toBeLessThan(8);
  });
  it("brings more riders with a shorter gap, and more in time than at first", () => {
    const [often, seldom] = [8, 30].map((headway) => likelyShare({ ...DEFAULT_CHOICES, headway }));
    expect(often!.soon).toBeGreaterThan(seldom!.soon);
    expect(often!.later).toBeGreaterThan(often!.soon);
    expect(likelyShare({ headway: TODAY.headway, fare: 100, patong: 0 }).later).toBeCloseTo(TODAY.share, 9);
    expect(shareToPay({ ...DEFAULT_CHOICES, headway: 8 })!).toBeGreaterThan(shareToPay({ ...DEFAULT_CHOICES, headway: 20 })!);
  });
  it("repays more easily the longer the right to run", () => {
    const [five, ten] = [5, 10].map((y) => concession(DEFAULT_CHOICES, y));
    expect(ten!.cover).toBeGreaterThan(five!.cover);
    expect(ten!.cover).toBeCloseTo(plan.money.cover!, 6);
  });
  it("counts as out exactly the buses the drawing shows", () => {
    for (const m of [0, 300, day.peak.minute, 1435]) expect(day.trips.filter((t) => whereIs(t, m)).length).toBe(day.busy[m]);
    expect(day.fleet).toBeGreaterThanOrEqual(day.peak.buses);
  });
  it("keeps the day's total when the empty hours are filled", () => {
    expect(sum(ARRIVALS.filled)).toBeCloseTo(sum(ARRIVALS.listed), 3);
    const at = minuteOf(NO_DATA_HOURS[1]! * 60 + 50);
    expect(ARRIVALS.listed[at]).toBeLessThan(ARRIVALS.filled[at]!);
  });
  it("finds people landing when no Smart Bus runs", () => {
    expect(busRuns(minuteOf(60))).toBe(false);
    expect(busRuns(minuteOf(12 * 60))).toBe(true);
    expect(day.outsideHours).toBeGreaterThan(1000);
  });
  it("spends what the kilometres cost, and needs more small buses than coaches", () => {
    const battery = (day.fleet * batteryBaht("coach")) / DEFAULTS.busYears;
    const perKm = DEFAULTS.kwhPerKm * DEFAULTS.kwhBaht + (DEFAULTS.shiftBaht + (4 * DEFAULT_CHOICES.bonus) / DRIVER_DAYS) / 150 + DEFAULTS.repairsPerKm + DEFAULTS.insurancePerKm;
    expect(day.money.years[0]!.running).toBeCloseTo(day.kmPerDay * 365 * perKm + battery, -2);
    expect(everyone({ ...DEFAULT_CHOICES, share: 1, kind: "small" }).fleet).toBeGreaterThan(day.fleet);
  });
  it("pays every driver four bonuses a year out of the fares, and claims nothing back for them", () => {
    const [none, ...some] = bonusRows(DEFAULT_CHOICES);
    expect(none!.day.bonusPerYear).toBe(0);
    for (const { bonus, day: d } of some) {
      // Drivers are whole people on the page, and shares of one in the sum.
      expect(d.bonusPerYear).toBeLessThanOrEqual(d.drivers * 4 * bonus);
      expect(d.bonusPerYear).toBeGreaterThan((d.drivers - 1) * 4 * bonus);
      expect(d.money.years[0]!.running - none!.day.money.years[0]!.running).toBeCloseTo(d.bonusPerYear, -1);
      expect(d.money.years[0]!.fares).toBe(none!.day.money.years[0]!.fares);
      expect(d.money.cover!).toBeLessThan(none!.day.money.cover!);
    }
    expect(bonusRows({ ...DEFAULT_CHOICES, bonus: 12_000 }).map((r) => r.bonus)).toContain(12_000);
  });
  it("pays from some share of the passengers up, and never when the ride is nearly free", () => {
    const at = shareToPay(DEFAULT_CHOICES)!;
    expect(at).toBeGreaterThan(5);
    expect(everyone({ ...DEFAULT_CHOICES, share: at / 100 }).money.value).toBeGreaterThanOrEqual(0);
    expect(shareToPay({ ...DEFAULT_CHOICES, fare: 10 })).toBeNull();
  });
  it("leaves the platform with time to load, on roads as long as the hotel list says", () => {
    expect(whereIs(day.trips[5]!, day.trips[5]!.leaves - LOADING_MIN)).toEqual({ share: 0, south: true });
    expect([roads.patong.km, roads.oldtown.km]).toEqual([37.3, 31.7]);
  });
});
