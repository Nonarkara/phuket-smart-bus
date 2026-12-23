/**
 * The places a rider asks for by name along each line, and when the next bus
 * reaches them. The timetable has one name for a stop, the line's drawing has
 * another and people use a third, so all three are written down once here.
 */
import type { OperationalRouteId } from "@shared/types";
import { getNextPublishedArrival, getPublishedCorridorLeg } from "../../engine/riderDeparture";
import type { Line } from "../v2/fleetRows";
import type { Dir, Stop } from "./arrivals";
import type { RiderLang } from "./riderText";

export type Place = { index: number; name: Record<RiderLang, string>; fwd: string; rev: string };

const same = (index: number, stop: string, en: string, th: string, zh: string): Place => ({ index, name: { en, th, zh }, fwd: stop, rev: stop });

/** Airport-bound buses take the beach road through Patong, so they stop at another kerb there. */
export const PATONG_NORTHBOUND = "Bangla Police Box Patong";

const PLACES: Record<string, Place[]> = {
  "rawai-airport": [
    same(0, "Phuket Airport", "Airport", "สนามบิน", "机场"),
    same(5, "Surin Beach", "Surin", "สุรินทร์", "苏林"),
    same(10, "Big C Kamala", "Kamala", "กมลา", "卡马拉"),
    { ...same(16, "PEA Patong", "Patong", "ป่าตอง", "芭东"), rev: PATONG_NORTHBOUND },
    same(19, "Karon Circle", "Karon", "กะรน", "卡伦"),
    same(25, "Kata Palm", "Kata", "กะตะ", "卡塔"),
    same(29, "Rawai Beach", "Rawai", "ราไวย์", "拉威"),
  ],
  "patong-old-bus-station": [
    same(0, "Sanamchai", "Old Town", "เมืองเก่า", "老城"),
    same(12, "Vachira Phuket Hospital", "Vachira", "วชิระ", "瓦奇拉"),
    same(15, "Lotus Samkong", "Samkong", "สามกอง", "三孔"),
    same(17, "Kathu Fresh Market", "Kathu", "กะทู้", "卡图"),
    same(20, "Kathu Police Station", "Kathu Police", "สภ.กะทู้", "卡图警局"),
    same(23, "Malin Plaza", "Patong", "ป่าตอง", "芭东"),
  ],
};
/** The loop doubles back on itself, so its landmarks are named on the drawing: which side of the dot has room. */
export const LOOP_NAMES: { index: number; left: boolean; name: Record<RiderLang, string> }[] = [
  { index: 14, left: true, name: { en: "Thaihua Museum", th: "พิพิธภัณฑ์ไทยหัว", zh: "泰华博物馆" } },
  { index: 11, left: false, name: { en: "PKCD Parking", th: "ลานจอดรถ", zh: "PKCD 停车场" } },
  { index: 6, left: false, name: { en: "Royal City Hotel", th: "รอยัลภูเก็ตซิตี้", zh: "皇家城市酒店" } },
  { index: 3, left: true, name: { en: "Clock Tower", th: "หอนาฬิกา", zh: "钟楼" } },
  { index: 4, left: false, name: { en: "McDonald’s", th: "แมคโดนัลด์", zh: "麦当劳" } },
];
export const placesOn = (line: Pick<Line, "routeId">): Place[] => PLACES[line.routeId] ?? [];

/** The name the published timetable uses for this stop, going this way. */
export const publishedName = (stop: Pick<Stop, "name">, dir: Dir) => (dir === "rev" && stop.name.trim() === "Patong PEA" ? PATONG_NORTHBOUND : stop.name);

/** Longest believable gap between two neighbouring places on the local line; past it the next time belongs to a later bus. */
const SAME_RUN_MIN = 60;

/**
 * When a bus leaving this stop at `departMin` reaches each place ahead of it.
 * A bus timed by its GPS keeps the timetable's ride time from here on.
 */
export function downTheRoad(line: Line, stop: Stop, dir: Dir, departMin: number): { place: Place; atMin: number | null }[] {
  const ahead = placesOn(line).filter((p) => (dir === "fwd" ? line.stops[p.index]!.alongM > stop.alongM : line.stops[p.index]!.alongM < stop.alongM));
  if (dir === "rev") ahead.reverse();
  let at: number | null = departMin;
  let last = departMin;
  // The published last run prints Kata's time again at Rawai. A place cannot be reached before the one before it, so that time is left out.
  const inOrder = (min: number | null) => (min === null || min <= last ? null : (last = min));
  return ahead.map((place) => {
    if (line.routeId === "rawai-airport") {
      const leg = getPublishedCorridorLeg(publishedName(stop, dir), place[dir], dir, departMin);
      return { place, atMin: inOrder(leg && departMin + leg.arrivalMin - leg.departureMin) };
    }
    if (at === null) return { place, atMin: null };
    const next = getNextPublishedArrival(line.routeId as OperationalRouteId, place[dir], dir, at);
    at = next && next.waitMin <= SAME_RUN_MIN ? at + next.waitMin : null;
    return { place, atMin: at };
  });
}
