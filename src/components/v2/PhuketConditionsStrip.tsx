import { useMemo } from "react";
import { getEnvironmentSnapshot, getWeatherIntelligence } from "../../engine/environmentSimulator";
import { usePhuketWeather } from "../../engine/weatherFeed";
import { floodReading } from "../../../shared/weather";

/**
 * Compact Phuket living & operational conditions:
 * - Weather & Rain intensity
 * - Air quality (AirDash)
 * - Flood risk (FloodDash)
 * - Modelled waves and wind
 * - Road friction & Bus traffic slowdown
 */
export function PhuketConditionsStrip() {
  const env = useMemo(() => getEnvironmentSnapshot(), []);
  const wx = useMemo(() => getWeatherIntelligence(), []);

  const live = usePhuketWeather();
  const flood = live?.flood ?? null;
  // Judged against the clock now, never the snapshot's own time.
  const reading = floodReading(live, Date.now());
  const wettest = reading.fresh.reduce<number | null>(
    (most, g) => (g.rain24hMm === null ? most : Math.max(most ?? 0, g.rain24hMm)),
    null,
  );

  const aqiTone = env.aqi <= 50 ? "good" : env.aqi <= 100 ? "moderate" : "poor";
  const maritimeTone = env.maritimeFlag ?? "unknown";
  const seaLabel =
    maritimeTone === "red"
      ? "High sea risk"
      : maritimeTone === "yellow"
        ? "Elevated sea risk"
        : maritimeTone === "green" ? "Low sea risk" : "Sea risk unavailable";

  return (
    <div className="v2-conditions" role="region" aria-label="Phuket conditions">
      {/* 1. Weather & Road Friction */}
      <div className="v2-conditions__item">
        <span className="v2-conditions__label">Weather, by estimate</span>
        <strong className="v2-conditions__value">
          {env.tempC.toFixed(0)}°C · {env.conditionLabel}
        </strong>
        <span className="v2-conditions__detail">
          Rain {env.rainProb}% · {env.precipMm} mm · {env.roadConditionLabel ?? "Normal flow"}
        </span>
      </div>

      {/* 2. Sea State & Pier Departure Feasibility */}
      <div className={`v2-conditions__item v2-conditions__item--marine-${maritimeTone}`}>
        <span className="v2-conditions__label">Sea, by estimate</span>
        <strong className="v2-conditions__value">
          <span className={`v2-marine-flag-dot is-${maritimeTone}`} />
          {seaLabel}
        </strong>
        <span className="v2-conditions__detail">
          Waves {env.waveHeightM ?? "—"} m · Wind {env.windKph} km/h
        </span>
      </div>

      {/* 3. Air Quality */}
      <div className={`v2-conditions__item v2-conditions__item--aqi-${aqiTone}`}>
        <span className="v2-conditions__label">Air, by estimate</span>
        <strong className="v2-conditions__value">AQI {env.aqi}</strong>
        <span className="v2-conditions__detail">PM2.5 {env.pm25} µg/m³, usual for the season</span>
      </div>

      {/* 4. Flood — real FloodDash reading. Never the rain model: unavailable says so. */}
      <div className={`v2-conditions__item v2-conditions__item--flood-wide v2-conditions__item--flood-${reading.state === "current" ? flood!.band : "unknown"}`}>
        <span className="v2-conditions__label">Flood, measured</span>
        <strong className="v2-conditions__value">
          {reading.state === "current"
            ? `${reading.headline}${flood!.score !== null ? ` · score ${flood!.score}` : ""}`
            : reading.state === "old" ? "Not known now: the rain gauges are late" : "Flood reading unavailable"}
        </strong>
        <span className="v2-conditions__detail">
          {reading.state === "none" ? "No answer from FloodDash. " : (
            <>
              {reading.state === "old" ? `FloodDash last said “${flood!.headEn || flood!.band}”. ` : `${flood!.reasonEn}. `}
              {reading.total > 0 && `${reading.fresh.length} of ${reading.total} Phuket gauges reported in the last 90 minutes. `}
              {wettest !== null && `Wettest: ${wettest} mm in 24 hours. `}
              {reading.readAt ? `Newest gauge reading: ${reading.readAt}. ` : "The gauge times did not arrive. "}
            </>
          )}
          <a
            href="https://flood.nonarkara.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="v2-conditions__link"
          >
            FloodDash ↗
          </a>
          {flood ? " · CC BY 4.0 · not an official warning" : null}
        </span>
      </div>

      <div className={`v2-conditions__alerts ${maritimeTone === "red" ? "is-red-alert" : ""}`}>
        <div><span className="v2-conditions__alert-tag">The sea and weather here are estimates.</span> Confirm sea conditions and departure restrictions with the operator.</div>
        {wx.driverAlerts.map((alert) => <div key={alert}>{alert}</div>)}
      </div>
    </div>
  );
}
