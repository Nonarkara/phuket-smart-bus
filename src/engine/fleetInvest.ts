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
  curves: Record<Service, { riders: number[]; fromAirport: number[]; waitMin: number[]; gapMin: number[] }[]>;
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
  /** Share of the purchase someone gives and never gets back. */
  grantShare: number;
  loanShare: number;
  loanPct: number;
  loanYears: number;
  /** Years at the start when only interest is paid. */
  graceYears: number;
  busYears: number;
  dieselBaht: number;
  kmPerLitre: number;
  kwhPerKm: number;
  kwhBaht: number;
  shiftBaht: number;
  repairsPerKm: number;
  insurancePerKm: number;
  daysPerYear: number;
  /** Months until all the modelled riders have found the added buses. 0 is from the first day. */
  rampMonths: number;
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
  grantShare: 0,
  loanShare: 65,
  loanPct: ASSUMED.loanPct,
  loanYears: ASSUMED.loanYears,
  graceYears: 0,
  busYears: 10,
  dieselBaht: DIESEL.baht,
  kmPerLitre: ASSUMED.kmPerLitre,
  kwhPerKm: 1.15,
  kwhBaht: 3.95,
  shiftBaht: ASSUMED.shiftBaht,
  repairsPerKm: ASSUMED.repairsPerKm,
  insurancePerKm: ASSUMED.insurancePerKm,
  daysPerYear: 350,
  rampMonths: 0,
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
export function curveAt(scale: number, key: "riders" | "fromAirport" | "waitMin" | "gapMin", service: Service, curve = CURVE): number[] {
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
  /** The price of the buses and chargers. Grant, loan and own money add up to it. */
  capital: number;
  grant: number;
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

/** The share of the modelled riders who have found the added buses by month `m`, counted from 0. */
const found = (i: Inputs, m: number) => (i.rampMonths > 0 ? Math.min(1, (m + 1) / i.rampMonths) : 1);

/** A loan never runs longer than the buses it bought. After the grace years it is paid in level months. */
function loanPlan(i: Inputs, loan: number) {
  const loanMonths = 12 * Math.min(i.loanYears, i.busYears);
  const graceMonths = Math.min(12 * i.graceYears, loanMonths - 12);
  return { loanMonths, graceMonths, monthly: loan ? loanPayment(loan, i.loanPct, (loanMonths - graceMonths) / 12) : 0 };
}

/** What the lender is paid each month once the interest-only years are over. */
export const loanMonthly = (i: Inputs, loan: number) => loanPlan(i, loan).monthly;

/** The added buses as a business of their own, from the fares of the riders they add. */
export function financeOf(i: Inputs, added: number, ridersPerDay: number): Case {
  const ridersPerYear = ridersPerDay * i.daysPerYear;
  const capital = added * busPrice(i);
  const grant = (capital * i.grantShare) / 100;
  const toFind = capital - grant;
  const loan = (toFind * i.loanShare) / 100;
  const ownMoney = toFind - loan;
  const running = added * runningCost(i).total;
  const { loanMonths, graceMonths, monthly } = loanPlan(i, loan);
  let owed = loan;
  const losses: { year: number; left: number }[] = [];
  const years = Array.from({ length: i.busYears }, (_, k): Year => {
    const year = k + 1;
    let interest = 0;
    let repaid = 0;
    let fares = 0;
    for (let m = k * 12; m < year * 12; m++) {
      fares += (ridersPerYear * i.fare * found(i, m)) / 12;
      if (m >= loanMonths) continue;
      const due = (owed * i.loanPct) / 1200;
      const back = m < graceMonths ? 0 : monthly - due;
      interest += due;
      repaid += back;
      owed -= back;
    }
    if (owed < 0.5) owed = 0;
    const operating = fares - running;
    let profit = operating - interest - (year <= WRITE_OFF_YEARS ? toFind / WRITE_OFF_YEARS : 0);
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
    grant,
    loan,
    ownMoney,
    years,
    cover: covers.length ? Math.min(...covers) : null,
    value: presentValue(flows, i.ownerPct),
    ownerReturn: rateOfReturn(flows),
    projectReturn: rateOfReturn([-toFind, ...years.map((y) => y.operating)]),
    paybackYears: sum >= 0 ? paybackYears : null,
  };
}

// ── when it turns to profit ───────────────────────────────────────────────

export type CostPart = "purchase" | "energy" | "driver" | "repairs" | "insurance" | "interest" | "tax";
export const COST_PARTS: CostPart[] = ["purchase", "energy", "driver", "repairs", "insurance", "interest", "tax"];
/** Everything earned and everything spent up to the end of a year. Year 0 is the day the buses are bought. */
export type Running = { year: number; fares: number; spent: Record<CostPart, number>; total: number };

export type Profit = {
  sofar: Running[];
  /** The month the fares have paid for everything: the buses, driving them, interest and tax. Null when the buses wear out first. */
  month: number | null;
  /** Round trips driven by then, by all the added buses. */
  roundTrips: number | null;
  roundTripsPerYear: number;
};

export function profitOf(i: Inputs, c: Case): Profit {
  const parts = runningCost(i);
  const sofar: Running[] = [{ year: 0, fares: 0, spent: { purchase: c.capital - c.grant, energy: 0, driver: 0, repairs: 0, insurance: 0, interest: 0, tax: 0 }, total: c.capital - c.grant }];
  for (const y of c.years) {
    const old = sofar.at(-1)!;
    const spent = { ...old.spent, interest: old.spent.interest + y.interest, tax: old.spent.tax + y.tax };
    for (const p of ["energy", "driver", "repairs", "insurance"] as const) spent[p] += c.added * parts[p];
    sofar.push({ year: y.year, fares: old.fares + y.fares, spent, total: old.total + y.running + y.interest + y.tax });
  }
  const roundTripsPerYear = c.added * ROUND_TRIPS_PER_BUS * i.daysPerYear;
  let month: number | null = null;
  // The last crossing: a year's tax can take the total back under water.
  for (let k = 1; k < sofar.length; k++) {
    const [a, b] = [sofar[k - 1]!, sofar[k]!].map((v) => v.fares - v.total) as [number, number];
    if (a < 0 && b >= 0) month = Math.ceil(12 * (k - 1 + -a / (b - a)));
  }
  const end = sofar.at(-1)!;
  if (!c.added || end.fares < end.total) month = null;
  return { sofar, month, roundTrips: month === null ? null : (roundTripsPerYear * month) / 12, roundTripsPerYear };
}

/** What one more bus changes over the years a bus lasts. */
export type OneMore = {
  /** 1 is the first bus added. */
  n: number;
  riders: number;
  /** Its share of the price, after any grant. */
  price: number;
  /** The price, driving it, interest and tax. */
  spent: number;
  back: number;
  /** Back less spent. The rows add up to the ten-year chart. */
  left: number;
};
/** Each added bus on its own: everything spent and earned with it, less the same without it. */
export function oneMore(i: Inputs, cases: Case[]): OneMore[] {
  const ends = cases.map((c) => profitOf(i, c).sofar.at(-1)!);
  return cases.slice(1).map((c, k) => {
    const [without, end] = [ends[k]!, ends[k + 1]!];
    const spent = end.total - without.total;
    const back = end.fares - without.fares;
    return { n: c.added, riders: c.ridersPerDay - cases[k]!.ridersPerDay, price: end.spent.purchase - without.spent.purchase, spent, back, left: back - spent };
  });
}
/** Add buses until the next one would bring back less than it costs. */
export const stopAt = (rows: OneMore[]) => {
  const first = rows.findIndex((r) => r.left < 0);
  return first < 0 ? rows.length : first;
};

// ── the lender's side ─────────────────────────────────────────────────────

export type LenderId = "small" | "big" | "development";
export type Terms = Pick<Inputs, "grantShare" | "loanShare" | "loanPct" | "loanYears" | "graceYears" | "cover">;
/** Three kinds of lender, with typical terms. Not offers from any bank; the page says where each figure is from. */
export const LENDERS: Record<LenderId, Terms> = {
  small: { grantShare: 0, loanShare: 50, loanPct: 10.67, loanYears: 4, graceYears: 0, cover: 1.3 },
  big: { grantShare: 0, loanShare: DEFAULTS.loanShare, loanPct: DEFAULTS.loanPct, loanYears: DEFAULTS.loanYears, graceYears: 0, cover: DEFAULTS.cover },
  development: { grantShare: 25, loanShare: 80, loanPct: 3, loanYears: 10, graceYears: 2, cover: 1.1 },
};

export type LoanBook = {
  lent: number;
  /** What the bank gets back in all, interest and loan. */
  received: number;
  /** Received less lent: what it earned, or lost when below 0. */
  gain: number;
  /** Still unpaid when the buses wear out. */
  unpaid: number;
  /** Months the company could not pay in full. */
  lateMonths: number;
  /** The month the bank has its own money back. Null when it never does. */
  backMonth: number | null;
  /** What was still out at the end of each year. */
  out: number[];
};

/**
 * What the lender really gets: each month the company can pay no more than its
 * fares leave after driving and tax. What it cannot pay is carried forward with
 * interest until the buses wear out. Nobody else steps in.
 */
export function loanBook(i: Inputs, c: Case): LoanBook {
  const { loanMonths, graceMonths, monthly } = loanPlan(i, c.loan);
  const running = (c.added * runningCost(i).total) / 12;
  let [owed, due, received, lateMonths] = [c.loan, 0, 0, 0];
  let backMonth: number | null = null;
  const out: number[] = [];
  for (let m = 0; m < i.busYears * 12; m++) {
    const interest = (owed * i.loanPct) / 1200;
    owed += interest;
    if (m < loanMonths) due += m < graceMonths ? (c.loan * i.loanPct) / 1200 : monthly;
    else due = owed;
    const left = Math.max(0, (c.ridersPerYear * i.fare * found(i, m)) / 12 - running - c.years[Math.floor(m / 12)]!.tax / 12);
    const paid = Math.min(due, owed, left);
    if (paid < Math.min(due, owed) - 1) lateMonths++;
    due -= paid;
    owed -= paid;
    received += paid;
    if (backMonth === null && c.loan > 0 && received >= c.loan) backMonth = m + 1;
    if (m % 12 === 11) out.push(owed);
  }
  return { lent: c.loan, received, gain: received - c.loan, unpaid: owed < 1 ? 0 : owed, lateMonths, backMonth, out };
}

/** What stops a deal, worst first. `owner`: the bank is repaid but the owner never sees its own money again. */
export type Deal = "none" | "unpaid" | "late" | "thin" | "owner" | "yes";
export function dealOf(i: Inputs, c: Case, book = loanBook(i, c)): Deal {
  if (!c.added || !c.loan) return "none";
  if (book.unpaid > 0) return "unpaid";
  if (book.lateMonths > 0) return "late";
  if (c.cover !== null && c.cover < i.cover) return "thin";
  return c.paybackYears === null ? "owner" : "yes";
}

export type Best = { added: number; loanShare: number; score: number };
/** How a lender keeps score: a bank by the interest it earns, a development bank by riders' savings and CO₂
 * over the buses' life, in the share of the buses its loan paid for (the way banks count financed emissions). */
export function scoreOf(id: LenderId, i: Inputs, c: Case, book = loanBook(i, c)): number {
  if (id !== "development") return book.gain;
  const island = (c.ridersPerYear * riderGain(i) + co2Saved(i, c.added, c.ridersPerYear) * i.carbonBaht) * i.busYears;
  return c.capital ? (island * c.loan) / c.capital : 0;
}

/** The highest-scoring deal this lender can strike at the terms set, over every number of buses and size of loan. Null when no deal works. */
export function bestDeal(id: LenderId, i: Inputs, riders: number[]): Best | null {
  let best: Best | null = null;
  for (let loanShare = 10; loanShare <= 90; loanShare += 5) {
    const next = { ...i, loanShare };
    for (let n = 1; n < riders.length; n++) {
      const c = financeOf(next, n, riders[n]!);
      const book = loanBook(next, c);
      const score = scoreOf(id, next, c, book);
      // Of two equal scores, the smaller loan.
      if ((!best || score > best.score + 1) && dealOf(next, c, book) === "yes") best = { added: n, loanShare, score };
    }
  }
  return best;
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
  /** Of the riders the added buses bring, how many leave the airport. The rest ride to it. */
  fromAirport: number[];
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
  const extra = (row: number[]) => row.map((r) => ((r - row[0]!) * SEATS_OF[i.power]) / SEATS);
  const riders = extra(all);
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
    fromAirport: extra(curveAt(scale, "fromAirport", i.service, curve)),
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
