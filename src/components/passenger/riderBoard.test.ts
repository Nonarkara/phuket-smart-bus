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

  it("quotes the second bus when it beats the timetable", () => {
    const rows = [bus("A", { state: "standing", etaMin: null }), bus("B", { etaMin: 24 })];
    expect(pickNext(rows, published)).toEqual({ kind: "live", min: 24, plate: "B" });
  });

  it("without a recorded pace gives the distance of a moving bus, never minutes", () => {
    const rows = [bus("A", { awayM: 4_700, etaMin: null })];
    expect(pickNext(rows, { arrivalMin: 1785, waitMin: 426 })).toEqual({ kind: "distance", awayM: 4_700, plate: "A" });
    // 40 km away cannot be the bus the timetable has in 2 minutes
    expect(pickNext([bus("A", { awayM: 40_000, etaMin: null })], { arrivalMin: 960, waitMin: 2 }).kind).toBe("timetable");
  });

  it("a late signal does not set the time", () => {
    expect(pickNext([bus("A", { state: "late" })], published).kind).toBe("timetable");
    expect(pickNext([bus("A", { state: "late" })], null)).toEqual({ kind: "none" });
  });

  it("with no bus and no timetable there is no time", () => {
    expect(pickNext([], null)).toEqual({ kind: "none" });
  });
});
