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
 *
 * Re-pinned again 2026-12-24 with the operator's timetable of 16 January 2026:
 * 30 departures from the airport and 28 to it, where the old file had 20 each
 * way. Demand per weekday is unchanged (boarded + lost); more of it is carried.
 */
const RECORDED: number[][][] = [
  [[1045, 2258, -86, 8600], [1082, 2221, -49, 4900], [1131, 2172, 0, 0], [1206, 2097, 75, -7500], [1256, 2047, 125, -12500], [1281, 2022, 150, -15000], [1318, 1985, 187, -18700], [1343, 1960, 212, -21200], [1386, 1917, 255, -25500], [1436, 1867, 305, -30500], [1511, 1792, 380, -38000]],
  [[1011, 1802, -99, 9900], [1060, 1753, -50, 5000], [1110, 1703, 0, 0], [1157, 1656, 47, -4700], [1225, 1588, 115, -11500], [1250, 1563, 140, -14000], [1290, 1523, 180, -18000], [1356, 1457, 246, -24600], [1381, 1432, 271, -27100], [1431, 1382, 321, -32100], [1456, 1357, 346, -34600]],
  [[990, 1591, -111, 11100], [1051, 1530, -50, 5000], [1101, 1480, 0, 0], [1144, 1437, 43, -4300], [1191, 1390, 90, -9000], [1216, 1365, 115, -11500], [1291, 1290, 190, -19000], [1343, 1238, 242, -24200], [1418, 1163, 317, -31700], [1468, 1113, 367, -36700], [1493, 1088, 392, -39200]],
  [[962, 1578, -114, 11400], [1026, 1514, -50, 5000], [1076, 1464, 0, 0], [1101, 1439, 25, -2500], [1149, 1391, 73, -7300], [1174, 1366, 98, -9800], [1224, 1316, 148, -14800], [1299, 1241, 223, -22300], [1349, 1191, 273, -27300], [1385, 1155, 309, -30900], [1410, 1130, 334, -33400]],
  [[980, 1973, -109, 10900], [1039, 1914, -50, 5000], [1089, 1864, 0, 0], [1134, 1819, 45, -4500], [1209, 1744, 120, -12000], [1234, 1719, 145, -14500], [1296, 1657, 207, -20700], [1346, 1607, 257, -25700], [1395, 1558, 306, -30600], [1470, 1483, 381, -38100], [1520, 1433, 431, -43100]],
  [[1010, 2091, -90, 9000], [1050, 2051, -50, 5000], [1100, 2001, 0, 0], [1150, 1951, 50, -5000], [1175, 1926, 75, -7500], [1225, 1876, 125, -12500], [1275, 1826, 175, -17500], [1306, 1795, 206, -20600], [1381, 1720, 281, -28100], [1406, 1695, 306, -30600], [1481, 1620, 381, -38100]],
  [[1047, 2294, -93, 9300], [1090, 2251, -50, 5000], [1140, 2201, 0, 0], [1165, 2176, 25, -2500], [1218, 2123, 78, -7800], [1268, 2073, 128, -12800], [1318, 2023, 178, -17800], [1343, 1998, 203, -20300], [1378, 1963, 238, -23800], [1403, 1938, 263, -26300], [1478, 1863, 338, -33800]],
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
