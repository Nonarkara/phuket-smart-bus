/**
 * The words on the Now screen.
 *
 * One headline for the airport line, taken from the tracker record only. The
 * rules are serviceReadout's: an absence is "a departure we did not see",
 * never "a bus that did not run", and with no usual gap to compare against
 * the headline says how many buses left instead of judging the pace.
 */
import type { AirportService, DirectionService } from "./liveService";
import { hhmm } from "./serviceReadout";
import { bangkokServiceDate } from "./time";
import { flightDataGapHours } from "./opsFlightSchedule";

export type RecordStatus = "idle" | "live" | "offline";

export type Rhythm = {
  key: "southbound" | "northbound";
  label: string;
  /** Minutes since the last departure, or the next timetable time, or "Done". */
  figure: string;
  detail: string;
  /** The usual gap in this hour, in words; null when the record cannot say. */
  usual: string | null;
  /** 0–100 of the usual gap; null when there is no usual gap to draw. */
  share: number | null;
  long: boolean;
};

export type Verdict = { headline: string; note: string | null; rhythms: Rhythm[] };

const LABEL = { southbound: "Airport to Rawai", northbound: "Rawai to Airport" } as const;

function rhythm(key: Rhythm["key"], dir: DirectionService): Rhythm {
  const base = { key, label: LABEL[key], usual: null, share: null, long: false };
  if (dir.gapNow) {
    const { sinceMin, usualMin, long } = dir.gapNow;
    const since = Math.round(sinceMin);
    const usual = usualMin === null ? null : Math.round(usualMin);
    return {
      ...base,
      figure: String(since),
      detail: "min since a bus left",
      usual: usual === null ? (long ? "a long wait" : null) : long ? `a long wait, usually ${usual}` : `usually every ${usual}`,
      share: usual ? Math.min(100, Math.round((since / usual) * 100)) : null,
      long,
    };
  }
  if (dir.nextPublishedMin !== null) {
    return { ...base, figure: hhmm(dir.nextPublishedMin), detail: "next bus by the timetable" };
  }
  return { ...base, figure: "Done", detail: "no more buses due today" };
}

export function airportVerdict(service: AirportService | null, status: RecordStatus): Verdict {
  if (status === "idle" && !service) return { headline: "Reading today’s bus record", note: null, rhythms: [] };
  if (!service) {
    return {
      headline: "Today’s bus record is not answering",
      note: "Departure times come back as soon as it does.",
      rhythms: [],
    };
  }
  if (status !== "live") {
    return {
      headline: "Today’s bus record is not answering",
      note: service.date === bangkokServiceDate(Date.now()) ? "It last answered earlier today." : `The last record we hold is from ${service.date}.`,
      rhythms: [],
    };
  }

  const rhythms = [rhythm("southbound", service.southbound), rhythm("northbound", service.northbound)];
  const departed = service.southbound.departed.length + service.northbound.departed.length;
  const due = service.southbound.stillDue + service.northbound.stillDue;
  const long = rhythms.filter((r) => r.long);
  const headline =
    long.length === 2 ? "Airport buses are far apart in both directions"
      : long.length === 1 ? `Long wait: ${long[0]!.label}`
        : departed === 0 && due > 0 ? "No airport bus has left yet today"
          : due === 0 ? "The airport line has finished for today"
            : rhythms.some((r) => r.share !== null) ? "Airport buses are leaving at their usual pace"
              : `${departed} airport ${departed === 1 ? "bus has" : "buses have"} left today`;
  return { headline, note: null, rhythms };
}

export type Wait = { fromMin: number; toMin: number; min: number };

/** The longest gap between two buses that left one end, among the departures the record holds. Null until two have left. */
export function longestWait(departed: readonly number[]): Wait | null {
  let best: Wait | null = null;
  for (let i = 1; i < departed.length; i++) {
    const min = Math.round(departed[i]! - departed[i - 1]!);
    if (!best || min > best.min) best = { fromMin: departed[i - 1]!, toMin: departed[i]!, min };
  }
  return best;
}

/** The day's longest wait at one end, counting the one still running: no finished gap is the longest while riders stand in a longer one. */
export function dayWait(dir: Pick<DirectionService, "departed" | "gapNow">): (Wait & { running: boolean }) | null {
  const done = longestWait(dir.departed);
  const last = dir.departed.at(-1);
  if (dir.gapNow && last !== undefined) {
    const min = Math.round(dir.gapNow.sinceMin);
    if (done ? min > done.min : dir.gapNow.long) return { fromMin: last, toMin: last + dir.gapNow.sinceMin, min, running: true };
  }
  return done && { ...done, running: false };
}

export type UnseenDepartures = {
  /** Null = the record cannot say. */
  total: number | null;
  rows: { side: Rhythm["key"]; label: string; times: string[]; more: number }[];
  shortRuns: number;
};

/** Published departures the record holds no departure for, up to four times a direction. */
export function unseenDepartures(service: AirportService | null, status: RecordStatus): UnseenDepartures {
  const none = { total: null, rows: [], shortRuns: 0 };
  if (!service || status !== "live") return none;
  const sides = [
    { side: "southbound" as const, label: "From the airport", min: service.southbound.unrecordedMin },
    { side: "northbound" as const, label: "From Rawai", min: service.northbound.unrecordedMin },
  ];
  if (sides.every((s) => s.min === null)) return { ...none, shortRuns: service.shortRuns.length };
  return {
    total: sides.reduce((sum, s) => sum + (s.min?.length ?? 0), 0),
    rows: sides
      .filter((s) => s.min && s.min.length > 0)
      .map((s) => ({ side: s.side, label: s.label, times: s.min!.slice(0, 4).map(hhmm), more: Math.max(0, s.min!.length - 4) })),
    shortRuns: service.shortRuns.length,
  };
}

/** Which direction the flight list has no flights in for this clock hour, if either. */
export function flightGapIn(hour: number): "arrivals" | "departures" | null {
  const gaps = flightDataGapHours();
  if (gaps.arr.includes(hour)) return "arrivals";
  if (gaps.dep.includes(hour)) return "departures";
  return null;
}

function spans(hours: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < hours.length; ) {
    let j = i;
    while (j + 1 < hours.length && hours[j + 1] === hours[j] + 1) j++;
    const a = String(hours[i]).padStart(2, "0");
    const b = String(hours[j] + 1).padStart(2, "0");
    out.push(`${a}:00 to ${b}:00`);
    i = j + 1;
  }
  return out.join(" and ");
}

/** The first-screen version of the basis: one short line, the whole note sits under the hour table. */
export function flightGapShort(): string {
  return flightDataGapHours().arr.length + flightDataGapHours().dep.length > 0
    ? "Typical day, scaled to AOT's 2025 average. Some hours have no flight data."
    : "Typical day, scaled to AOT's 2025 average.";
}

/** The basis every rider figure on /ops and /opsim shares, in one place. Null only when nothing needs saying. */
export function flightGapNote(): string | null {
  const g = flightDataGapHours();
  const holes = [
    g.arr.length ? `no arrivals ${spans(g.arr)}` : "",
    g.dep.length ? `no departures ${spans(g.dep)}` : "",
  ].filter(Boolean);
  const gaps = holes.length
    ? ` No flight data: ${holes.join(" and ")}. The hour figures beside those blank hours are probably too high.`
    : "";
  return `Typical day: one captured flight list, scaled to AOT's 2025 average of 47,874 passengers a day.${gaps} A late-December day is probably busier.`;
}

/**
 * The modelled hour in one line. An hour is counted in trips of 25 seats. Only
 * /opsim counts buses to add, because one bus makes several trips a day.
 */
export function hourAdvice(tripsShort: number, hour?: number): string {
  const gap = hour === undefined ? null : flightGapIn(hour);
  if (gap && tripsShort === 0) return `No flight data for ${gap} this hour, so no estimate`;
  return tripsShort > 0
    ? `This hour is ${tripsShort} ${tripsShort === 1 ? "trip" : "trips"} short, by estimate`
    : "Enough seats this hour, by estimate";
}
