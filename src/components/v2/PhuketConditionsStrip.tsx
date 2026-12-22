import { useMemo } from "react";
import { getEnvironmentSnapshot, getWeatherIntelligence } from "../../engine/environmentSimulator";
import { usePhuketWeather } from "../../engine/weatherFeed";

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
  const gauges = (live?.gauges ?? []).filter((g) => !g.stale && g.rain24hMm !== null);
  const wettest = gauges.reduce<(typeof gauges)[number] | null>(
    (best, g) => (best === null || (g.rain24hMm ?? 0) > (best.rain24hMm ?? 0) ? g : best),
    null,
  );
  const asOfTime = flood?.asOf
    ? new Date(flood.asOf).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" })
    : null;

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
        <span className="v2-conditions__label">Weather &amp; Roads · model</span>
        <strong className="v2-conditions__value">
          {env.tempC.toFixed(0)}°C · {env.conditionLabel}
        </strong>
        <span className="v2-conditions__detail">
          Rain {env.rainProb}% · {env.precipMm} mm · {env.roadConditionLabel ?? "Normal flow"}
        </span>
      </div>

      {/* 2. Sea State & Pier Departure Feasibility */}
      <div className={`v2-conditions__item v2-conditions__item--marine-${maritimeTone}`}>
        <span className="v2-conditions__label">Sea State · model</span>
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
        <span className="v2-conditions__label">Air · AirDash</span>
        <strong className="v2-conditions__value">AQI {env.aqi}</strong>
        <span className="v2-conditions__detail">PM2.5 {env.pm25} µg/m³ · seasonal model</span>
      </div>

      {/* 4. Flood — real FloodDash reading. Never the rain model: unavailable says so. */}
      <div className={`v2-conditions__item v2-conditions__item--flood-wide v2-conditions__item--flood-${flood?.band ?? "unknown"}`}>
        <span className="v2-conditions__label">Flood · FloodDash · measured</span>
        <strong className="v2-conditions__value">
          {flood ? `${flood.headEn || flood.band}${flood.score !== null ? ` · score ${flood.score}` : ""}` : "Flood reading unavailable"}
        </strong>
        <span className="v2-conditions__detail">
          {flood ? (
            <>
              {flood.reasonEn}
              {wettest ? ` · gauges ${gauges.length}, wettest ${wettest.rain24hMm} mm/24 h` : ""}
              {asOfTime ? ` · as of ${asOfTime}` : ""}
              {" · "}
            </>
          ) : (
            "No answer from FloodDash. "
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
        <div><span className="v2-conditions__alert-tag">Modelled sea and weather:</span> Confirm sea conditions and departure restrictions with the operator.</div>
        {wx.driverAlerts.map((alert) => <div key={alert}>{alert}</div>)}
      </div>
    </div>
  );
}
