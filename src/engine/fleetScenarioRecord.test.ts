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
 */
const RECORDED: number[][][] = [
  [[750, 4132, -86, 8600], [811, 4071, -25, 2500], [836, 4046, 0, 0], [936, 3946, 100, -10000], [961, 3921, 125, -12500], [1036, 3846, 200, -20000], [1061, 3821, 225, -22500], [1134, 3748, 298, -29800], [1209, 3673, 373, -37300], [1309, 3573, 473, -47300], [1428, 3454, 592, -59200]],
  [[748, 3411, -87, 8700], [810, 3349, -25, 2500], [835, 3324, 0, 0], [935, 3224, 100, -10000], [1009, 3150, 174, -17400], [1034, 3125, 199, -19900], [1078, 3081, 243, -24300], [1103, 3056, 268, -26800], [1178, 2981, 343, -34300], [1278, 2881, 443, -44300], [1303, 2856, 468, -46800]],
  [[759, 3058, -77, 7700], [811, 3006, -25, 2500], [836, 2981, 0, 0], [910, 2907, 74, -7400], [985, 2832, 149, -14900], [1038, 2779, 202, -20200], [1063, 2754, 227, -22700], [1138, 2679, 302, -30200], [1163, 2654, 327, -32700], [1263, 2554, 427, -42700], [1357, 2460, 521, -52100]],
  [[767, 2992, -58, 5800], [800, 2959, -25, 2500], [825, 2934, 0, 0], [894, 2865, 69, -6900], [919, 2840, 94, -9400], [989, 2770, 164, -16400], [1064, 2695, 239, -23900], [1089, 2670, 264, -26400], [1164, 2595, 339, -33900], [1189, 2570, 364, -36400], [1289, 2470, 464, -46400]],
  [[772, 3604, -63, 6300], [810, 3566, -25, 2500], [835, 3541, 0, 0], [896, 3480, 61, -6100], [971, 3405, 136, -13600], [996, 3380, 161, -16100], [1050, 3326, 215, -21500], [1075, 3301, 240, -24000], [1150, 3226, 315, -31500], [1175, 3201, 340, -34000], [1275, 3101, 440, -44000]],
  [[750, 3828, -86, 8600], [811, 3767, -25, 2500], [836, 3742, 0, 0], [861, 3717, 25, -2500], [956, 3622, 120, -12000], [1039, 3539, 203, -20300], [1064, 3514, 228, -22800], [1117, 3461, 281, -28100], [1192, 3386, 356, -35600], [1292, 3286, 456, -45600], [1407, 3171, 571, -57100]],
  [[762, 4153, -82, 8200], [819, 4096, -25, 2500], [844, 4071, 0, 0], [869, 4046, 25, -2500], [963, 3952, 119, -11900], [1063, 3852, 219, -21900], [1088, 3827, 244, -24400], [1138, 3777, 294, -29400], [1242, 3673, 398, -39800], [1342, 3573, 498, -49800], [1462, 3453, 618, -61800]],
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
