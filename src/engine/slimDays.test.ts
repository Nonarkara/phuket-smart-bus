/** The four-week record must count buses that left, not only trips the tracker followed to the end. */
import { reachedAirport, slimDay } from "../../shared/pace";
import { readSlimDays, slimKey } from "../../shared/slimDays";
import { RESEARCH_RULES } from "../../shared/researchStore";
import type { SlimDay } from "../../shared/insights";
import { archiveSide } from "./archive";
import { measuredSupplyFor } from "./measuredSupply";

const DATE = "2026-12-20";
const at = (min: number) => Date.parse(`${DATE}T00:00:00+07:00`) + min * 60_000;
/** A bus driving `from` km to `to` km, a reading a minute. */
const drive = (start: number, from: number, to: number, kmPerMin = 0.4): [number, number][] =>
  Array.from({ length: Math.floor(Math.abs(to - from) / kmPerMin) + 1 }, (_, i) => [start + i, from + Math.sign(to - from) * kmPerMin * i]);

const departs = [500, 530, 560, 590, 620, 650];
const line = {
  routeId: "rawai-airport", loop: false, lengthM: 54_000,
  // The tracker followed only every other bus to Rawai.
  trips: [
    ...departs.filter((_, i) => i % 2 === 0).map((m) => ({ plate: "a", dir: "fwd", departMs: at(m), arriveMs: at(m + 140), minutes: 140 })),
    ...departs.map((m) => ({ plate: "b", dir: "rev", departMs: at(m), arriveMs: at(m + 150), minutes: 150 })),
  ],
  departures: departs.flatMap((m) => [{ dir: "fwd", departMs: at(m) }, { dir: "rev", departMs: at(m) }]),
  buses: [{ points: [...Array.from({ length: 20 }, (_, i): [number, number] => [300 + i, 46]), ...drive(320, 46, 0.2)] }],
};

describe("the slim day", () => {
  it("keeps every departure, also of a bus whose tracker went quiet on the way", () => {
    const l = slimDay({ date: DATE, lines: [line] }).lines[0]!;
    expect(l.trips.filter((t) => t.dir === "fwd")).toHaveLength(3);
    expect(l.left!.fwd).toEqual(departs.map(at));
  });

  it("makes the longest wait the wait between buses, not between complete trips", () => {
    const day = slimDay({ date: DATE, lines: [line] }) as SlimDay;
    expect(archiveSide([day], [DATE], "rawai-airport", "fwd").rows[0]!.longest).toBe(30);
    const old: SlimDay = { date: DATE, lines: [{ routeId: "rawai-airport", trips: line.trips }] };
    expect(archiveSide([old], [DATE], "rawai-airport", "rev").rows[0]!.left).toHaveLength(6);
  });

  it("sees the early bus that starts at Kata reach the airport", () => {
    const [[left, arrived]] = reachedAirport(DATE, line.buses) as [[number, number]];
    expect(Math.round((left - at(0)) / 60_000)).toBeGreaterThanOrEqual(319);
    expect(Math.round((arrived - at(0)) / 60_000)).toBeCloseTo(320 + 45 / 0.4, -1);
  });

  it("does not count a short run out of the airport and back, or a bus after a long silence", () => {
    expect(reachedAirport(DATE, [{ points: [...drive(300, 0, 8), ...drive(330, 8, 0)] }])).toEqual([]);
    expect(reachedAirport(DATE, [{ points: [[300, 46], [400, 0.5]] }])).toEqual([]);
  });

  it("gives the simulator the Kata bus and the bus that went quiet after Rawai", () => {
    const s = measuredSupplyFor(slimDay({ date: DATE, lines: [line] }) as SlimDay)!;
    expect(s.southbound).toEqual(departs);
    expect(s.northbound).toHaveLength(1 + departs.length);
    expect(s.northbound[0]!.airportArriveMin).toBeLessThan(450);
  });
});

describe("readSlimDays", () => {
  it("makes a full cached day slim, keeps it, and names the days it could not reach", async () => {
    const store = new Map([[`research:${RESEARCH_RULES}:${DATE}`, JSON.stringify({ date: DATE, lines: [line] })]]);
    let reads = 0;
    const env = {
      FIXES: { prepare: () => ({ bind: () => ({ all: async () => { reads++; return { results: [] }; } }) }) },
      GPS_HISTORY: { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => { store.set(k, v); } },
    };
    const got = await readSlimDays(env as never, ["2026-12-16", "2026-12-17", "2026-12-18", DATE], Date.now());
    expect(got.days.map((d) => d.date)).toEqual([DATE]);
    expect(got.pending).toEqual(["2026-12-18"]);
    expect(reads).toBe(2);
    expect(JSON.parse(store.get(slimKey(DATE))!).lines[0].buses).toBeUndefined();
  });

  it("still answers when the cache cannot be written", async () => {
    const env = {
      FIXES: {}, GPS_HISTORY: { get: async (k: string) => (k === `research:${RESEARCH_RULES}:${DATE}` ? JSON.stringify({ date: DATE, lines: [line] }) : null), put: async () => { throw new Error("busy"); } },
    };
    expect((await readSlimDays(env as never, [DATE], Date.now())).days).toHaveLength(1);
  });
});
