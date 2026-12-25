/**
 * The case for a development bank, kept as two separate sums:
 *   - cash: fares against buses, driving, loan and tax (everyone.ts). Only this repays the loan.
 *   - the country: things people stop spending or suffering. Nobody pays it to the bus company.
 *
 * In the second sum a fare is not a gain: it only moves from a rider to the
 * company. Neither is the part of a taxi price above what the trip costs to
 * drive. What counts is driving that no longer happens. Delay to other drivers,
 * missed flights and ambulances are left out of the sum, because Phuket has no
 * measurement of them; so the result is on the low side there.
 */
import { DEFAULTS, rateOfReturn } from "./fleetInvest";
import { BAHT_PER_USD, busRuns, everyone, PLACES, ROAD, type Choices, type Everyone, type Shock } from "./everyone";

export type CaseId = "low" | "middle" | "high" | "all";
/** Low is this site's own model of who takes the bus today. Middle is Stansted's buses in 2024, High is Bristol's in 2019: airports where the bus is a real choice. */
export const CASES: { id: CaseId; name: string; share: number }[] = [
  { id: "low", name: "Low", share: 0.05 },
  { id: "middle", name: "Middle", share: 0.15 },
  { id: "high", name: "High", share: 0.2 },
  { id: "all", name: "Everyone", share: 1 },
];

/** ADB's lowest acceptable economic return, and its discount rate: 9% a year (Guidelines for the Economic Analysis of Projects, 2017). */
export const ADB_HURDLE_PCT = 9;
/** Department of Highways, 2024: killed and injured on Phuket's national highways for every 100 million vehicle-kilometres. */
export const HIGHWAY_2024 = { deaths: 14, injured: 111, deathRate: 0.75, injuryRate: 5.92 };
/** Kilometres driven on those highways in the year, from the two figures above. */
export const HIGHWAY_KM = (HIGHWAY_2024.injured / HIGHWAY_2024.injuryRate) * 1e8;
/** What Thais would pay to prevent one road death (TDRI, 2017). */
export const LIFE_BAHT = 10_000_000;
/** An ADB project approved with US$57 a tonne for 2024, rising 2% a year. */
export const CARBON_USD = 57 * 1.02 ** 2;
export const CARBON_GROWTH = 1.02;
/** Assumed: the bus is slower door to door, an hour is worth this, and the last stretch costs this. */
export const LONGER_MIN = 20;
export const HOUR_BAHT = 200;
export const LAST_LEG_BAHT = 50;

/** The 2014 meter tariff without the airport fee: what a taxi trip costs to drive, driver included. */
export const taxiCost = (km: number) => 50 + 12 * Math.min(13, Math.max(0, km - 2)) + 10 * Math.max(0, km - 15);

export type Gains = {
  /** Baht in the first full year. */
  taxis: number;
  lives: number;
  carbon: number;
  slower: number;
  lastLeg: number;
  running: number;
  deaths: number;
  injuries: number;
  /** Vehicle-kilometres a year taken off the roads, after the buses' own. */
  km: number;
  /** Economic return, percent a year. Null when the gains never cover the cost. */
  returnPct: number | null;
  /** Worth today at ADB's rate, after all costs. */
  worth: number;
};

export function gainsOf(day: Everyone, shock: Shock = {}): Gains {
  const part = { patong: day.choices.patong, oldtown: 1 - day.choices.patong };
  const km = (day.taxiKm - day.kmPerDay) * 365;
  const riders = (day.riders + day.goingBack) * 365;
  const deaths = (km / 1e8) * HIGHWAY_2024.deathRate;
  const year = {
    taxis: PLACES.reduce((a, p) => a + day.taxiTrips * part[p] * taxiCost(ROAD[p].km), 0) * 365,
    lives: deaths * LIFE_BAHT,
    carbon: day.co2 * CARBON_USD * BAHT_PER_USD,
    slower: (riders * LONGER_MIN * HOUR_BAHT) / 60,
    lastLeg: riders * LAST_LEG_BAHT,
    running: day.money.years.at(-1)!.running,
  };
  const ramp = shock.rampMonths ?? 0;
  const flows = [-day.money.capital];
  for (let y = 0; y < DEFAULTS.busYears; y++) {
    const months = Array.from({ length: 12 }, (_, m) => (ramp ? Math.min(1, (y * 12 + m + 1) / ramp) : 1));
    const here = months.reduce((a, v) => a + v, 0) / 12;
    flows.push((year.taxis + year.lives + year.carbon * CARBON_GROWTH ** y - year.slower - year.lastLeg) * here - year.running);
  }
  return {
    ...year, deaths, km, injuries: (km / 1e8) * HIGHWAY_2024.injuryRate,
    returnPct: rateOfReturn(flows),
    worth: flows.reduce((a, f, y) => a + f / (1 + ADB_HURDLE_PCT / 100) ** y, 0),
  };
}

export type Row = { day: Everyone; gains: Gains };
export const rowOf = (choices: Choices, shock?: Shock): Row => {
  const day = everyone(choices, shock);
  return { day, gains: gainsOf(day, shock) };
};
export const isNight = (minute: number) => !busRuns(minute);

export function shocksOf(choices: Choices): { label: string; row: Row }[] {
  return [
    { label: "As set above", row: rowOf(choices) },
    { label: "Half the riders", row: rowOf({ ...choices, share: choices.share / 2 }) },
    { label: "Half as many ride back", row: rowOf({ ...choices, back: choices.back / 2 }) },
    { label: "Buses cost 25% more", row: rowOf(choices, { price: 1.25 }) },
    { label: "Driving costs 25% more", row: rowOf(choices, { running: 1.25 }) },
    { label: "No riders at first, all in 3 years", row: rowOf(choices, { rampMonths: 36 }) },
  ];
}
