import { describe, expect, it, vi, afterEach } from "vitest";
import { serviceDayWindow, type LineDay, type ResearchDay } from "../../shared/research";
import { PUBLISHED_DEPARTURES, serviceExtras, shortRunsOf, unrecordedOf } from "../../shared/serviceRecord";
import { buildBaseline, dowOfDate } from "../../shared/baseline";
import { RESEARCH_RULES, type D1Read } from "../../shared/researchStore";
import { slimKey } from "../../shared/slimDays";
import { onRequestGet as getBaseline } from "../../functions/api/research/baseline";
import type { CachedSlimDay } from "../../shared/pace";

const DATE = "2026-12-01"; // a Tuesday
const START = serviceDayWindow(DATE)![0];
const at = (min: number) => START + (min - 180) * 60_000; // service minute → epoch ms (03:00 is minute 180)

function line(over: Partial<LineDay> = {}): LineDay {
  return { routeId: "rawai-airport", name: "Airport – Rawai", from: "Airport", to: "Rawai", loop: false, lengthM: 54252, stops: [], buses: [], trips: [], departures: [], ...over };
}

describe("published departures", () => {
  it("lists terminal departures only, in service minutes", () => {
    expect(PUBLISHED_DEPARTURES.fwd).toHaveLength(30);
    expect(PUBLISHED_DEPARTURES.fwd[0]).toBe(8 * 60 + 15);
    // Rawai → Airport: five of the 28 trips start at Kata Palm, not the terminal.
    expect(PUBLISHED_DEPARTURES.rev).toHaveLength(23);
  });
});

describe("short runs", () => {
  const dep = (plate: string, min: number) => ({ plate, dir: "fwd" as const, departMs: at(min) });

  it("a run that went 40 km+ and stopped short is a short run once the day is over", () => {
    const l = line({
      departures: [dep("A", 600), dep("B", 700)],
      trips: [{ plate: "B", dir: "fwd", departMs: at(700), arriveMs: at(830), minutes: 130, avgKph: 25, stopMin: [] }],
      buses: [
        { plate: "A", feed: "token", points: [[600, 0], [650, 30], [700, 45]] },
        { plate: "B", feed: "token", points: [[700, 0], [830, 53.2]] },
      ],
    });
    expect(shortRunsOf(l, START, true)).toEqual([{ plate: "A", departMin: 600, maxKm: 45 }]);
  });

  it("a bus still on its way is not a short run yet", () => {
    const l = line({ departures: [dep("A", 600)], buses: [{ plate: "A", feed: "token", points: [[600, 0], [660, 45]] }] });
    expect(shortRunsOf(l, START, false)).toEqual([]);
    // …but one seen long after leaving, with no arrival, is.
    const settled = line({ departures: [dep("A", 600)], buses: [{ plate: "A", feed: "token", points: [[600, 0], [700, 45], [820, 45]] }] });
    expect(shortRunsOf(settled, START, false)).toHaveLength(1);
  });

  it("a run under 40 km is not a short working", () => {
    const l = line({ departures: [dep("A", 600)], buses: [{ plate: "A", feed: "token", points: [[600, 0], [640, 20]] }] });
    expect(shortRunsOf(l, START, true)).toEqual([]);
  });
});

describe("published departures with no departure recorded", () => {
  it("is null when the line reported nothing: a gap in the record, not a day of no service", () => {
    expect(unrecordedOf(line(), START, true, at(1400))).toBeNull();
  });

  it("lists only slots whose window has closed on a running day", () => {
    const first = PUBLISHED_DEPARTURES.fwd[0]!; // 495
    const l = line({ buses: [{ plate: "A", feed: "token", points: [[500, 1]] }], departures: [{ plate: "A", dir: "fwd", departMs: at(first + 3) }] });
    const midday = unrecordedOf(l, START, false, at(first + 60))!;
    expect(midday.fwd).not.toContain(first); // recorded within 15 min
    expect(midday.fwd).toContain(PUBLISHED_DEPARTURES.fwd[1]); // an hour on with nothing recorded
    expect(midday.fwd).not.toContain(PUBLISHED_DEPARTURES.fwd[19]); // still ahead
    const done = unrecordedOf(l, START, true, at(1500))!;
    expect(done.fwd).toContain(PUBLISHED_DEPARTURES.fwd[19]);
    expect(done.windowMin).toBe(15);
  });

  it("serviceExtras covers the Airport line only", () => {
    const day: ResearchDay = { date: DATE, fixes: 1, lines: [line({ buses: [{ plate: "A", feed: "token", points: [] }] }), line({ routeId: "patong" })], unassigned: [] };
    expect(Object.keys(serviceExtras(day, true, at(1500)))).toEqual(["rawai-airport"]);
  });
});

function slim(date: string, departMins: number[], minutes = 130): CachedSlimDay {
  const s = serviceDayWindow(date)![0];
  return { date, lines: [{ routeId: "rawai-airport", loop: false, lengthM: 54252, trips: departMins.map((m) => ({ plate: "A", dir: "fwd", departMs: s + (m - 180) * 60_000, minutes })) }] };
}

describe("baseline", () => {
  it("weekday of a service date", () => {
    expect(dowOfDate(DATE)).toBe(2);
  });

  it("is null under three days and a number from three", () => {
    const two = buildBaseline([slim("2026-12-01", [540, 600]), slim("2026-12-08", [540, 600])], 2);
    expect(two.days).toBe(2);
    expect(two.lines[0]!.dirs.fwd!.runMin).toBeNull();
    expect(two.lines[0]!.dirs.fwd!.hours.every((h) => h.perDay === null && h.gapMin === null)).toBe(true);

    const three = buildBaseline(["2026-12-01", "2026-12-08", "2026-12-15"].map((d) => slim(d, [540, 600, 690])), 2);
    const fwd = three.lines[0]!.dirs.fwd!;
    expect(fwd.runMin).toEqual({ median: 130, p85: 130, trips: 9 });
    expect(fwd.hours.find((h) => h.hour === 9)).toEqual({ hour: 9, days: 3, perDay: 1, gapMin: 60 });
    expect(fwd.hours.find((h) => h.hour === 10)).toMatchObject({ perDay: 1, gapMin: 90 });
    expect(three.basis).toMatch(/^recorded departures/);
  });

  it("ignores other weekdays", () => {
    const b = buildBaseline([slim("2026-12-02", [540])], 2); // a Wednesday
    expect(b.days).toBe(0);
    expect(b.lines).toEqual([]);
  });
});

describe("baseline endpoint", () => {
  afterEach(() => vi.useRealTimers());

  it("answers small, names its basis, and caches only a complete answer", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T06:00:00Z"));
    const store = new Map<string, string>();
    // Every Tuesday since the record began, seeded.
    for (let d = new Date("2026-10-06T12:00:00Z"); d < new Date("2026-12-12T00:00:00Z"); d = new Date(d.getTime() + 7 * 86_400_000)) {
      const date = d.toISOString().slice(0, 10);
      store.set(slimKey(date), JSON.stringify(slim(date, [540, 600, 660, 720, 780, 840])));
    }
    const kv = {
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      put: vi.fn(async (k: string, v: string) => { store.set(k, v); }),
    };
    const empty: D1Read = { prepare: () => ({ bind: () => ({ all: async <T>() => ({ results: [] as T[] }) }) }) };
    const res = await getBaseline({ request: new Request("https://bus.nonarkara.org/api/research/baseline?dow=2"), env: { FIXES: empty, GPS_HISTORY: kv } });
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.ok).toBe(true);
    expect(body.dow).toBe(2);
    expect(body.days).toBeGreaterThanOrEqual(3);
    expect(body.pending).toEqual([]);
    expect(text.length).toBeLessThan(10_000);
    expect(body.lines[0].dirs.fwd.runMin).toMatchObject({ median: 130 });
    expect([...store.keys()].some((k) => k.startsWith(`research:baseline:${RESEARCH_RULES}:`))).toBe(true);

    const bad = await getBaseline({ request: new Request("https://bus.nonarkara.org/api/research/baseline?dow=9"), env: { FIXES: empty, GPS_HISTORY: kv } });
    expect(bad.status).toBe(400);
  });
});
