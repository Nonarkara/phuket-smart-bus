/**
 * Electric against diesel: the same buses, on the same trips, with the same
 * riders, bought twice. An electric bus costs more on the first day and less on
 * every kilometre after it. Then what a lender could do with that: a lower rate,
 * more years, and a second loan once the first has proved itself.
 *
 * Constant prices. The diesel twin's price and repairs come from studies of
 * Bangkok's city buses, because no Thai price for a new diesel coach was found.
 */
import { DEFAULTS, KG_PER_KWH, KG_PER_LITRE, LENDERS, loanMonthly, type Terms } from "./fleetInvest";
import { batteryBaht, bonusPerShift, DIESEL_REPAIRS, everyone, KINDS, shareToPay, type Choices, type Everyone } from "./everyone";
import { ASSUMED } from "./tripCost";

/** What is left of the price after ten years: a study of Thai tractor trucks (2023). None was found for buses. */
export const RESALE = { diesel: 0.2, electric: 0.05 };

export type Side = {
  day: Everyone;
  /** One bus, with its share of a charger. */
  price: number;
  /** Baht a kilometre. `rest` is the driver, the safety bonus and insurance, the same for both. */
  energy: number;
  repairs: number;
  battery: number;
  rest: number;
  perKm: number;
  /** Kilograms of CO₂ a kilometre: from the exhaust, or from Thailand's power stations. */
  kg: number;
  resale: number;
  /** One bus over its life: bought, driven, and sold. */
  life: number;
  /** What the lender is paid each month once the interest-only years are over, for the fleet. */
  monthly: number;
};
export type Versus = {
  electric: Side;
  diesel: Side;
  kmPerBusYear: number;
  /** Baht one electric bus saves in a year of driving. */
  saving: number;
  /** Years until the savings have paid the higher price. Null when the bus wears out first. */
  evenYears: number | null;
};

export function versus(choices: Choices, change: { km?: number; diesel?: number; price?: number } = {}): Versus {
  const kind = KINDS[choices.kind];
  const [e, d] = [1, 0].map((electric) => everyone({ ...choices, electric })) as [Everyone, Everyone];
  const kmPerBusYear = ((e.kmPerDay * 365) / e.fleet) * (change.km ?? 1);
  const rest = (DEFAULTS.shiftBaht + bonusPerShift(choices.bonus)) / ASSUMED.shiftKm + DEFAULTS.insurancePerKm;
  const side = (day: Everyone, bus: number, charger: number, energy: number, repairs: number, battery: number, kg: number, left: number): Side => {
    const perKm = energy + repairs + battery + rest;
    const price = bus + charger;
    const resale = bus * left;
    return { day, price, energy, repairs, battery, rest, perKm, kg, resale, life: price + perKm * kmPerBusYear * DEFAULTS.busYears - resale, monthly: loanMonthly(day.inputs, day.money.loan) };
  };
  const electric = side(e, kind.baht * (change.price ?? 1), DEFAULTS.chargerBaht, DEFAULTS.kwhPerKm * DEFAULTS.kwhBaht, DEFAULTS.repairsPerKm,
    batteryBaht(choices.kind) / DEFAULTS.busYears / kmPerBusYear, DEFAULTS.kwhPerKm * KG_PER_KWH, RESALE.electric);
  const diesel = side(d, kind.diesel.baht, 0, (DEFAULTS.dieselBaht * (change.diesel ?? 1)) / kind.diesel.kmPerLitre, DEFAULTS.repairsPerKm * DIESEL_REPAIRS,
    0, KG_PER_LITRE / kind.diesel.kmPerLitre, RESALE.diesel);
  const saving = (diesel.perKm - electric.perKm) * kmPerBusYear;
  const even = (electric.price - diesel.price) / saving;
  return { electric, diesel, kmPerBusYear, saving, evenYears: saving > 0 && even <= DEFAULTS.busYears ? even : null };
}

/** From a Thai bank's usual loan to the softest one: one change at a time, then all of them. Things to ask for, not offers. */
const THAI: Partial<Terms> = LENDERS.big;
export const TERM_STEPS: { label: string; terms: Partial<Terms> }[] = [
  { label: "A Thai bank’s usual loan", terms: THAI },
  { label: "The rate 2 points lower", terms: { ...THAI, loanPct: THAI.loanPct! - 2 } },
  { label: "Three more years to repay", terms: { ...THAI, loanYears: 10 } },
  { label: "Both", terms: { ...THAI, loanPct: THAI.loanPct! - 2, loanYears: 10 } },
  { label: "Both, and 2 years of interest only", terms: { ...THAI, loanPct: THAI.loanPct! - 2, loanYears: 10, graceYears: 2 } },
];
export type TermRow = { label: string; terms: Partial<Terms>; monthly: number; day: Everyone; pays: number | null };
export function termRows(choices: Choices): TermRow[] {
  return TERM_STEPS.map(({ label, terms }) => {
    const day = everyone(choices, { terms });
    return { label, terms, day, monthly: loanMonthly(day.inputs, day.money.loan), pays: shareToPay(choices, 40, { terms }) };
  });
}

/** Start with fewer buses and a longer gap, and buy the rest when the first ones are full enough. */
export const STEPS = [15, 10, 8];
export type Step = { headway: number; pays: number | null; day: Everyone | null; more: number; lend: number };
/** Each step is sized for the riders it needs, so it is the smallest fleet that is safe at that gap. */
export function stepsOf(choices: Choices): Step[] {
  let [buses, lent] = [0, 0];
  return STEPS.map((headway): Step => {
    const pays = shareToPay({ ...choices, headway }, 40);
    const day = pays === null ? null : everyone({ ...choices, headway, share: pays / 100 });
    const step = { headway, pays, day, more: (day?.fleet ?? buses) - buses, lend: (day?.money.loan ?? lent) - lent };
    if (day) [buses, lent] = [day.fleet, day.money.loan];
    return step;
  });
}
