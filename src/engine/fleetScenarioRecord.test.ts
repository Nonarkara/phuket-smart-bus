import { afterEach, describe, expect, it } from "vitest";
import { getFleetScenario } from "./demandSupplyEngine";
import { getSimulationDay, setSimulationDay } from "./opsFlightSchedule";

/**
 * The fleet scenario's outputs, recorded BEFORE the planner refactor
 * (package 4 of the console plan, main at 75e501c): for every weekday
 * (Sunday first), the result of running 2 fewer to 8 more buses.
 *
 * Each row is [boarded, lost, deltaBoarded, deltaLostThb]. The planner
 * extracts the core of getFleetScenario into a function that takes any
 * list of departures; getFleetScenario must keep returning exactly these.
 * If a number here changes on purpose, change it here in the same commit
 * and say why — this table is the guard, not a snapshot to refresh.
 *
 * Re-pinned 2026-12-24 on purpose: the day's demand is now held to AOT's 2025
 * average (DEMAND_SCALE = 47,874 / 70,919 = 0.675), so every row is lower. The
 * first table was recorded on the unscaled busy-day capture.
 */
const RECORDED: number[][][] = [
  [[748, 2555, -78, 7800], [801, 2502, -25, 2500], [826, 2477, 0, 0], [901, 2402, 75, -7500], [926, 2377, 100, -10000], [975, 2328, 149, -14900], [1000, 2303, 174, -17400], [1050, 2253, 224, -22400], [1125, 2178, 299, -29900], [1225, 2078, 399, -39900], [1314, 1989, 488, -48800]],
  [[730, 2083, -70, 7000], [775, 2038, -25, 2500], [800, 2013, 0, 0], [875, 1938, 75, -7500], [925, 1888, 125, -12500], [950, 1863, 150, -15000], [991, 1822, 191, -19100], [1016, 1797, 216, -21600], [1091, 1722, 291, -29100], [1191, 1622, 391, -39100], [1281, 1532, 481, -48100]],
  [[740, 1841, -52, 5200], [767, 1814, -25, 2500], [792, 1789, 0, 0], [842, 1739, 50, -5000], [917, 1664, 125, -12500], [954, 1627, 162, -16200], [979, 1602, 187, -18700], [1054, 1527, 262, -26200], [1154, 1427, 362, -36200], [1179, 1402, 387, -38700], [1259, 1322, 467, -46700]],
  [[727, 1813, -54, 5400], [756, 1784, -25, 2500], [781, 1759, 0, 0], [831, 1709, 50, -5000], [856, 1684, 75, -7500], [903, 1637, 122, -12200], [978, 1562, 197, -19700], [1053, 1487, 272, -27200], [1078, 1462, 297, -29700], [1178, 1362, 397, -39700], [1199, 1341, 418, -41800]],
  [[721, 2232, -59, 5900], [755, 2198, -25, 2500], [780, 2173, 0, 0], [830, 2123, 50, -5000], [905, 2048, 125, -12500], [930, 2023, 150, -15000], [974, 1979, 194, -19400], [999, 1954, 219, -21900], [1074, 1879, 294, -29400], [1099, 1854, 319, -31900], [1199, 1754, 419, -41900]],
  [[741, 2360, -74, 7400], [790, 2311, -25, 2500], [815, 2286, 0, 0], [840, 2261, 25, -2500], [890, 2211, 75, -7500], [965, 2136, 150, -15000], [990, 2111, 175, -17500], [1038, 2063, 223, -22300], [1113, 1988, 298, -29800], [1213, 1888, 398, -39800], [1303, 1798, 488, -48800]],
  [[758, 2583, -69, 6900], [802, 2539, -25, 2500], [827, 2514, 0, 0], [852, 2489, 25, -2500], [932, 2409, 105, -10500], [982, 2359, 155, -15500], [1007, 2334, 180, -18000], [1057, 2284, 230, -23000], [1148, 2193, 321, -32100], [1248, 2093, 421, -42100], [1273, 2068, 446, -44600]],
];

const originalDay = getSimulationDay();
afterEach(() => setSimulationDay(originalDay));

describe("getFleetScenario keeps its recorded outputs", () => {
  for (let dow = 0; dow < 7; dow++) {
    it(`weekday ${dow}: 2 fewer to 8 more buses`, () => {
      setSimulationDay(dow);
      for (let delta = -2; delta <= 8; delta++) {
        const s = getFleetScenario(delta);
        expect([s.boarded, s.lost, s.deltaBoarded, s.deltaLostThb], `weekday ${dow}, delta ${delta}`).toEqual(RECORDED[dow]![delta + 2]);
      }
    });
  }
});
