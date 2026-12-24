/**
 * The service model — the record against the plan.
 *
 * These are the numbers an operator reads off the wall and acts on, so each
 * one is pinned here: the frame (a service day starts at 03:00, so a 00:30
 * arrival is 1470 and not −1380), what the supply in force is made of, and
 * the difference between "recorded" and "planned".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDayModelFor } from "./demandSupplyEngine";
import { AIRPORT_PUBLISHED } from "./publishedRunning";
import * as flights from "./opsFlightSchedule";
import type { ServiceDay, ServiceDeparture, ServiceTrip } from "@shared/research";
import {
  __resetLiveService,
  airportService,
  getLiveServiceState,
  SERVICE_POLL_MS,
  startLiveService,
  directionService,
  liveSupplyFrom,
  parseFleetTotals,
  parseServiceDay,
  toServiceFrame,
  type LiveServiceDay,
} from "./liveService";
import {
  getAirportDepartures, getAirportboundTrips, getLiveAirportSupply,
  getPublishedAirportTrips, getSupplyVersion, setClockOverride,
  setLiveAirportSupply, setMeasuredAirportSupply,
} from "./fleetSimulator";

const trip = (plate: string, dir: "fwd" | "rev" | "lap", departMin: number, arriveMin: number, minutes: number): ServiceTrip => ({
  plate,
  dir,
  departMin,
  arriveMin,
  minutes,
});

const departure = (plate: string, dir: "fwd" | "rev", departMin: number): ServiceDeparture => ({ plate, dir, departMin });

const day = (lines: ServiceDay["lines"], extra: Partial<LiveServiceDay> = {}): LiveServiceDay => ({
  date: "2026-10-28",
  finished: false,
  computedAt: "2026-10-28T12:00:00.000Z",
  fixes: 1000,
  lines,
  unassigned: 24,
  fleet: null,
  ...extra,
});

describe("the service-day frame", () => {
  it("maps the wall clock into the frame, so 03:00 is 180 and 00:30 is 1470", () => {
    expect(toServiceFrame(180)).toBe(180); //  03:00 — the day starts
    expect(toServiceFrame(1170)).toBe(1170); // 19:30 — after the day starts
    expect(toServiceFrame(1440)).toBe(1440); // 00:00 — 24:00 of the service day
    expect(toServiceFrame(60)).toBe(1500); //  01:00 — belongs to the next morning
    expect(toServiceFrame(179)).toBe(1619); //  02:59 — belongs to the day that began yesterday
  });
});

describe("directionService — the plan against the record", () => {
  const published = [
    { departMin: 495, arriveMin: 615, minutes: 120 },
    { departMin: 600, arriveMin: 730, minutes: 130 },
    { departMin: 700, arriveMin: 830, minutes: 130 },
  ];
  const recorded = [trip("10-1200", "fwd", 573, 704, 131), trip("10-1201", "fwd", 602, 727, 125)];

  it("counts what ran, and what is still due", () => {
    const d = directionService(published, recorded, [], 600); // 10:00
    expect(d.published).toEqual([495, 600, 700]);
    expect(d.departed).toEqual([573, 602]);
    expect(d.arrived).toEqual([704, 727]);
    expect(d.stillDue).toBe(1); // the 700 departure is still ahead
    expect(d.nextPublishedMin).toBe(700);
    expect(d.lastRecordedMin).toBe(602);
  });

  it("measures the recorded trip against the published one, in minutes", () => {
    const d = directionService(published, recorded, [], 600);
    expect(d.recordedTripMin).toBe(128); // (131 + 125) / 2
    expect(d.publishedTripMin).toBe(130);
  });

  it("measures the cadence of both", () => {
    const d = directionService(published, recorded, [], 600);
    // Published gaps: 495 → 600 is 105, 600 → 700 is 100. The median of two
    // is their mean.
    expect(d.publishedGapMin).toBe(102.5);
    expect(d.recordedGapMin).toBe(29);
  });

  it("reports nothing rather than zero when the record is empty", () => {
    const d = directionService(published, [], [], 600);
    expect(d.departed).toEqual([]);
    expect(d.arrived).toEqual([]);
    expect(d.recordedTripMin).toBeNull();
    expect(d.recordedGapMin).toBeNull();
    expect(d.lastRecordedMin).toBeNull();
  });
});

describe("directionService — a bus that has left but not yet arrived", () => {
  const published = [{ departMin: 495, arriveMin: 615, minutes: 120 }];
  // 10-1202 left the airport at 09:30 (570) and is still on the road at 10:00.
  const recorded = [trip("10-1200", "fwd", 480, 611, 131)];
  const leaving = [departure("10-1200", "fwd", 480), departure("10-1202", "fwd", 570)];

  it("counts the departure now and the arrival only when it comes", () => {
    const d = directionService(published, recorded, leaving, 600);
    expect(d.departed).toEqual([480, 570]); // both buses have gone out
    expect(d.arrived).toEqual([611]);       // only one has got there
  });

  it("counts a run once when it is both a trip and a departure", () => {
    const d = directionService(published, recorded, [departure("10-1200", "fwd", 480)], 600);
    expect(d.departed).toEqual([480]);
  });

  it("measures the cadence of what has left, not of what has arrived", () => {
    expect(directionService(published, recorded, leaving, 600).recordedGapMin).toBe(90);
  });
});

describe("liveSupplyFrom — the supply in force", () => {
  const airport = {
    routeId: "rawai-airport",
    name: "Airport ↔ Rawai",
    from: "Airport",
    to: "Rawai",
    loop: false,
    lengthM: 54_252,
    buses: 11,
    trips: [
      trip("10-1200", "fwd", 573, 704, 131),
      trip("10-1201", "rev", 406, 534, 128),
    ],
    departures: [departure("10-1200", "fwd", 573), departure("10-1201", "rev", 406)],
  };

  it("is the recorded departures plus the published ones still ahead", () => {
    const supply = liveSupplyFrom(day([airport]), 600); // 10:00
    expect(supply).not.toBeNull();
    const published = getPublishedAirportTrips();
    const publishedSouthAhead = published.southbound.filter((t) => toServiceFrame(t.departMin) > 600).map((t) => t.departMin);
    expect(supply!.southbound).toEqual([573, ...publishedSouthAhead].sort((a, b) => a - b));
    expect(supply!.southbound).toContain(573);
    expect(supply!.southbound.length).toBe(1 + publishedSouthAhead.length);
  });

  it("drops a published departure once its time has passed and no trip recorded it", () => {
    const supply = liveSupplyFrom(day([airport]), 600)!;
    const published = getPublishedAirportTrips();
    const past = published.southbound.filter((t) => toServiceFrame(t.departMin) <= 600);
    for (const t of past) expect(supply.southbound).not.toContain(t.departMin);
  });

  it("carries the northbound trips with the minute they reached the curb", () => {
    const supply = liveSupplyFrom(day([airport]), 600)!;
    expect(supply.northbound[0]).toEqual({ originDepMin: 406, airportArriveMin: 534 });
  });

  it("counts a bus that has left but not arrived: south as a departure, north at the measured pace", () => {
    const onRoad = {
      ...airport,
      trips: [trip("10-1201", "rev", 406, 534, 128), trip("10-1203", "rev", 440, 566, 126), trip("10-1204", "rev", 470, 600, 130)],
      departures: [
        departure("10-1201", "rev", 406), departure("10-1203", "rev", 440), departure("10-1204", "rev", 470),
        departure("10-1202", "fwd", 585),   // left the airport at 09:45, still driving
        departure("10-1205", "rev", 590),   // left Rawai at 09:50, still driving
      ],
    };
    const supply = liveSupplyFrom(day([onRoad]), 600)!;
    expect(supply.southbound).toContain(585);
    // the three completed northbound trips keep their real arrivals …
    expect(supply.northbound.find((t) => t.originDepMin === 406)).toEqual({ originDepMin: 406, airportArriveMin: 534 });
    // … and the one still on the road arrives at its departure + the median of the three (128 min)
    expect(supply.northbound.find((t) => t.originDepMin === 590)).toEqual({ originDepMin: 590, airportArriveMin: 718 });
    // a completed trip is never counted twice
    expect(supply.northbound.filter((t) => t.originDepMin === 406)).toHaveLength(1);
  });

  it("still works on an older body that carries trips and no departures", () => {
    const old = { ...airport, departures: [] };
    const supply = liveSupplyFrom(day([old]), 600)!;
    expect(supply.southbound).toContain(573);
    expect(supply.northbound[0]).toEqual({ originDepMin: 406, airportArriveMin: 534 });
  });

  it("preserves a known departure when the previous trips lack valid pace samples", () => {
    const parsed = parseServiceDay({ ...day([]), lines: [{
      ...airport,
      trips: [
        { ...trip("10-1201", "rev", 406, 534, 128), minutes: undefined },
        trip("10-1202", "rev", 440, 566, 0),
        trip("10-1203", "rev", 470, 600, -130),
        { ...trip("10-1204", "rev", 480, 610, 130), dir: "unknown" },
      ],
      departures: [departure("10-1205", "rev", 590)],
    }] });
    expect(parsed?.lines[0].trips).toHaveLength(3);
    expect(liveSupplyFrom(parsed!, 600)?.northbound).toContainEqual({
      originDepMin: 590,
      airportArriveMin: 590 + AIRPORT_PUBLISHED.rev,
    });
    expect(parsed?.lines[0].trips.some((t) => t.plate === "10-1205")).toBe(false);
  });

  it("is null when the record has no airport line at all", () => {
    expect(liveSupplyFrom(day([]), 600)).toBeNull();
  });
});

describe("airportService — the day's numbers", () => {
  const lines: ServiceDay["lines"] = [
    {
      routeId: "rawai-airport",
      name: "Airport ↔ Rawai",
      from: "Airport",
      to: "Rawai",
      loop: false,
      lengthM: 54_252,
      buses: 11,
      trips: [trip("10-1200", "fwd", 573, 704, 131), trip("10-1201", "rev", 406, 534, 128)],
      departures: [departure("10-1200", "fwd", 573), departure("10-1201", "rev", 406)],
    },
    {
      routeId: "patong-old-bus-station",
      name: "Old Town ↔ Patong",
      from: "Old Town",
      to: "Patong",
      loop: false,
      lengthM: 29_333,
      buses: 6,
      trips: [trip("10-1300", "fwd", 500, 560, 60)],
      departures: [departure("10-1300", "fwd", 500)],
    },
  ];

  it("counts the buses and the trips the record holds", () => {
    const s = airportService(day(lines), 600);
    expect(s.tripsRecorded).toBe(3);
    expect(s.busesSeen).toBe(11 + 6 + 24); // on lines + the town fleet
    expect(s.lines.map((l) => l.routeId)).toEqual(["rawai-airport", "patong-old-bus-station"]);
  });

  it("splits the airport line by direction", () => {
    const s = airportService(day(lines), 600);
    expect(s.southbound.departed).toEqual([573]);
    expect(s.northbound.departed).toEqual([406]);
    expect(s.southbound.arrived).toEqual([704]);
    expect(s.northbound.arrived).toEqual([534]);
  });
});

describe("parseServiceDay — the endpoint's answer", () => {
  it("reads a good body", () => {
    const parsed = parseServiceDay({
      ok: true,
      date: "2026-10-28",
      finished: false,
      computedAt: "2026-10-28T12:00:00.000Z",
      fixes: 26_022,
      unassigned: 24,
      lines: [
        {
          routeId: "rawai-airport",
          name: "Airport ↔ Rawai",
          from: "Airport",
          to: "Rawai",
          loop: false,
          lengthM: 54_252,
          buses: 11,
          trips: [{ plate: "10-1200", dir: "fwd", departMin: 573, arriveMin: 704, minutes: 131 }],
          departures: [{ plate: "10-1200", dir: "fwd", departMin: 573 }, { plate: "10-1202", dir: "fwd", departMin: 600 }, { plate: "x", dir: "sideways", departMin: 1 }],
        },
      ],
      fleet: { date: "2026-10-28", vehicles: 43, km: 4371.2, kmBasis: "mixed", runs: 220, coveragePct: 99.9 },
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.fixes).toBe(26_022);
    expect(parsed!.lines[0]!.trips[0]!.departMin).toBe(573);
    // departures are read, and a malformed one is dropped rather than refusing the day
    expect(parsed!.lines[0]!.departures).toEqual([
      { plate: "10-1200", dir: "fwd", departMin: 573 },
      { plate: "10-1202", dir: "fwd", departMin: 600 },
    ]);
    expect(parsed!.fleet?.km).toBe(4371.2);
  });

  it("reads a body with no departures at all as none recorded", () => {
    const parsed = parseServiceDay({
      ok: true, date: "2026-10-28", lines: [{ routeId: "rawai-airport", trips: [{ plate: "10-1200", dir: "fwd", departMin: 573, arriveMin: 704, minutes: 131 }] }],
    });
    expect(parsed!.lines[0]!.departures).toEqual([]);
  });

  it("refuses a body it cannot trust", () => {
    expect(parseServiceDay(null)).toBeNull();
    expect(parseServiceDay({ ok: false, error: "nope" })).toBeNull();
    expect(parseServiceDay({ ok: true, date: "2026-10-28" })).toBeNull();
    expect(parseServiceDay({ ok: true, date: "2026-10-28", lines: [{ routeId: "x", trips: [{ plate: "1" }] }] })).toBeNull();
    expect(parseServiceDay({ ok: true, date: "2026-10-28", lines: [{ routeId: "x", trips: [{ plate: "1", departMin: "no", arriveMin: 1 }] }] })).toBeNull();
  });

  it("keeps the collector's day as null when there is none", () => {
    expect(parseFleetTotals(null)).toBeNull();
    expect(parseFleetTotals({ date: "2026-10-28", km: null })).toEqual({
      date: "2026-10-28",
      vehicles: null,
      moved: null,
      km: null,
      kmBasis: null,
      runs: null,
      hoursMoving: null,
      reachedAirport: null,
      noFix: null,
      countersReporting: null,
      coveragePct: null,
      updatedAt: null,
    });
  });
});

describe("the live supply slot in the engine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T05:00:00Z"));
    setLiveAirportSupply({
      date: "2026-10-28",
      dow: 3,
      southbound: [573, 603],
      northbound: [{ originDepMin: 406, airportArriveMin: 534 }],
      medianTripMin: 131,
    });
  });

  afterEach(() => {
    setClockOverride(null);
    setLiveAirportSupply(null);
    setMeasuredAirportSupply({});
    vi.useRealTimers();
  });

  it("does not override the replay while the real clock is not in force", () => {
    setMeasuredAirportSupply({
      3: { date: "2026-10-21", southbound: [540], northbound: [], medianTripMin: 120 },
    });
    setClockOverride(null);
    expect(getAirportDepartures(3)).toEqual([540]);
    const replay = getDayModelFor(3);
    setClockOverride(() => 600);
    expect(getDayModelFor(3)).not.toBe(replay);
    setClockOverride(null);
    expect(getAirportDepartures(3)).toEqual([540]);
    expect(getDayModelFor(3).trips.map((run) => run.depMin)).toEqual(replay.trips.map((run) => run.depMin));
  });

  it("takes over the moment the real clock is in force", () => {
    setClockOverride(() => 600);
    expect(getAirportDepartures(3)).toEqual([573, 603]);
    expect(getAirportboundTrips(3)).toEqual([{ originDepMin: 406, airportArriveMin: 534 }]);
  });

  it("does not judge the service by its weekday — LIVE is one day", () => {
    vi.setSystemTime(new Date("2026-10-28T18:00:00Z"));
    setClockOverride(() => 60);
    expect(getAirportDepartures(4)).toEqual([573, 603]);
  });
});

describe("polling recorded service", () => {
  const airport = (arriveMin = 534, minutes = 128): ServiceDay["lines"][number] => ({
    routeId: "rawai-airport",
    name: "Airport ↔ Rawai",
    from: "Airport",
    to: "Rawai",
    loop: false,
    lengthM: 54_252,
    buses: 1,
    trips: [trip("10-1201", "rev", 406, arriveMin, minutes)],
    departures: [],
  });
  const onRecord = (value: LiveServiceDay) => new Response(JSON.stringify(value));
  let stop: (() => void) | undefined;
  const fetchRecord = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T05:00:00Z"));
    fetchRecord.mockReset();
    // The baseline is a second endpoint; these tests script the service record only.
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("/api/research/baseline") ? Promise.resolve(new Response("{}", { status: 404 })) : fetchRecord(input, init));
    setClockOverride(() => 720);
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    __resetLiveService();
    setLiveAirportSupply(null);
    setClockOverride(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("installs a corrected arrival and a median-only revision, then ignores an identical poll", async () => {
    const initial = day([airport()]);
    const corrected = day([airport(548)]);
    const medianOnly = day([airport(548, 142)]);
    fetchRecord.mockResolvedValueOnce(onRecord(initial))
      .mockResolvedValueOnce(onRecord(corrected))
      .mockResolvedValueOnce(onRecord(medianOnly))
      .mockResolvedValueOnce(onRecord(medianOnly));
    stop = startLiveService();
    await vi.advanceTimersByTimeAsync(0);
    const version = getSupplyVersion();
    expect(getDayModelFor(3).outbound.returnTrips.find((run) => run.originDepMin === 406)?.airportArriveMin).toBe(534);

    await vi.advanceTimersByTimeAsync(SERVICE_POLL_MS);
    expect(getSupplyVersion()).toBe(version + 1);
    expect(getDayModelFor(3).outbound.returnTrips.find((run) => run.originDepMin === 406)?.airportArriveMin).toBe(548);

    await vi.advanceTimersByTimeAsync(SERVICE_POLL_MS);
    expect(getSupplyVersion()).toBe(version + 2);
    expect(getLiveAirportSupply()?.medianTripMin).toBe(142);
    await vi.advanceTimersByTimeAsync(SERVICE_POLL_MS);
    expect(getSupplyVersion()).toBe(version + 2);
  });

  it.each([
    { departures: [406, 440], arrivals: [580, 565], preferred: 440 },
    { departures: [395, 405], arrivals: [560, 530], preferred: 395 },
  ])("assigns the latest feasible departure when airport arrivals cross", async ({ departures, arrivals, preferred }) => {
    const schedule = vi.spyOn(flights, "getOpsFlightScheduleFor").mockReturnValue([
      { flightNo: "TG1", airline: "Thai", city: "Bangkok", airportCode: "BKK", pax: 200,
        schedMin: 780, timeLabel: "13:00", type: "dep", terminal: "D", mode: "flight",
        aircraftCode: "A333", aircraftName: "Airbus A330", seats: 250, loadPct: 80 },
    ]);
    const [first, second] = departures;
    const [firstArrival, secondArrival] = arrivals;
    try {
      fetchRecord.mockResolvedValueOnce(onRecord(day([{
        ...airport(),
        trips: [trip("1", "rev", first!, firstArrival!, firstArrival! - first!),
          trip("2", "rev", second!, secondArrival!, secondArrival! - second!)],
      }])));
      stop = startLiveService();
      await vi.advanceTimersByTimeAsync(0);
      const boarded = getDayModelFor(3).outbound.returnTrips.filter((run) => run.boarded > 0);
      expect(boarded.map((run) => run.originDepMin)).toEqual([preferred]);
    } finally {
      schedule.mockRestore();
    }
  });

  it("keeps the same day's last tracker supply during an outage", async () => {
    fetchRecord.mockResolvedValueOnce(onRecord(day([airport()])))
      .mockRejectedValueOnce(new Error("outage"));
    stop = startLiveService();
    await vi.advanceTimersByTimeAsync(0);
    const version = getSupplyVersion();
    await vi.advanceTimersByTimeAsync(SERVICE_POLL_MS);
    expect(getSupplyVersion()).toBe(version);
    expect(getLiveAirportSupply()?.date).toBe("2026-10-28");
    expect(getLiveServiceState()).toMatchObject({ status: "offline", service: { date: "2026-10-28" } });
  });

  it.each(["outage", "missing airport", "wrong date"])("expires yesterday across 03:00 with %s and recovers", async (failure) => {
    vi.setSystemTime(new Date("2026-10-28T19:59:00Z"));
    fetchRecord.mockResolvedValueOnce(onRecord(day([airport()])));
    if (failure === "outage") fetchRecord.mockRejectedValueOnce(new Error("outage"));
    else fetchRecord.mockResolvedValueOnce(onRecord(failure === "wrong date"
      ? day([airport()]) : day([], { date: "2026-10-29" })));
    fetchRecord.mockResolvedValueOnce(onRecord(day([airport()], { date: "2026-10-29" })));
    stop = startLiveService();
    await vi.advanceTimersByTimeAsync(0);
    expect(getLiveAirportSupply()?.date).toBe("2026-10-28");
    await vi.advanceTimersByTimeAsync(60_001);
    expect(getLiveAirportSupply()).toBeNull(); // even before the next poll finishes
    await vi.advanceTimersByTimeAsync(SERVICE_POLL_MS - 60_001);
    expect(getLiveServiceState()).toMatchObject({ status: "offline", service: { date: "2026-10-28" } });
    expect(getAirportboundTrips()).not.toContainEqual({ originDepMin: 406, airportArriveMin: 534 });
    await vi.advanceTimersByTimeAsync(SERVICE_POLL_MS);
    expect(getLiveAirportSupply()?.date).toBe("2026-10-29");
    expect(getLiveServiceState()).toMatchObject({ status: "live", service: { date: "2026-10-29" } });
  });
});

describe("the service date", () => {
  it("is the day that began at 03:00, not the calendar date", async () => {
    const { bangkokServiceDate } = await import("./time");
    // 2026-10-28 02:00 Bangkok = 2026-10-27 19:00 UTC → still Tuesday's day.
    expect(bangkokServiceDate(Date.parse("2026-10-27T19:00:00Z"))).toBe("2026-10-27");
    // 2026-10-28 04:00 Bangkok → Wednesday's day has begun.
    expect(bangkokServiceDate(Date.parse("2026-10-27T21:00:00Z"))).toBe("2026-10-28");
  });
});

describe("the monitor's readings", () => {
  const published = (mins: number[]) => mins.map((m) => ({ trip: 1, departMin: m, arriveMin: m + 130, minutes: 130 }));
  const hours = (list: [number, number | null, number | null][]) => list.map(([hour, perDay, gapMin]) => ({ hour, days: 5, perDay, gapMin }));

  it("opens a gap only while the plan still has a departure to come", () => {
    const pub = published([480, 540, 600, 660]);
    const open = directionService(pub, [], [{ plate: "A", dir: "fwd", departMin: 480 }, { plate: "B", dir: "fwd", departMin: 540 }], 600 - 1);
    expect(open.gapNow).toMatchObject({ sinceMin: 59, lastMin: 540, usualMin: null });
    // After the last published departure there is nothing the rider is waiting for.
    expect(directionService(pub, [], [{ plate: "A", dir: "fwd", departMin: 660 }], 700).gapNow).toBeNull();
    // Before the first departure there is no gap to measure.
    expect(directionService(pub, [], [], 400).gapNow).toBeNull();
  });

  it("calls a gap long against the usual gap for that hour, never under an hour", () => {
    const pub = published([480, 600, 720]);
    const dep = [{ plate: "A", dir: "fwd" as const, departMin: 480 }];
    const baseline = { days: 6, runMin: null, hours: hours([[8, 2, 30]]) };
    // usual 30 → threshold max(60, 45) = 60: 70 minutes is long, 50 is not.
    expect(directionService(pub, [], dep, 480 + 70, { baseline }).gapNow).toMatchObject({ usualMin: 30, long: true });
    expect(directionService(pub, [], dep, 480 + 50, { baseline }).gapNow).toMatchObject({ usualMin: 30, long: false });
  });

  it("compares today with the usual day only over finished hours with three days behind them", () => {
    const pub = published([480, 540, 600, 660]);
    const dep = [480, 540, 600].map((m) => ({ plate: "A", dir: "fwd" as const, departMin: m }));
    const baseline = { days: 6, runMin: null, hours: hours([[8, 1, 60], [9, 1, 60], [10, 1, 60], [11, 1, 60]]) };
    expect(directionService(pub, [], dep, 11 * 60 + 5, { baseline }).vsUsual).toEqual({ recorded: 3, usual: 3, days: 6, uptoHour: 11 });
    const thin = { days: 2, runMin: null, hours: hours([[8, null, null], [9, null, null]]) };
    expect(directionService(pub, [], dep, 11 * 60 + 5, { baseline: thin }).vsUsual).toBeNull();
    expect(directionService(pub, [], dep, 11 * 60 + 5).vsUsual).toBeNull();
  });

  it("reads the v4 fields, and an older body without them is simply without them", () => {
    const body = (extra: object) => ({ ok: true, date: "2026-10-28", finished: false, computedAt: "", fixes: 1, unassigned: 0,
      lines: [{ routeId: "rawai-airport", name: "A", from: "", to: "", loop: false, lengthM: 1, buses: 1, trips: [], departures: [], ...extra }] });
    const v4 = parseServiceDay(body({ shortRuns: [{ plate: "A", departMin: 600, maxKm: 45 }], unrecorded: { fwd: [540], rev: [], windowMin: 15 } }))!;
    expect(v4.lines[0]!.shortRuns).toEqual([{ plate: "A", departMin: 600, maxKm: 45 }]);
    expect(airportService(v4, 700).southbound.unrecordedMin).toEqual([540]);
    const old = parseServiceDay(body({}))!;
    expect(airportService(old, 700).southbound.unrecordedMin).toBeNull();
    expect(airportService(old, 700).shortRuns).toEqual([]);
    // A line that reported nothing is null: not "every slot missing".
    expect(airportService(parseServiceDay(body({ unrecorded: null }))!, 700).southbound.unrecordedMin).toBeNull();
  });

  it("takes the counter state from the day's ledger, null when there is no ledger", () => {
    const d = parseServiceDay({ ok: true, date: "2026-10-28", lines: [], fleet: { date: "2026-10-28", countersReporting: 0, vehicles: 24 } })!;
    expect(airportService(d, 700).counters).toEqual({ reporting: 0, tracked: 24 });
    expect(airportService(parseServiceDay({ ok: true, date: "2026-10-28", lines: [] })!, 700).counters).toBeNull();
  });
});
