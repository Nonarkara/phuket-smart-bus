/**
 * The money behind adding buses to the airport line, for a bank and for the
 * island. Riders come from fleetCurve.json (modelled from flights, on the days
 * the trackers recorded); running costs from tripCost.ts; everything else is an
 * input below with where it came from. Constant prices: no inflation in it.
 *
 * Two different questions, never mixed:
 *   - the bank's: does the bus repay its loan and its owner from fares alone?
 *   - the island's: is what riders save, and the CO₂, worth more than it costs?
 */
import curveJson from "../data/fleetCurve.json";
import { ASSUMED, DIESEL, loanPayment, SEATS, TRIP_KM } from "./tripCost";
import { ROUND_TRIPS_PER_BUS } from "./fleetCurve";

export type FleetCurve = {
  built: string;
  record: { from: string; to: string; days: number };
  /** `atOnce` = the most on the road together; `buses` = different buses in the day. */
  today: { atOnce: number; buses: number; southbound: number; northbound: number };
  published: { buses: number; southbound: number; northbound: number };
  scales: number[];
  /** The same search on the flight list with its empty hours filled from their neighbours. */
  filled: Runs;
} & Runs;
type Runs = {
  /** Passengers a day in the flights this was run on. */
  modelPassengersPerDay: number;
  curves: Record<Service, { riders: number[]; waitMin: number[]; gapMin: number[] }[]>;
};
/** The flight list has no arrivals or no departures in some daytime hours. `filled` gives those hours their neighbours' flights. */
export type Flights = "listed" | "filled";
/**
 * What the buses are added to. `recorded` is the trips the trackers saw finished,
 * which is the least that ran, so it flatters a new bus. `timetable` is every
 * published trip run, the most that can have run, so it is hard on one.
 */
export type Service = "recorded" | "timetable";
export const CURVE: FleetCurve = curveJson;
export const MAX_ADDED = CURVE.curves.recorded[0]!.riders.length - 1;
/** Buses the published timetable needs on the road at once, counted as /opsim/day counts them. */
export const FLEET_TODAY = CURVE.published.buses;

/** AOT, Air Traffic Report 2025: Phuket's passengers in the year, both ways. */
export const AOT_YEAR = { passengers: 17_474_051, year: 2025 };
/** The engine already scales its flight list to the airport's average day. A list with its gaps filled carries more passengers, so it is brought back to the same total. */
const sameTotal = (runs: Runs) => CURVE.modelPassengersPerDay / runs.modelPassengersPerDay;
export const curveFor = (i: Inputs, curve = CURVE): FleetCurve => (i.flights === "filled" ? { ...curve, ...curve.filled } : curve);

export type Power = "diesel" | "electric";

export type Inputs = {
  service: Service;
  flights: Flights;
  power: Power;
  /** Riders against the model: 0.5 is half of it, 2 is double. */
  demand: number;
  fare: number;
  busBaht: Record<Power, number>;
  /** Electric only: a share of a charger, for each bus. */
  chargerBaht: number;
  loanShare: number;
  loanPct: number;
  loanYears: number;
  busYears: number;
  dieselBaht: number;
  kmPerLitre: number;
  kwhPerKm: number;
  kwhBaht: number;
  shiftBaht: number;
  repairsPerKm: number;
  insurancePerKm: number;
  daysPerYear: number;
  ownerPct: number;
  taxPct: number;
  cover: number;
  elasticity: number;
  taxiBaht: number;
  perTaxi: number;
  carKm: number;
  carKgPerKm: number;
  carbonBaht: number;
};

/** Emission factors: fixed, because they are published and not ours to choose. */
export const KG_PER_LITRE = 2.7406;
export const KG_PER_KWH = 0.475;

export const DEFAULTS: Inputs = {
  service: "timetable",
  flights: "listed",
  power: "electric",
  demand: 1,
  fare: 100,
  busBaht: { diesel: ASSUMED.busBaht, electric: 5_000_000 },
  chargerBaht: 500_000,
  loanShare: 65,
  loanPct: ASSUMED.loanPct,
  loanYears: ASSUMED.loanYears,
  busYears: 10,
  dieselBaht: DIESEL.baht,
  kmPerLitre: ASSUMED.kmPerLitre,
  kwhPerKm: 1.15,
  kwhBaht: 3.95,
  shiftBaht: ASSUMED.shiftBaht,
  repairsPerKm: ASSUMED.repairsPerKm,
  insurancePerKm: ASSUMED.insurancePerKm,
  daysPerYear: 350,
  ownerPct: 10,
  taxPct: 20,
  cover: 1.3,
  elasticity: 0.5,
  taxiBaht: 800,
  perTaxi: 2,
  carKm: 28,
  carKgPerKm: 0.16,
  carbonBaht: 200,
};

/** The engine fills 25-seat buses. Phuket's own electric buses hold 23, so one carries that much less. */
export const SEATS_OF: Record<Power, number> = { diesel: SEATS, electric: 23 };

export const KM_PER_BUS_DAY = 2 * ROUND_TRIPS_PER_BUS * TRIP_KM;

// ── riders ────────────────────────────────────────────────────────────────

const between = (a: number, b: number, t: number) => a + (b - a) * t;

/** How strong demand is against the engine's own busy day, once the year, the rider case and the fare are in it. */
export function demandScale(i: Inputs, curve = curveFor(i)): number {
  return i.demand * sameTotal(curve) * (i.fare / 100) ** -i.elasticity;
}

/** A row of the curve at any strength of demand, read between the two nearest that were run. */
export function curveAt(scale: number, key: "riders" | "waitMin" | "gapMin", service: Service, curve = CURVE): number[] {
  const s = Math.min(curve.scales.at(-1)!, Math.max(curve.scales[0]!, scale));
  const hi = Math.max(1, curve.scales.findIndex((x) => x >= s));
  const t = (s - curve.scales[hi - 1]!) / (curve.scales[hi]! - curve.scales[hi - 1]!);
  const rows = curve.curves[service];
  return rows[hi - 1]![key].map((v, n) => between(v, rows[hi]![key][n]!, t));
}

// ── one bus ───────────────────────────────────────────────────────────────

export type RunningCost = { energy: number; driver: number; repairs: number; insurance: number; total: number };

/** What one bus costs to drive for a year, in baht. */
export function runningCost(i: Inputs): RunningCost {
  const km = KM_PER_BUS_DAY * i.daysPerYear;
  const energy = km * (i.power === "diesel" ? i.dieselBaht / i.kmPerLitre : i.kwhPerKm * i.kwhBaht);
  const driver = km * (i.shiftBaht / ASSUMED.shiftKm);
  const repairs = km * i.repairsPerKm;
  const insurance = km * i.insurancePerKm;
  return { energy, driver, repairs, insurance, total: energy + driver + repairs + insurance };
}

export const busPrice = (i: Inputs) => i.busBaht[i.power] + (i.power === "electric" ? i.chargerBaht : 0);

const presentValue = (flows: number[], pct: number) => flows.reduce((a, f, y) => a + f / (1 + pct / 100) ** y, 0);

/** The rate at which the flows are worth nothing. Null when they never pay back. */
export function rateOfReturn(flows: number[]): number | null {
  if (flows.reduce((a, f) => a + f, 0) <= 0 || flows[0]! >= 0) return null;
  let [lo, hi] = [0, 1000];
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    if (presentValue(flows, mid) > 0) lo = mid;
    else hi = mid;
  }
  return lo;
}

// ── a fleet's ten years ───────────────────────────────────────────────────

export type Year = { year: number; fares: number; running: number; operating: number; interest: number; repaid: number; tax: number; cash: number; owed: number };

export type Case = {
  added: number;
  ridersPerDay: number;
  ridersPerYear: number;
  capital: number;
  loan: number;
  ownMoney: number;
  years: Year[];
  /** Cash after running costs and tax over loan payments, in its worst year. Null without a loan. */
  cover: number | null;
  /** Present value to the owner, after the owner's own return. */
  value: number;
  /** The owner's yearly return. */
  ownerReturn: number | null;
  /** The whole purchase's yearly return before tax and loan. */
  projectReturn: number | null;
  /** Years until the owner's money is back. Null when it never is. */
  paybackYears: number | null;
};

/** Straight-line over five years: the Thai tax ceiling for vehicles is 20% a year. Losses carry forward five years. */
const WRITE_OFF_YEARS = 5;
const CARRY_YEARS = 5;

/** The added buses as a business of their own, from the fares of the riders they add. */
export function financeOf(i: Inputs, added: number, ridersPerDay: number): Case {
  const ridersPerYear = ridersPerDay * i.daysPerYear;
  const capital = added * busPrice(i);
  const loan = (capital * i.loanShare) / 100;
  const ownMoney = capital - loan;
  const fares = ridersPerYear * i.fare;
  const running = added * runningCost(i).total;
  const operating = fares - running;
  const monthly = loan ? loanPayment(loan, i.loanPct, i.loanYears) : 0;
  let owed = loan;
  const losses: { year: number; left: number }[] = [];
  const years = Array.from({ length: i.busYears }, (_, k): Year => {
    const year = k + 1;
    let interest = 0;
    let repaid = 0;
    if (year <= i.loanYears) {
      for (let m = 0; m < 12; m++) {
        const due = (owed * i.loanPct) / 1200;
        interest += due;
        repaid += monthly - due;
        owed -= monthly - due;
      }
    }
    if (owed < 0.5) owed = 0;
    let profit = operating - interest - (year <= WRITE_OFF_YEARS ? capital / WRITE_OFF_YEARS : 0);
    if (profit < 0) losses.push({ year, left: -profit });
    else
      for (const l of losses) {
        if (year - l.year > CARRY_YEARS) continue;
        const used = Math.min(l.left, profit);
        l.left -= used;
        profit -= used;
      }
    const tax = (Math.max(0, profit) * i.taxPct) / 100;
    return { year, fares, running, operating, interest, repaid, tax, cash: operating - interest - repaid - tax, owed };
  });
  const flows = [-ownMoney, ...years.map((y) => y.cash)];
  let sum = -ownMoney;
  let paybackYears: number | null = null;
  for (const y of years) {
    if (paybackYears === null && sum + y.cash >= 0 && added > 0) paybackYears = y.year - 1 + -sum / y.cash;
    sum += y.cash;
  }
  const covers = years.filter((y) => y.interest + y.repaid > 0).map((y) => (y.operating - y.tax) / (y.interest + y.repaid));
  return {
    added,
    ridersPerDay,
    ridersPerYear,
    capital,
    loan,
    ownMoney,
    years,
    cover: covers.length ? Math.min(...covers) : null,
    value: presentValue(flows, i.ownerPct),
    ownerReturn: rateOfReturn(flows),
    projectReturn: rateOfReturn([-capital, ...years.map((y) => y.operating)]),
    paybackYears: sum >= 0 ? paybackYears : null,
  };
}

/** Riders a day one bus must add for its fares to pay for it, its loan, its tax and its owner. */
export function ridersToPay(i: Inputs): number {
  let [lo, hi] = [0, 2000];
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (financeOf(i, 1, mid).value < 0) lo = mid;
    else hi = mid;
  }
  return hi;
}

// ── the island's side ─────────────────────────────────────────────────────

/** What an added rider saves, counted at half: some riders would barely have switched (the rule of a half). */
export const riderGain = (i: Inputs) => Math.max(0, i.taxiBaht / i.perTaxi - i.fare) / 2;

/** Tonnes of CO₂ a year kept out of the air: taxis not driven, less what the added buses emit. */
export function co2Saved(i: Inputs, added: number, ridersPerYear: number, power: Power = i.power): number {
  const cars = (ridersPerYear / i.perTaxi) * i.carKm * i.carKgPerKm;
  const perKm = power === "diesel" ? KG_PER_LITRE / i.kmPerLitre : i.kwhPerKm * KG_PER_KWH;
  return (cars - added * KM_PER_BUS_DAY * i.daysPerYear * perKm) / 1000;
}

export type Bus = {
  /** 1 is the first bus added. */
  n: number;
  /** Riders a day only this bus adds. */
  riders: number;
  /** Baht a year. */
  fares: number;
  savings: number;
  carbon: number;
};

export type Plan = {
  inputs: Inputs;
  /** Buses added, from none to MAX_ADDED: the money of each choice. */
  cases: Case[];
  buses: Bus[];
  /** Fares a year at which one bus pays for everything, its owner included. */
  yearlyCost: number;
  waitMin: number[];
  gapMin: number[];
  /** The sweet spot: the last bus whose own riders pay for it, with the whole loan covered. 0 when the first does not. */
  best: number;
  /** The most buses whose loan is still covered. */
  bankLimit: number;
  /** The last bus that brings the island more than it costs. */
  islandLimit: number;
};

/** A bus within 2% of paying for itself counts as paying. Riders are known far less closely than that. */
export const NEAR_ENOUGH = 0.98;

/** Do these buses, taken together, pay their loan, their tax and their owner? */
export function pays(i: Inputs, c: Case): boolean {
  if (!c.added) return false;
  return (c.cover === null || c.cover >= i.cover) && financeOf(i, c.added, c.ridersPerDay / NEAR_ENOUGH).value >= 0;
}

export function planOf(i: Inputs, base = CURVE): Plan {
  const curve = curveFor(i, base);
  const scale = demandScale(i, curve);
  const all = curveAt(scale, "riders", i.service, curve);
  const riders = all.map((r) => ((r - all[0]!) * SEATS_OF[i.power]) / SEATS);
  const cases = riders.map((r, n) => financeOf(i, n, r));
  const yearlyCost = ridersToPay(i) * i.daysPerYear * i.fare;
  const buses = riders.slice(1).map((r, k): Bus => {
    const mine = r - riders[k]!;
    const year = mine * i.daysPerYear;
    return { n: k + 1, riders: mine, fares: year * i.fare, savings: year * riderGain(i), carbon: co2Saved(i, 1, year) * i.carbonBaht };
  });
  const covered = (c: Case) => c.added === 0 || c.cover === null || c.cover >= i.cover;
  const top = (score: (n: number) => number) => cases.reduce((a, _, n) => (score(n) > score(a) ? n : a), 0);
  const island = [0];
  for (const b of buses) island.push(island.at(-1)! + b.fares + b.savings + b.carbon - yearlyCost);
  let best = 0;
  while (buses[best] && buses[best]!.fares >= yearlyCost * NEAR_ENOUGH && covered(cases[best + 1]!)) best++;
  return {
    inputs: i,
    cases,
    buses,
    yearlyCost,
    waitMin: curveAt(scale, "waitMin", i.service, curve),
    gapMin: curveAt(scale, "gapMin", i.service, curve),
    best,
    bankLimit: cases.reduce((a, c, n) => (n > 0 && covered(c) ? n : a), 0),
    islandLimit: top((n) => island[n]!),
  };
}

/** What the buses past the bank's number cost a year that their fares do not bring back. */
export function supportNeeded(p: Plan, added: number): { perYear: number; riders: number; perRider: number } {
  const past = p.buses.slice(p.best, added);
  const perYear = past.reduce((a, b) => a + p.yearlyCost - b.fares, 0);
  const riders = past.reduce((a, b) => a + b.riders, 0) * p.inputs.daysPerYear;
  return { perYear: Math.max(0, perYear), riders, perRider: riders ? Math.max(0, perYear) / riders : 0 };
}

/** The lowest fare, to the baht, at which these buses cover their loan and pay their owner. Null above ฿300. */
export function fareNeeded(i: Inputs, added: number): number | null {
  if (!added) return null;
  for (let fare = 50; fare <= 300; fare++) {
    const next = { ...i, fare };
    const all = curveAt(demandScale(next), "riders", i.service, curveFor(next));
    const c = financeOf(next, added, ((all[added]! - all[0]!) * SEATS_OF[i.power]) / SEATS);
    if (pays(next, c)) return fare;
  }
  return null;
}

export type Stress = { label: string; change: Partial<Inputs> | ((i: Inputs) => Partial<Inputs>) };
/** One thing goes wrong at a time. */
export const STRESSES: Stress[] = [
  { label: "Half the riders come", change: (i) => ({ demand: i.demand / 2 }) },
  { label: "Energy costs 30% more", change: (i) => ({ dieselBaht: i.dieselBaht * 1.3, kwhBaht: i.kwhBaht * 1.3 }) },
  { label: "The loan costs 2 points more", change: (i) => ({ loanPct: i.loanPct + 2 }) },
  { label: "The buses cost 20% more", change: (i) => ({ busBaht: { diesel: i.busBaht.diesel * 1.2, electric: i.busBaht.electric * 1.2 } }) },
  { label: "Drivers cost 20% more", change: (i) => ({ shiftBaht: i.shiftBaht * 1.2 }) },
];

export function stressed(i: Inputs, added: number): { label: string; result: Case; best: number }[] {
  return STRESSES.map(({ label, change }) => {
    const next = { ...i, ...(typeof change === "function" ? change(i) : change) };
    const p = planOf(next);
    return { label, result: p.cases[added]!, best: p.best };
  });
}
