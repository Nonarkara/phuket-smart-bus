/**
 * The walk to the bus: which buildings of the island are a short walk from a
 * Smart Bus stop, and what the ground round each stop is like. Measured once by
 * scripts/build-walk.mts with City Hub's own code (hub.nonarkara.org).
 */
import data from "../data/walk.json";

export type WalkStop = (typeof data)["stops"][number];
export type Minutes = 5 | 10 | 15;
export const WALKS: readonly Minutes[] = [5, 10, 15];
export const WALK = data;
/** The drawing round a stop ends at ten minutes in a straight line. */
export const DRAWN_MIN = 10;
export const DRAWN_M = DRAWN_MIN * data.metresPerMinute;

/** Buildings no farther than this from a stop, of all or of one subdistrict. */
export const shareWithin = (of: { buildings: number; within: number[] }, minutes: number) => of.within[minutes]! / of.buildings;

/** "one building in six" for a share, as people say it. */
const NUMBER = ["", "", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
export const oneIn = (share: number) => { const n = Math.round(1 / share); return `one building in ${NUMBER[n] ?? n}`; };

export const without = (minutes: number) => data.districts.filter((d) => d.within[minutes] === 0);

export function median(list: number[]) {
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** A 50 m square with buildings in it: kilometres in the drawing's frame, how many, minutes of the middle one. */
export type Square = { x: number; y: number; n: number; min: number };
export function readSquares(buffer: ArrayBuffer): Square[] {
  const v = new DataView(buffer), km = data.cellM / 1000;
  return Array.from({ length: buffer.byteLength / 6 }, (_, i) => ({
    x: v.getInt16(i * 6, true) * km, y: v.getInt16(i * 6 + 2, true) * km, n: v.getUint8(i * 6 + 4), min: v.getUint8(i * 6 + 5),
  }));
}
/** One path a minute, in metres east and south of the stop; the last holds what ten minutes do not reach. The water is one path. */
export type Ground = { water: string; streets: string[]; ground: string[] };
