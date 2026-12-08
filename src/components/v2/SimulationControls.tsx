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
  { dow: 1, label: "MON" },
  { dow: 2, label: "TUE" },
  { dow: 3, label: "WED" },
  { dow: 4, label: "THU" },
  { dow: 5, label: "FRI" },
  { dow: 6, label: "SAT" },
  { dow: 0, label: "SUN" },
];

interface SimulationControlsProps {
  compact?: boolean;
  clockState: { mode: "playing" | "paused"; speed: number };
  onClockStateChange: (state: { mode: "playing" | "paused"; speed: number }) => void;
  simDay: number;
  onDayChange: (dow: number) => void;
  onStartDaySweep: () => void;
  onOpenDayReport?: () => void;
  /** Which bus supply the simulation runs; null while the record loads. */
  supplyLabel?: string | null;
  supplyTitle?: string;
  onToggleSupply?: () => void;
}

export function SimulationControls({ compact = false, clockState, onClockStateChange, simDay, onDayChange, onStartDaySweep, onOpenDayReport, supplyLabel, supplyTitle, onToggleSupply }: SimulationControlsProps) {
  const [sliderValue, setSliderValue] = useState(getSimulatedMinutes());

  // Animate slider thumb while playing (polled locally at 100ms)
  useEffect(() => {
    const id = setInterval(() => {
      setSliderValue(getSimulatedMinutes());
    }, 100);
    return () => clearInterval(id);
  }, []);

  const calendar = (
    <>
      <div className="v2-timebar__days">
        {DAY_OPTIONS.map((d) => (
          <button
            key={d.dow}
            type="button"
            className={`v2-timebar__speed ${simDay === d.dow ? "is-active" : ""}`}
            onClick={() => onDayChange(d.dow)}
            title={`Replay ${d.label} — deterministic day-of-week schedule`}
            aria-pressed={simDay === d.dow}
          >
            {d.label}
          </button>
        ))}
      </div>
      {supplyLabel && onToggleSupply && (
        <button type="button" className="v2-timebar__report" onClick={onToggleSupply} title={supplyTitle}>
          {supplyLabel}
        </button>
      )}
    </>
  );
  const tools = (
    <div className="v2-timebar__speeds">
      <button
        type="button"
        className="v2-timebar__day-sweep"
        onClick={onStartDaySweep}
        title="Replay the whole day (05:30 → 24:00) in ~60 seconds"
      >
        ▶ DAY · 60s
      </button>
      {onOpenDayReport && (
        <button
          type="button"
          className="v2-timebar__report"
          onClick={onOpenDayReport}
          title="End-of-day debrief: where to add buses, where to run lighter, what ±N buses would have earned"
        >
          DAY REPORT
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
      {!compact && calendar}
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
        {clockState.mode === 'playing' ? '⏸' : '▶'}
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
      {compact ? (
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
            {calendar}
            {tools}
          </div>
        </details>
      ) : tools}
    </div>
  );
}
