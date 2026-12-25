import { readFileSync } from "node:fs";
import { answer, areaOf, car, doubtful, inlandBus, plain, searchStays, smartBus, stayOf, townBus, TO_STOP_MIN, type StayFile } from "./trip";

const at = (h: number, m = 0) => h * 60 + m;
const go = (area: string, ready: number, people = 1) => answer(areaOf(area)!, ready, people);

describe("bus or car from the airport", () => {
  it("takes the operator's times and leaves ten minutes to reach the stop", () => {
    const bus = smartBus(areaOf("patong")!, at(12), 1)!;
    expect(bus.departMin).toBe(at(12, 30)); // not 12:00, which leaves as they come out
    expect(bus.rideMin).toBe(90);
    expect(bus.estimate).toBe(false);
    expect(bus.endMin).toBe(at(12, 30) + 90 + bus.walkMin!);
    expect(smartBus(areaOf("patong")!, at(12, 20), 1)!.departMin).toBe(at(12, 20) + TO_STOP_MIN);
  });

  it("places a stop the timetable does not print between its neighbours, and says so", () => {
    const kata = smartBus(areaOf("kata")!, at(12), 1)!;
    expect(kata.estimate).toBe(true);
    expect(kata.rideMin).toBeGreaterThan(112);
    expect(kata.rideMin).toBeLessThan(127);
  });

  it("says bus to every size of group while one is running, and still tells how much later it is", () => {
    for (const people of [1, 2, 4, 8]) for (const bags of [0, people]) for (const area of ["patong", "karon", "kata", "kamala", "surin", "oldtown"]) {
      const a = answer(areaOf(area)!, at(12), people, bags);
      expect(a).toMatchObject({ take: "bus", because: "worth" });
      expect(a.laterMin).toBeGreaterThan(30);
    }
    expect(go("patong", at(12), 5).car.cars).toBe(2);
  });

  it("offers a short ride beside a long walk, and counts it where the walk is too far", () => {
    const rawai = go("rawai", at(12), 1);
    expect(rawai).toMatchObject({ take: "bus", because: "walk", bus: { fare: [100, 100], hop: { fare: [100, 200] } } });
    expect(go("bangtao", at(12)).bus!.kind).toBe("smart"); // a long walk, not a long ride from the other bus
    const naiharn = go("naiharn", at(12));
    expect(naiharn).toMatchObject({ take: "bus", because: "ride", bus: { walkMin: null, fare: [200, 300] } });
    expect(naiharn.bus!.endMin).toBe(naiharn.bus!.departMin + naiharn.bus!.rideMin + naiharn.bus!.hop!.minutes);
    expect(naiharn.save).toEqual([900 - 200, 1400 - 300]);
    expect(answer(areaOf("naiharn")!, at(12), 4, 4).bus!.fare).toEqual([600, 800]); // two cars from the stop
  });

  it("says taxi for two reasons only: no bus is running, or none goes there", () => {
    expect(go("patong", at(7)).take).toBe("bus"); // the first one, at 08:15
    expect(go("kamala", at(6, 45))).toMatchObject({ take: "car", because: "late" });
    expect(go("patong", at(23, 45))).toMatchObject({ take: "car", because: "late" });
    expect(go("patong", at(23, 45)).bus!.departMin).toBe(1440 + at(8, 15));
    expect(go("maikhao", at(12))).toMatchObject({ take: "car", because: "far" });
    expect(go("naithon", at(12))).toMatchObject({ take: "car", because: "far" }); // the stop is nearly as far as the airport
    // A long wait, or a group that would pay less by car, still gets the bus.
    expect(go("oldtown", at(6, 45))).toMatchObject({ take: "bus", bus: { waitMin: 105 } });
    const eight = answer(areaOf("thalang")!, at(12), 8, 0);
    expect(eight.take).toBe("bus");
    expect(eight.save[1]).toBeLessThanOrEqual(0);
  });

  it("goes by the printed times of Airport Bus 8411", () => {
    const town = go("oldtown", at(12)).bus!;
    expect(town).toMatchObject({ kind: "town", departMin: at(12, 30), rideMin: 65, fare: [100, 100], estimate: false });
    expect(go("naiyang", at(12)).bus).toMatchObject({ kind: "town", rideMin: 5, fare: [30, 30] });
    expect(townBus(areaOf("siray")!, at(15, 45), 1)!.rideMin).toBe(90); // Terminal 1 in the evening
    expect(townBus(areaOf("oldtown")!, at(22, 10), 1)!.rideMin).toBe(60); // the last run
    expect(doubtful(townBus(areaOf("oldtown")!, at(21, 30), 1)!)).toBe(true);
    expect(doubtful(town)).toBe(false);
  });

  it("counts the longest wait for 8580, which prints no times, and stops with its last bus", () => {
    const d = areaOf("chalong")!;
    expect(go("chalong", at(12)).bus).toMatchObject({ kind: "inland", departMin: at(13, 10), estimate: true, fare: [40, 120] });
    expect(inlandBus(d, at(18), 1)).toMatchObject({ departMin: at(18, 15), firstOfDay: false });
    expect(inlandBus(d, at(18, 15), 1)).toMatchObject({ departMin: 1440 + at(5, 45), firstOfDay: true });
    expect(inlandBus(d, at(23, 55), 1)!.departMin).toBe(1440 + at(5, 45));
    expect(go("rawai", at(12)).bus!.kind).toBe("smart"); // a printed time wins when the two are close
    expect(go("rawai", at(12)).others.map((b) => b.kind)).toEqual(["inland"]);
  });

  it("marks a price nobody publishes as an estimate, and allows for the evening rush", () => {
    expect(car(areaOf("kathu")!, at(12), 1).estimate).toBe(true);
    expect(car(areaOf("patong")!, at(12), 1).estimate).toBe(false);
    const late = (m: number) => { const c = car(areaOf("patong")!, m, 1); return c.endMin[1] - m; };
    expect(late(at(16, 30))).toBeGreaterThan(late(at(12)));
  });
});

describe("the hotel list", () => {
  const file = JSON.parse(readFileSync("public/data/stays.json", "utf8")) as StayFile;
  const keys = file.stays.map((row) => ({ row, key: plain(row[0]) }));

  it("finds a hotel without its accents, from any word of its name", () => {
    expect(searchStays(keys, "le méridien")[0]![0]).toMatch(/Meridien/);
    expect(searchStays(keys, "merlin patong")[0]![0]).toBe("Patong Merlin Hotel");
    expect(searchStays(keys, "กะตะ").length).toBeGreaterThan(0);
    expect(searchStays(keys, "holidayinn")[0]![0]).toMatch(/Holiday Inn/); // no space
    expect(searchStays(keys, "meridian")[0]![0]).toMatch(/Meridien/); // one letter wrong
    expect(searchStays(keys, "marriot").every((r) => /marriot/i.test(r[0]))).toBe(true);
    expect(searchStays(keys, "x")).toEqual([]);
    expect(searchStays(keys, "no such place at all")).toEqual([]);
  });

  it("gives every place an answer, at noon and after the last bus", () => {
    for (const row of file.stays) for (const ready of [at(12), at(23, 50)]) {
      const a = answer(stayOf(file, row), ready, 2);
      expect(a.car.endMin[1]).toBeGreaterThanOrEqual(a.car.endMin[0]);
      if (a.take === "bus") expect(a.bus!.walkMin ?? a.bus!.hop).not.toBeNull();
      else expect(["far", "late"]).toContain(a.because);
    }
  }, 60_000);
});
