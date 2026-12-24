import { useEffect, useState } from "react";
import {
  getSimulatedMinutes,
  setSimulatedMinutes,
  pause,
  togglePlayPause,
  setSpeed,
  getClockState,
  SERVICE_START,
  SERVICE_END,
} from "../../engine/fleetSimulator";

function formatSimTime(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const SPEED_OPTIONS = [1, 5, 15, 30];
// Display order MON..SUN; values are JS getDay() codes.
const DAY_OPTIONS = [
  { dow: 1, label: "Mon" },
  { dow: 2, label: "Tue" },
  { dow: 3, label: "Wed" },
  { dow: 4, label: "Thu" },
  { dow: 5, label: "Fri" },
  { dow: 6, label: "Sat" },
  { dow: 0, label: "Sun" },
];

interface SimulationControlsProps {
  /** bar = every control in one strip; tile = days on their own line, the rest
   *  under Replay tools; compact = days under Replay tools too. */
  layout?: "bar" | "tile" | "compact";
  clockState: { mode: "playing" | "paused"; speed: number };
  onClockStateChange: (state: { mode: "playing" | "paused"; speed: number }) => void;
  simDay: number;
  onDayChange: (dow: number) => void;
  onStartDaySweep: () => void;
  onOpenDayReport?: () => void;
  /** Which departures the replay runs; null while the record loads, or on a day it does not hold. */
  supply?: { recorded: boolean; recordedLabel: string; onChange: (recorded: boolean) => void } | null;
}

export function SimulationControls({ layout = "bar", clockState, onClockStateChange, simDay, onDayChange, onStartDaySweep, onOpenDayReport, supply: choice }: SimulationControlsProps) {
  const [sliderValue, setSliderValue] = useState(getSimulatedMinutes());

  // Animate slider thumb while playing (polled locally at 100ms)
  useEffect(() => {
    const id = setInterval(() => {
      setSliderValue(getSimulatedMinutes());
    }, 100);
    return () => clearInterval(id);
  }, []);

  const days = (
    <div className="v2-timebar__days">
      {DAY_OPTIONS.map((d) => (
        <button
          key={d.dow}
          type="button"
          className={`v2-timebar__speed ${simDay === d.dow ? "is-active" : ""}`}
          onClick={() => onDayChange(d.dow)}
          title={`Replay a typical ${d.label}`}
          aria-pressed={simDay === d.dow}
        >
          {d.label}
        </button>
      ))}
    </div>
  );
  const supply = choice && (
    <div className="v2-timebar__supply" role="group" aria-label="Departures replayed">
      <button type="button" className={`v2-timebar__speed ${choice.recorded ? "is-active" : ""}`} aria-pressed={choice.recorded} onClick={() => choice.onChange(true)} title="The departures the bus trackers recorded that day. Complete trips only.">
        {choice.recordedLabel}
      </button>
      <button type="button" className={`v2-timebar__speed ${choice.recorded ? "" : "is-active"}`} aria-pressed={!choice.recorded} onClick={() => choice.onChange(false)} title="The published PKSB timetable, 30 departures from the airport, 28 to it.">
        Timetable
      </button>
    </div>
  );
  const tools = (
    <div className="v2-timebar__speeds">
      <button
        type="button"
        className="v2-timebar__day-sweep"
        onClick={onStartDaySweep}
        title="Replay the whole day (05:30 → 24:00) in ~60 seconds"
      >
        Play the day in 60 s
      </button>
      {onOpenDayReport && (
        <button
          type="button"
          className="v2-timebar__report"
          onClick={onOpenDayReport}
          title="End-of-day debrief: where seats were short, where trips ran empty, what ±N buses would have earned"
        >
          Day report
        </button>
      )}
      {SPEED_OPTIONS.map((s) => (
        <button
          key={s}
          type="button"
          className={`v2-timebar__speed ${clockState.speed === s ? 'is-active' : ''}`}
          onClick={() => {
            setSpeed(s);
            onClockStateChange(getClockState());
          }}
          aria-pressed={clockState.speed === s}
        >
          {s}×
        </button>
      ))}
    </div>
  );

  return (
    <div className="v2-timebar">
      {layout === "bar" && <>{days}{supply}</>}
      <button
        type="button"
        className="v2-timebar__play"
        onClick={() => {
          togglePlayPause();
          onClockStateChange(getClockState());
        }}
        title={clockState.mode === 'playing' ? 'Pause' : 'Play'}
        aria-label={clockState.mode === 'playing' ? 'Pause simulation' : 'Play simulation'}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
          {clockState.mode === "playing" ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M3 1.5 14 8 3 14.5z" />}
        </svg>
      </button>
      <input
        type="range"
        className="v2-timebar__slider"
        min={SERVICE_START}
        max={SERVICE_END}
        step={1}
        value={sliderValue}
        aria-label="Simulation time"
        onChange={(e) => {
          const val = Number(e.target.value);
          setSliderValue(val);
          setSimulatedMinutes(val);
          pause();
          onClockStateChange(getClockState());
        }}
      />
      <span className="v2-timebar__label">{formatSimTime(sliderValue)}</span>
      {layout !== "bar" ? (
        <details
          className="v2-timebar__more"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}
        >
          <summary>Replay tools</summary>
          <div className="v2-timebar__more-panel">
            {layout === "compact" && days}
            {supply}
            {tools}
          </div>
        </details>
      ) : tools}
      {layout === "tile" && days}
    </div>
  );
}
