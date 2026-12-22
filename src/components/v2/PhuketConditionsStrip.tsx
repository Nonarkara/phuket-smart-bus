import { useMemo } from "react";
import { getEnvironmentSnapshot, getWeatherIntelligence } from "../../engine/environmentSimulator";
import { usePhuketWeather } from "../../engine/weatherFeed";
import { gaugeAgeMin, isGaugeFresh } from "../../../shared/weather";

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
  const nowMs = Date.now();
  const allGauges = live?.gauges ?? [];
  // Freshness is judged against the clock now, never the snapshot's own time.
  const gauges = allGauges.filter((g) => isGaugeFresh(g, nowMs) && g.rain24hMm !== null);
  const wettest = gauges.reduce<(typeof gauges)[number] | null>(
    (best, g) => (best === null || (g.rain24hMm ?? 0) > (best.rain24hMm ?? 0) ? g : best),
    null,
  );
  const newestAge = allGauges.reduce<number | null>((m, g) => {
    const a = gaugeAgeMin(g, nowMs);
    return a === null ? m : m === null ? a : Math.min(m, a);
  }, null);
  // Every gauge old (or none reporting): FloodDash's verdict rests on stale readings.
  const gaugesStale = !!flood && gauges.length === 0;
  // "As of" is the newest GAUGE reading, not FloodDash's own snapshot clock (which is always "now").
  const newestObs = allGauges.reduce<string | null>(
    (m, g) => (g.obsTime && (m === null || g.obsTime > m) ? g.obsTime : m),
    null,
  );
  const asOfTime = newestObs ? newestObs.slice(11, 16) : null;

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
      <div className={`v2-conditions__item v2-conditions__item--flood-wide v2-conditions__item--flood-${gaugesStale ? "unknown" : (flood?.band ?? "unknown")}`}>
        <span className="v2-conditions__label">Flood · FloodDash · measured</span>
        <strong className="v2-conditions__value">
          {!flood
            ? "Flood reading unavailable"
            : gaugesStale
              ? "Gauge readings are stale"
              : `${flood.headEn || flood.band}${flood.score !== null ? ` · score ${flood.score}` : ""}`}
        </strong>
        <span className="v2-conditions__detail">
          {flood ? (
            <>
              {gaugesStale
                ? `Newest Phuket gauge read ${newestAge === null ? "at an unknown time" : `${newestAge} min ago`}; FloodDash's last verdict "${flood.headEn || flood.band}" is not current`
                : flood.reasonEn}
              {wettest ? ` · ${gauges.length} of ${allGauges.length} gauges fresh, wettest ${wettest.rain24hMm} mm/24 h` : ""}
              {asOfTime ? ` · newest gauge ${asOfTime}` : ""}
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
