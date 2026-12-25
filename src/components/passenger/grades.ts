/**
 * The eight letters: every way to go, graded 1 to 3, where 3 is best.
 *
 * Budget and Duration are worked out for this trip. The other six are this
 * page's own judgement of each kind of ride, not a measurement, and the page
 * says so. There is no total on purpose: which letter matters is the
 * traveller's choice.
 */
import { arrives, type Answer, type BusTrip, type Range } from "./trip";

export const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
export type Letter = (typeof LETTERS)[number];
export type Grade = 1 | 2 | 3;
export type WayId = "smart" | "town" | "inland" | "van" | "app" | "taxi" | "rent";
type Judged = Exclude<Letter, "B" | "D">;

/** Accessibility, Comfort, Experience, Freedom, Green, Hip. The reasons are in arriveText.ts and must change with these. */
export const JUDGED: Record<WayId, Record<Judged, Grade>> = {
  smart: { A: 2, C: 2, E: 3, F: 3, G: 3, H: 3 },
  town: { A: 2, C: 2, E: 2, F: 3, G: 2, H: 2 },
  inland: { A: 2, C: 2, E: 2, F: 3, G: 3, H: 3 },
  van: { A: 1, C: 1, E: 1, F: 1, G: 2, H: 1 },
  app: { A: 2, C: 3, E: 2, F: 2, G: 1, H: 2 },
  taxi: { A: 3, C: 3, E: 2, F: 2, G: 1, H: 1 },
  rent: { A: 1, C: 2, E: 1, F: 1, G: 1, H: 2 },
};

/** Baht for each traveller, up to and including: 3 points, 2 points. */
export const BUDGET_STEPS = [150, 400] as const;
/** Minutes behind the fastest way, up to and including: 3 points, 2 points. */
export const LATER_STEPS = [15, 60] as const;

const step = (n: number, [three, two]: readonly [number, number]): Grade => (n <= three ? 3 : n <= two ? 2 : 1);
const middle = ([a, b]: Range) => (a + b) / 2;
export const perHead = ([a, b]: Range, people: number): Range => [Math.round(a / people), Math.round(b / people)];

export type Way = {
  id: WayId;
  /** For each traveller. */
  each: Range;
  /** From leaving the terminal to the door. Null when nobody publishes a time. */
  minutes: Range | null;
  /** Null when the bus stops too far away: a ride that does not arrive has no grade. */
  grades: Record<Letter, Grade> | null;
};

export function gradeWays({ bus, others, car }: Answer, readyMin: number, people: number): Way[] {
  const took = ([a, b]: Range): Range => [a - readyMin, b - readyMin];
  const byBus = (b: BusTrip) => ({ id: b.kind as WayId, all: b.fare, minutes: took([b.endMin, b.endMin]), gets: arrives(b), change: b.walkMin === null });
  const ways: { id: WayId; all: Range | null; minutes: Range | null; gets: boolean; change?: boolean }[] = [
    ...[bus, ...others].filter((b): b is BusTrip => b !== null).map(byBus),
    { id: "van", all: car.van, minutes: null, gets: true },
    { id: "app", all: car.app, minutes: took(car.endMin), gets: true },
    { id: "taxi", all: car.taxi, minutes: took(car.endMin), gets: true },
    { id: "rent", all: car.rent, minutes: took(car.rentEndMin), gets: true },
  ];
  const fastest = Math.min(...ways.filter((w) => w.gets && w.minutes).map((w) => middle(w.minutes!)));
  return ways.filter((w) => w.all !== null).map(({ id, all, minutes, gets, change }) => {
    const each = perHead(all!, people);
    return {
      id, each, minutes,
      grades: gets ? {
        ...JUDGED[id],
        ...(change && { A: 1 as const }), // a second vehicle, with the bags
        B: step(middle(each), BUDGET_STEPS),
        D: minutes ? step(middle(minutes) - fastest, LATER_STEPS) : 1,
      } : null,
    };
  });
}
