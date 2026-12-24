import { busDay, ridersText, serviceDate, type FixRow } from "./busDay";

const T0 = Date.parse("2026-12-23T08:00:00+07:00");
const fix = (min: number, lat: number, more: Partial<FixRow> = {}): FixRow => ({
  plate: "10-1207", fix_ms: T0 + min * 60_000, lat, lng: 98.3, speed_kph: 30, heading: 180, odometer_m: null, online: 1,
  route_id: null, destination: null, pax_on_board: 0, pax_up: 0, pax_down: 0, feed: "token", received_ms: null, ...more,
});

describe("busDay", () => {
  it("adds up the road between positions a minute apart", () => {
    const day = busDay([fix(1, 7.905), fix(0, 7.9), fix(2, 7.91)]);
    expect(day.parts).toHaveLength(1);
    expect(day.km).toBeCloseTo(1.105, 2);
    expect(day.longestSilence).toBeNull();
  });

  it("leaves a hole where the tracker was silent, and does not count the road across it", () => {
    const day = busDay([fix(0, 7.9), fix(1, 7.905), fix(31, 7.95), fix(32, 7.955)]);
    expect(day.parts.map((p) => p.length)).toEqual([2, 2]);
    expect(day.km).toBeCloseTo(1.105, 2);
    expect(day.longestSilence).toEqual({ from: T0 + 60_000, to: T0 + 31 * 60_000 });
  });

  it("does not join a jump no bus can make, and drops a position at 0, 0", () => {
    const day = busDay([fix(0, 7.9), fix(1, 8.1), fix(2, 0, { lng: 0 })]);
    expect(day.fixes).toHaveLength(2);
    expect(day.parts).toHaveLength(2);
    expect(day.km).toBe(0);
  });

  it("calls a counter that never moved no counter", () => {
    expect(ridersText([fix(0, 7.9)])).toBe("no counter");
    expect(ridersText([fix(0, 7.9, { pax_up: 3 }), fix(1, 7.9, { pax_on_board: 3 })])).toBe("3 on board");
    expect(ridersText([])).toBe("no counter");
  });

  it("keeps a bus after midnight with its own service day", () => {
    expect(serviceDate(Date.parse("2026-12-24T00:30:00+07:00"))).toBe("2026-12-23");
    expect(serviceDate(Date.parse("2026-12-24T03:01:00+07:00"))).toBe("2026-12-24");
  });
});
