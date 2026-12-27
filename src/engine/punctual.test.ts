import { describe, expect, it } from "vitest";
import { AIRPORT, passedMs, printedTrip, RAWAI, runsOf, type Fix } from "@shared/punctual";
import { lostOn, PUNCTUAL, span } from "./punctual";

const MIN = 60_000;
/** A bus driven evenly between two points, one fix a minute. */
const drive = (from: { lat: number; lng: number }, to: { lat: number; lng: number }, startMin: number, minutes: number): Fix[] =>
  Array.from({ length: minutes + 1 }, (_, i) => ({ ms: (startMin + i) * MIN, lat: from.lat + ((to.lat - from.lat) * i) / minutes, lng: from.lng + ((to.lng - from.lng) * i) / minutes }));

describe("runsOf", () => {
  it("cuts a day into the runs between the two terminals", () => {
    const day = [...drive(AIRPORT, RAWAI, 0, 120), ...drive(RAWAI, AIRPORT, 125, 120)];
    const runs = runsOf(day);
    expect(runs.map((r) => r.way)).toEqual(["fwd", "rev"]);
    expect(runs.every((r) => r.leftMs !== null && r.reachedMs !== null)).toBe(true);
  });
  it("does not call it an arrival when the tracker was silent for more than 15 minutes", () => {
    const day = drive(RAWAI, AIRPORT, 0, 120).filter((f) => f.ms < 50 * MIN || f.ms > 70 * MIN);
    const runs = runsOf(day);
    expect(runs[0]).toMatchObject({ way: "rev", reachedMs: null });
    expect(runs[1]).toMatchObject({ way: "rev", leftMs: null });
  });
  it("drops a bus that came back to the terminal it left", () => {
    const near = { lat: 8.08, lng: 98.307 };
    expect(runsOf([...drive(AIRPORT, near, 0, 6), ...drive(near, AIRPORT, 7, 6)])).toEqual([]);
  });
});

describe("passedMs", () => {
  const stop = { lat: 7.94, lng: 98.31 };
  it("times a bus that waits at the stop when it leaves, not when it comes", () => {
    const wait = Array.from({ length: 11 }, (_, i) => ({ ms: (61 + i) * MIN, ...stop }));
    const [run] = runsOf([...drive(RAWAI, stop, 0, 60), ...wait, ...drive(stop, AIRPORT, 72, 60)]);
    const left = passedMs(run!, stop.lat)! / MIN;
    expect(left).toBeGreaterThan(71);
    expect(left).toBeLessThan(74);
  });
  it("says nothing when the fixes either side are far apart", () => {
    const [run] = runsOf(drive(RAWAI, AIRPORT, 0, 120).filter((f) => f.ms < 55 * MIN || f.ms > 66 * MIN));
    expect(passedMs(run!, stop.lat)).toBeNull();
  });
});

it("matches a run to a printed departure only when it is close", () => {
  const trips = [{ depart: 600 }, { depart: 630 }];
  expect(printedTrip(trips, 603)).toBe(trips[0]);
  expect(printedTrip(trips, 616)).toBeNull();
});

describe("the counted file", () => {
  it("keeps every spread in order and every hour at eight buses or more", () => {
    for (const side of Object.values(PUNCTUAL.ways)) for (const ride of [...side.toEnd, ...side.legs]) for (const h of ride.hours) for (const s of [h.now, h.then]) {
      if (!s) continue;
      expect(s.n).toBeGreaterThanOrEqual(8);
      expect(s.early <= s.mid && s.mid <= s.late).toBe(true);
    }
  });
  it("has the stretch the page names as the slowest of its direction", () => {
    const worst = (way: "fwd" | "rev") => PUNCTUAL.ways[way].legs.flatMap((l) => l.hours.map((h) => ({ l, lost: lostOn(l, h.hour) ?? 0 }))).sort((a, b) => b.lost - a.lost)[0]!.l;
    expect(worst("rev")).toMatchObject({ from: "surin", to: "cherngtalay" });
    expect(worst("fwd")).toMatchObject({ from: "kamala", to: "patong" });
  });
});

it("says minutes as people do", () => {
  expect([45, 60, 115].map(span)).toEqual(["45 min", "1 h", "1 h 55 min"]);
});
