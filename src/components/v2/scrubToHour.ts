import { pause, setSimulatedMinutes } from "../../engine/fleetSimulator";

/** Move the simulator's clock to an hour and hold it there, so the drawing
 *  shows where every bus would be. Only /opsim/replay has a clock to move. */
export function scrubToHour(hour: number) {
  setSimulatedMinutes(hour * 60);
  pause();
}
