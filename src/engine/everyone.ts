/**
 * A share of the passengers who land take a bus straight to Patong or straight
 * to the Old Town, and "the next bus is just 8 minutes". Neither bus exists
 * today, and the full share is a ceiling, not a forecast.
 *
 * Landings come from the site's one flight list, averaged over the seven
 * weekdays and held to the airport's 2025 average day. The day here runs from
 * 03:00 to 03:00, because nothing lands in the hours around 03:00.
 */
import roads from "../data/directRoads.json";
import { CUSTOMS_MAX, CUSTOMS_MIN, DEMAND_SCALE, TURNAROUND_MIN } from "./demandSupplyEngine";
import { DEFAULTS, financeOf, KG_PER_KWH, KG_PER_LITRE, KM_PER_BUS_DAY, LENDERS, loanBook, profitOf, rateOfReturn, type Case, type Inputs, type LoanBook, type Profit, type Terms } from "./fleetInvest";
import { getPublishedAirportDepartures } from "./fleetSimulator";
import { ASSUMED } from "./tripCost";
import { flightDataGapHours, getOpsFlightScheduleFor } from "./opsFlightSchedule";

export const DAY = 1440;
/** Minute 0 of this file's day, in clock minutes. */
export const START = 180;
export const clockOf = (minute: number) => (minute + START) % DAY;
export const minuteOf = (clock: number) => (clock - START + DAY) % DAY;

export type Place = "patong" | "oldtown";
export const PLACES: Place[] = ["patong", "oldtown"];
export const ROAD: Record<Place, { km: number; freeFlowMin: number; poly: number[][] }> = roads;

/** The published Smart Bus day at the airport: first and last departure, clock minutes. */
const PUBLISHED = getPublishedAirportDepartures();
export const FIRST_BUS = Math.min(...PUBLISHED);
export const LAST_BUS = Math.max(...PUBLISHED);
export const busRuns = (minute: number) => minute <= minuteOf(LAST_BUS) && minute >= minuteOf(FIRST_BUS);

export type Kind = "coach" | "small";
/**
 * Coach: Greenbus paid nearly ฿100 million for 12 electric ones with 40 seats and their chargers (November 2025).
 * Its diesel twin is a Bangkok city bus of the same class: ฿4.9 million (GIZ, 2022) and 3.14 km a litre (Kasetsart University).
 * Small: Phuket's own 23-seat electric city bus, as on the rest of /opsim, and the operator's diesel one.
 */
export const KINDS: Record<Kind, { seats: number; baht: number; batteryKwh: number; diesel: { baht: number; kmPerLitre: number } }> = {
  coach: { seats: 40, baht: 8_300_000, batteryKwh: 352, diesel: { baht: 4_900_000, kmPerLitre: 3.14 } },
  small: { seats: 23, baht: DEFAULTS.busBaht.electric, batteryKwh: 180, diesel: { baht: DEFAULTS.busBaht.diesel, kmPerLitre: DEFAULTS.kmPerLitre } },
};
/** Repairs of a diesel bus against an electric one: ฿4.72 and ฿3.41 a kilometre (Kasetsart University). The ratio is used, not the baht. */
export const DIESEL_REPAIRS = 4.72 / 3.41;
export const BAHT_PER_USD = 34;
/** One new battery in a bus's life, at the world's average pack price (BloombergNEF, December 2025). */
export const BATTERY_USD_PER_KWH = 108;
export const batteryBaht = (kind: Kind) => KINDS[kind].batteryKwh * BATTERY_USD_PER_KWH * BAHT_PER_USD;

export type Funder = "bank" | "aid" | "partner" | "thai";
/**
 * Types of terms, never offers. No grant in any: the case has to stand on a loan.
 * `equity` is the partner's part of the owners' money. Thai law lets it hold 49% at most.
 */
export const FUNDERS: Record<Funder, Terms & { partnerShare: number }> = {
  bank: { ...LENDERS.development, grantShare: 0, loanShare: DEFAULTS.loanShare, cover: DEFAULTS.cover, partnerShare: 0 },
  aid: { grantShare: 0, loanShare: 85, loanPct: 3.05, loanYears: 10, graceYears: 2, cover: DEFAULTS.cover, partnerShare: 0 },
  partner: { grantShare: 0, loanShare: DEFAULTS.loanShare, loanPct: 5, loanYears: 8, graceYears: 0, cover: DEFAULTS.cover, partnerShare: 0.49 },
  thai: { ...LENDERS.big, partnerShare: 0 },
};

export type Choices = {
  kind: Kind;
  /** Share of landing passengers who take the bus, 0 to 1. */
  share: number;
  /** Of those, the share going to Patong; the rest go to the Old Town. */
  patong: number;
  fare: number;
  /** Riders going back to the airport for every rider coming out. */
  back: number;
  /** The longest gap between two buses on each road, in minutes. A full bus leaves sooner. */
  headway: number;
  /** Give the hours with no flight data their neighbours' flights, and keep the day's total. */
  filled: boolean;
  funder: Funder;
  /** Share of the buses that are electric, 0 to 1. The rest are diesel. */
  electric: number;
  /** Baht each driver earns for three safe months. Counted as if every driver earns it every time, which is the most it can cost. */
  bonus: number;
};
/** Days a year a full-time driver works: one day off a week, 13 holidays and 6 days of leave, the least Thai law allows. */
export const DRIVER_DAYS = 365 - 52 - 13 - 6;
/**
 * What a driver earns in three months here: a shift's pay for every day worked. Nakhonchai Air shared ฿9.26 million among
 * 292 drivers for six months without an accident (2019), about 13% of the ฿40,000 a month its drivers average (2018).
 */
export const PAY_3_MONTHS = (DEFAULTS.shiftBaht * DRIVER_DAYS) / 4;
/** The safety bonus, spread over the shifts a driver works in a year. */
export const bonusPerShift = (bonus: number) => (4 * bonus) / DRIVER_DAYS;
/** What a lender would test: a figure that turns out worse than the page says. */
export type Shock = { price?: number; running?: number; rampMonths?: number; loanYears?: number; terms?: Partial<Terms> };
/** Two of every three: of the places to stay the site lists in the two areas, 814 are in Patong and 411 in the Old Town. */
export const DEFAULT_CHOICES: Choices = { kind: "coach", share: 0.15, patong: 0.67, fare: 100, back: 1, headway: 8, filled: false, funder: "bank", electric: 1, bonus: 10_000 };

/** Going back, people leave when their flight says so and not when a bus has room: at most this much of the seats can sell. */
export const BACK_FULL = 0.85;
/** At the kerb with the door open. */
export const LOADING_MIN = 10;
/** The arrival page's own reading of the road: a quarter longer than empty, and 70% longer from 16:00 to 19:00. */
export const slowdown = (clock: number) => (clock >= 960 && clock < 1140 ? 1.7 : 1.25);

/** Passengers landing in each minute of an average day, or of the weekdays asked for. */
function landings(filled: boolean, days = [0, 1, 2, 3, 4, 5, 6]): number[] {
  const out = new Array<number>(DAY).fill(0);
  for (const dow of days) {
    for (const f of getOpsFlightScheduleFor(dow)) {
      if (f.type === "arr" && f.mode === "flight") out[minuteOf(((f.schedMin % DAY) + DAY) % DAY)]! += (f.pax * DEMAND_SCALE) / days.length;
    }
  }
  if (!filled) return out;
  const total = sum(out);
  const gaps = flightDataGapHours().arr;
  const [before, after] = [Math.min(...gaps) - 1, Math.max(...gaps) + 1];
  for (const h of gaps) for (let m = 0; m < 60; m++) out[minuteOf(h * 60 + m)] = (out[minuteOf(before * 60 + m)]! + out[minuteOf(after * 60 + m)]!) / 2;
  const scale = total / sum(out);
  return out.map((v) => v * scale);
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Passengers walking out to the kerb in each minute: each landing spread over the time passports and bags take. */
function kerb(landed: number[]): number[] {
  const out = new Array<number>(DAY).fill(0);
  const ramp = CUSTOMS_MAX - CUSTOMS_MIN;
  landed.forEach((n, m) => { if (n) for (let k = 0; k < ramp; k++) out[(m + CUSTOMS_MIN + k) % DAY]! += n / ramp; });
  return out;
}
export const ARRIVALS = { listed: kerb(landings(false)), filled: kerb(landings(true)) };
const WEEK = Array.from({ length: 7 }, (_, dow) => kerb(landings(false, [dow])));
export const NO_DATA_HOURS = flightDataGapHours().arr;

export type Trip = { place: Place; riders: number; leaves: number; there: number; turned: number; backAt: number };

/** From the first landing passenger of the day at the kerb to the last, a bus leaves when it is full, and never later than the promised minutes after the one before. */
function tripsTo(place: Place, arriving: number[], seats: number, headway: number): Trip[] {
  const trips: Trip[] = [];
  let waiting = 0;
  const first = arriving.findIndex((n) => n > 0);
  const end = DAY - 1 - [...arriving].reverse().findIndex((n) => n > 0);
  let last = first - headway;
  const send = (m: number) => {
    const riders = Math.min(seats, waiting);
    waiting = Math.max(0, waiting - riders);
    last = m;
    const out = ROAD[place].freeFlowMin * slowdown(clockOf(m));
    const there = m + out;
    const turned = there + TURNAROUND_MIN;
    trips.push({ place, riders, leaves: m, there, turned, backAt: turned + ROAD[place].freeFlowMin * slowdown(clockOf(turned % DAY)) });
  };
  for (let m = first; m <= end; m++) {
    waiting += arriving[m]!;
    while (waiting >= seats - 1e-6) send(m);
    if (m - last >= headway || (m === end && waiting > 1e-6)) send(m);
  }
  return trips;
}

/** Where a bus is in a given minute: how far along its road from the airport, 0 to 1. Null when it is not out. */
export function whereIs(t: Trip, minute: number): { share: number; south: boolean } | null {
  // A bus sent out late in the day is still on the road when the next day begins.
  for (const m of [minute, minute + DAY]) {
    if (m < t.leaves - LOADING_MIN || m >= t.backAt) continue;
    if (m < t.turned) return { share: Math.min(1, Math.max(0, (m - t.leaves) / (t.there - t.leaves))), south: true };
    return { share: 1 - (m - t.turned) / (t.backAt - t.turned), south: false };
  }
  return null;
}

/** One weekday with a bus every `headway` minutes and no extra ones: who finds it full, and who waits longest. */
export type Kerb = { dow: number; left: number; riders: number; longestMin: number; mostLeft: number };
/** The worst weekday at the kerb, on the busier road. The average day would hide the flights that land together. */
export function kerbOf(choices: Choices): Kerb {
  const { seats } = KINDS[choices.kind];
  const days = WEEK.map((arriving, dow): Kerb => {
    const kerb: Kerb = { dow, left: 0, riders: 0, longestMin: 0, mostLeft: 0 };
    for (const part of [choices.patong, 1 - choices.patong]) {
      const queue: { at: number; n: number }[] = [];
      const start = arriving.findIndex((n) => n > 0);
      let waiting = 0;
      for (let m = start; m < DAY || waiting > 1e-6; m++) {
        const n = (arriving[m] ?? 0) * choices.share * part;
        if (n > 0) { queue.push({ at: m, n }); waiting += n; kerb.riders += n; }
        if ((m - start) % choices.headway) continue;
        let room = Math.min(seats, waiting);
        waiting -= room;
        while (room > 1e-9 && queue.length) {
          const first = queue[0]!;
          const on = Math.min(room, first.n);
          kerb.longestMin = Math.max(kerb.longestMin, m - first.at);
          first.n -= on;
          room -= on;
          if (first.n < 1e-9) queue.shift();
        }
        // Whoever came for this bus and not for one before it is counted the first time only.
        kerb.left += Math.min(waiting, queue.reduce((a, q) => a + (q.at > m - choices.headway ? q.n : 0), 0));
        kerb.mostLeft = Math.max(kerb.mostLeft, waiting);
      }
    }
    return kerb;
  });
  return days.reduce((a, b) => (b.left / b.riders > a.left / a.riders ? b : a));
}

export type Everyone = {
  choices: Choices;
  /** Riders a day from the airport. */
  riders: number;
  /** Riders a day going back to it. */
  goingBack: number;
  /** Of the riders from the airport, how many come out to the kerb when no Smart Bus runs today. */
  outsideHours: number;
  trips: Trip[];
  /** Buses out, loading or coming back, in each minute. */
  busy: number[];
  peak: { buses: number; minute: number };
  /** Of the fleet, how many are electric. */
  electric: number;
  /** Buses to buy: the most out at once, and spares for the two weeks a year each is in the workshop. */
  fleet: number;
  kmPerDay: number;
  /** Drivers on the payroll, so that every shift has one. */
  drivers: number;
  /** The safety bonus in a year, all drivers together. Part of the running costs. */
  bonusPerYear: number;
  /** Money and years: the fleet as a business of its own, with the loan chosen. */
  money: Case;
  inputs: Inputs;
  profit: Profit;
  book: LoanBook;
  taxiTrips: number;
  taxiKm: number;
  /** Tonnes a year. */
  co2: number;
};

function termsOf(funder: Funder, shock: Shock): Terms {
  const { partnerShare: _, ...usual } = FUNDERS[funder];
  const terms = { ...usual, ...shock.terms };
  return shock.loanYears === undefined ? terms : { ...terms, loanYears: Math.min(terms.loanYears, shock.loanYears) };
}

export function everyone(choices: Choices, shock: Shock = {}): Everyone {
  const { kind, share, patong, fare, back, headway, filled, funder } = choices;
  const { seats, baht, diesel } = KINDS[kind];
  const arriving = ARRIVALS[filled ? "filled" : "listed"].map((n) => n * share);
  const riders = sum(arriving);
  const part: Record<Place, number> = { patong, oldtown: 1 - patong };
  const trips = PLACES.flatMap((p) => tripsTo(p, arriving.map((n) => n * part[p]), seats, headway)).sort((a, b) => a.leaves - b.leaves);

  const busy = new Array<number>(DAY).fill(0);
  for (const t of trips) for (let m = t.leaves - LOADING_MIN; m < t.backAt; m++) busy[((Math.floor(m) % DAY) + DAY) % DAY]! += 1;
  const goingBack = Math.min(riders * back, trips.length * seats * BACK_FULL);
  const most = Math.max(...busy);
  const fleet = Math.ceil((most * 365) / DEFAULTS.daysPerYear);
  const kmPerDay = sum(trips.map((t) => 2 * ROAD[t.place].km));

  // The money engine prices a bus that drives KM_PER_BUS_DAY. These drive further or less, so every cost by the kilometre moves with them.
  const kmPerBusYear = fleet ? (kmPerDay * 365) / fleet : 1;
  const drive = (kmPerBusYear / (365 * KM_PER_BUS_DAY)) * (shock.running ?? 1);
  // A new battery is saved up for, year by year, with the repairs.
  const battery = batteryBaht(kind) / DEFAULTS.busYears / (365 * KM_PER_BUS_DAY);
  // A mixed fleet is priced as the average of its buses, and its diesel as the electricity the same baht would buy.
  const electric = Math.round(fleet * choices.electric);
  const plug = fleet ? electric / fleet : choices.electric;
  const mix = (e: number, d: number) => plug * e + (1 - plug) * d;
  const i: Inputs = {
    ...DEFAULTS, ...termsOf(funder, shock), fare, daysPerYear: 365, busBaht: { ...DEFAULTS.busBaht, electric: mix(baht, diesel.baht) * (shock.price ?? 1) }, chargerBaht: DEFAULTS.chargerBaht * plug, rampMonths: shock.rampMonths ?? 0,
    kwhPerKm: mix(DEFAULTS.kwhPerKm, DEFAULTS.dieselBaht / diesel.kmPerLitre / DEFAULTS.kwhBaht) * drive, shiftBaht: (DEFAULTS.shiftBaht + bonusPerShift(choices.bonus)) * drive, repairsPerKm: DEFAULTS.repairsPerKm * mix(1, DIESEL_REPAIRS) * drive + battery * plug, insurancePerKm: DEFAULTS.insurancePerKm * drive,
  };
  const money = financeOf(i, fleet, riders + goingBack);

  const shifts = (kmPerDay * 365) / ASSUMED.shiftKm;
  const taxiTrips = (riders + goingBack) / DEFAULTS.perTaxi;
  const taxiKm = PLACES.reduce((a, p) => a + taxiTrips * part[p] * ROAD[p].km, 0);
  return {
    choices, riders, goingBack, trips, busy, fleet, electric, kmPerDay, drivers: Math.ceil(shifts / DRIVER_DAYS), bonusPerYear: shifts * bonusPerShift(choices.bonus), money, inputs: i, taxiTrips, taxiKm,
    outsideHours: arriving.reduce((a, n, m) => a + (busRuns(m) ? 0 : n), 0),
    peak: { buses: most, minute: busy.indexOf(most) },
    profit: profitOf(i, money),
    book: loanBook(i, money),
    co2: ((taxiKm * DEFAULTS.carKgPerKm - kmPerDay * mix(DEFAULTS.kwhPerKm * KG_PER_KWH, KG_PER_LITRE / diesel.kmPerLitre)) * 365) / 1000,
  };
}

/** The smallest share of landing passengers, in whole percent, at which this fleet repays its loan and its owner. Null if none does. */
export function shareToPay(choices: Choices, most = 100, shock: Shock = {}): number | null {
  const ok = (pct: number) => {
    const { money } = everyone({ ...choices, share: pct / 100 }, shock);
    return money.value >= 0 && (money.cover ?? Infinity) >= DEFAULTS.cover;
  };
  for (let pct = 1; pct <= most; pct++) if (ok(pct) && ok(Math.min(100, pct + 1))) return pct;
  return null;
}

/** What the site's own model says take a bus today, at the gap and the time of today's line to Patong. */
export const TODAY = { share: 0.05, headway: 30, minutes: 90 };
/** How riders answer to more buses: local buses in England, in the first year and in the long run (Dargay and Hanly, 2002). */
export const SERVICE_ELASTICITY = { soon: 0.42, later: 0.79 };
/** And to a shorter ride: the middle of 0.4 to 0.6 for city buses in Britain (2004). */
export const TIME_ELASTICITY = 0.5;
export function likelyShare({ headway, fare, patong }: Pick<Choices, "headway" | "fare" | "patong">): { soon: number; later: number } {
  // Only Patong has a ride today to be shorter than. The Old Town is given no gain from it.
  const ride = ROAD.patong.freeFlowMin * slowdown(720);
  const shorter = patong * (TODAY.minutes / ride) ** TIME_ELASTICITY + (1 - patong);
  const at = (e: number) => Math.min(1, TODAY.share * (TODAY.headway / headway) ** e * shorter * (100 / fare) ** DEFAULTS.elasticity);
  return { soon: at(SERVICE_ELASTICITY.soon), later: at(SERVICE_ELASTICITY.later) };
}

/** The same fleet with a right to run for so many years: the loan has to end with it, and a bus is worth nothing after it. */
export function concession(choices: Choices, years: number): { cover: number; ownerReturn: number | null; repaid: boolean } {
  const { money, book } = everyone(choices, { loanYears: years });
  return { cover: money.cover ?? 0, repaid: book.unpaid <= 0, ownerReturn: rateOfReturn([-money.ownMoney, ...money.years.slice(0, years).map((y) => y.cash)]) };
}

/** What a safety bonus of each size does to the same fleet: from none to three times the one proposed. */
export const BONUS_STEPS = [0, 5_000, 10_000, 15_000, 20_000, 30_000];
export type BonusRow = { bonus: number; day: Everyone; pays: number | null };
export function bonusRows(choices: Choices): BonusRow[] {
  return [...new Set([...BONUS_STEPS, choices.bonus])].sort((a, b) => a - b).map((bonus) => ({ bonus, day: everyone({ ...choices, bonus }), pays: shareToPay({ ...choices, bonus }, 40) }));
}
