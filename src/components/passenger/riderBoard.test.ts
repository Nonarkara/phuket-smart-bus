import type { Arrival } from "./arrivals";
import { pickNext } from "./riderBoard";

const bus = (plate: string, over: Partial<Arrival> = {}): Arrival =>
  ({ plate, dir: "fwd", awayM: 5_000, etaMin: 12, state: "driving", fixMs: 0, terminal: null, ...over });
const published = { arrivalMin: 960, waitMin: 30 };

describe("the pass never states a time it does not have", () => {
  it("a moving bus with a fresh signal is the answer, ahead of the timetable", () => {
    expect(pickNext([bus("A")], published)).toEqual({ kind: "live", min: 12, plate: "A" });
  });

  it("does not skip a standing bus to quote the one behind it", () => {
    const rows = [bus("A", { state: "standing", etaMin: null }), bus("B", { etaMin: 44 })];
    expect(pickNext(rows, published)).toMatchObject({ kind: "timetable", atMin: 960 });
    expect(pickNext(rows, null)).toMatchObject({ kind: "live", plate: "B" });
  });

  it("a late signal does not set the time", () => {
    expect(pickNext([bus("A", { state: "late" })], published).kind).toBe("timetable");
    expect(pickNext([bus("A", { state: "late" })], null)).toEqual({ kind: "none" });
  });

  it("with no bus and no timetable there is no time", () => {
    expect(pickNext([], null)).toEqual({ kind: "none" });
  });
});
