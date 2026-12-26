/**
 * Kilograms of CO₂ for each traveller on this trip.
 *
 * A car's kilograms are shared by the people in it. A bus's depend on how many
 * ride and on what drives it, and nobody publishes either, so a bus is always a
 * range. Best case: 12 people on board, about half of the seats (assumed), at
 * what an electric or a diesel bus uses. Worst case: the average local bus in
 * Britain, empty hours included. The operator says its buses are electric and
 * low-emission without saying how many; 8411 names no fuel, so it counts as diesel.
 */
import { AIRPORT_LINE, type BusTrip, type CarTrip, type Destination, type Range } from "./trip";

/** UK government factors, 2025: an average car, a kilometre; an average local bus, a passenger and a kilometre. */
export const CAR_KG_PER_KM = 0.163;
const LOCAL_BUS_KG = 0.104;
export const ABOARD = 12;
/** The same figures as /opsim (fleetInvest.ts), kept here so a phone at the airport does not download the simulator. A test compares them. */
export const BUS_KG_PER_KM = { electric: 1.15 * 0.475, diesel: 2.7406 / 3.5 };

export const carKg = (d: Destination, { cars }: CarTrip, people: number) => (d.driveKm * CAR_KG_PER_KM * cars) / people;
export function busKg(d: Destination, b: BusTrip, { cars }: CarTrip, people: number): Range {
  const hop = b.walkMin === null && b.hop ? b.hop.km : 0;
  const km = b.kind === "smart" ? AIRPORT_LINE.stops[b.stop]!.alongM / 1000 : d.driveKm - hop;
  const more = (hop * CAR_KG_PER_KM * cars) / people;
  return [(km * (b.kind === "town" ? BUS_KG_PER_KM.diesel : BUS_KG_PER_KM.electric)) / ABOARD + more, km * LOCAL_BUS_KG + more];
}
