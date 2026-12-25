import { gradeWays, LETTERS } from "./grades";
import { answer, areaOf, carsFor } from "./trip";

const at = (h: number, m = 0) => h * 60 + m;
const go = (area: string, people = 1, bags = 0, ready = at(12)) =>
  Object.fromEntries(gradeWays(answer(areaOf(area)!, ready, people, bags), ready, people).map((w) => [w.id, w]));

describe("the eight letters", () => {
  it("counts a big bag as a person: four fit one car, four with four bags need two", () => {
    expect([carsFor(4, 0), carsFor(2, 2), carsFor(4, 4), carsFor(1, 1), carsFor(3, 2)]).toEqual([1, 1, 2, 1, 2]);
  });

  it("keeps the points the owner gave", () => {
    const w = go("patong");
    expect(["taxi", "smart", "app", "van"].map((id) => w[id]!.grades!.A)).toEqual([3, 2, 2, 1]);
    expect(["taxi", "smart"].map((id) => w[id]!.grades!.C)).toEqual([3, 2]);
  });

  it("gives every way that arrives a whole number from 1 to 3 on every letter", () => {
    for (const area of ["patong", "kata", "oldtown", "rawai", "kathu", "naiyang"]) for (const people of [1, 2, 4, 8]) for (const ready of [at(12), at(17), at(23, 50)]) {
      for (const w of gradeWays(answer(areaOf(area)!, ready, people, people), ready, people)) {
        if (w.grades) for (const l of LETTERS) expect([1, 2, 3]).toContain(w.grades[l]);
      }
    }
  });

  it("works Budget out for each traveller, with the cars their bags need", () => {
    expect(go("patong").smart!.each).toEqual([100, 100]);
    expect(go("patong", 4).smart!.each).toEqual([100, 100]);
    expect(go("patong", 4).taxi!.each).toEqual([175, 250]); // one car
    expect(go("patong", 4, 4).taxi!.each).toEqual([350, 500]); // two
    expect(go("patong").smart!.grades!.B).toBe(3);
    expect([go("patong").taxi!, go("patong", 4).taxi!, go("patong", 4, 4).taxi!].map((w) => w.grades!.B)).toEqual([1, 2, 1]);
  });

  it("works Duration out against the fastest way, and gives 1 where no time is published", () => {
    const w = go("patong");
    expect([w.taxi, w.app, w.rent, w.smart, w.van].map((x) => x!.grades!.D)).toEqual([3, 3, 2, 2, 1]);
    expect(go("patong", 1, 0, at(23, 50)).smart!.grades!.D).toBe(1); // tomorrow's bus
  });

  it("takes a point off the bus for a second ride, and grades none that does not arrive", () => {
    expect(go("naiharn").smart!.grades!.A).toBe(1);
    expect(go("yamu").smart?.grades ?? null).toBeNull();
    expect(go("yamu").taxi!.grades).not.toBeNull();
  });
});
