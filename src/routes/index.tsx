import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  Wind,
  Droplets,
  Gauge,
  Compass,
  Thermometer,
  Sun,
  ChevronDown,
  AlertCircle,
  Sparkles,
  Radar,
  CloudRain,
  Snowflake,
  Globe2,
  MapPin,
  Crown,
} from "lucide-react";
import PageShell from "@/components/PageShell";
import WeatherCameras from "@/components/WeatherCameras";
import DailyRecommendations from "@/components/DailyRecommendations";
import WeatherIcon from "@/components/WeatherIcon";
import { useCity } from "@/lib/city-store";
import { parseCalendarDate, localDateKey, parseLocalDateTime, cityNow } from "@/lib/date";
import {
  fetchWeather,
  fetchEarthquakes,
  weatherLabel,
  forecastNarrative,
  isRainWeatherCode,
  dryWeatherCodeFromCloud,
  syncCurrentWeather,
  applyStationObservation,
  biasCorrectHourly,
  type CurrentWeather,
  type DailyForecast,
  type HourlyPoint,
  type MinutelyPoint,
  type Earthquake,
} from "@/lib/weather";
import { fetchStationObservation, type StationObservation } from "@/lib/noaa-station";
import RadarMap from "@/components/RadarMap";
import EarthquakeMap from "@/components/EarthquakeMap";
import HourlyForecast from "@/components/HourlyForecast";
import HourlyGraph from "@/components/HourlyGraph";
import HurricaneTracker from "@/components/HurricaneTracker";
import WeatherNews from "@/components/WeatherNews";
import AirQualityPanel from "@/components/AirQualityPanel";
import SunMoonPanel from "@/components/SunMoonPanel";
import DonationForm from "@/components/DonationForm";
import TideForecast from "@/components/TideForecast";
import DailyForecastStrip from "@/components/DailyForecastStrip";
import WeatherDetailsGrid from "@/components/WeatherDetailsGrid";
import { formatDistance, formatPrecipitation, formatPressure, formatTemperature, formatWind, toDisplayTemperature, usePreferences } from "@/lib/preferences";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Lucast Weather — AI Hyperlocal Forecasts, Radar & Alerts" },
      {
        name: "description",
        content:
          "AI-powered hyper-accurate weather, free hourly forecast, MinuteCast, live radar with 60-minute radar extrapolation, nearby weather cameras, and earthquake tracker.",
      },
    ],
    links: [{ rel: "canonical", href: "https://lucastweather.vercel.app/" }],
  }),
  component: WeatherPage,
});

function WeatherPage() {
  const [city] = useCity();
  const { units } = usePreferences();
  const [data, setData] = useState<{
    current: CurrentWeather;
    daily: DailyForecast[];
    hourly: HourlyPoint[];
    minutely: MinutelyPoint[];
    utcOffsetSeconds: number;
    isPremium: boolean;
  } | null>(null);
  const [quakes, setQuakes] = useState<Earthquake[]>([]);
  const [magFilter, setMagFilter] = useState<number>(3);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  // Radar-driven nowcast intensity (0..1) — used to sync MinuteCast so it
  // never claims "no rain" when the radar is showing precipitation overhead.
  const [radarRain, setRadarRain] = useState<{
    intensity: number;
    hasRain: boolean;
    checked?: boolean;
  }>({
    intensity: 0,
    hasRain: false,
  });
  const [radarProjection, setRadarProjection] = useState<number[]>([]);
  // Satellite-derived cloud cover (0-100). When available, overrides the
  // model cloudCover for current-conditions iconography so the icon matches
  // what's actually overhead right now.
  const [satClouds, setSatClouds] = useState<number | null>(null);
  const handleNowcast = useCallback((intensity: number, hasRain: boolean) => {
    setRadarRain({ intensity, hasRain, checked: true });
  }, []);
  const handleRadarProjection = useCallback((precipitation: number[]) => {
    setRadarProjection(precipitation);
  }, []);
  const handleSatelliteClouds = useCallback((pct: number) => {
    setSatClouds(pct);
  }, []);
  // How wide of a window around "now" the radar observation should override
  // the model hourly forecast. Tunable so users can tighten/loosen the sync to
  // match what they see on the radar map.
  const [syncWindowMin, setSyncWindowMin] = useState<number>(60);
  // Live NOAA surface-station observation (ground truth for current conditions).
  const [station, setStation] = useState<StationObservation | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    // Reset radar/satellite-derived overrides so we don't apply stale
    // observations from the previously-selected city to the new city's data.
    setRadarRain({ intensity: 0, hasRain: false, checked: false });
    setRadarProjection([]);
    setSatClouds(null);
    setStation(null);
    setData(null);
    fetchWeather(city.latitude, city.longitude, 16, city.timezone)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => !cancelled && setErr(e.message))
      .finally(() => !cancelled && setLoading(false));
    fetchStationObservation(city.latitude, city.longitude).then((obs) => {
      if (!cancelled) setStation(obs);
    });
    return () => {
      cancelled = true;
    };
  }, [city.id, city.latitude, city.longitude]);

  useEffect(() => {
    fetchEarthquakes().then(setQuakes);
  }, []);

  const filteredQuakes = quakes.filter((q) => q.mag >= magFilter).slice(0, 10);
  // NOAA station observation first, then radar/satellite sync on top.
  const observedCurrent = data ? applyStationObservation(data.current, station) : null;
  const currentWeather = observedCurrent
    ? syncCurrentWeather(observedCurrent, radarRain, satClouds)
    : null;
  const correctedHourly =
    data && observedCurrent
      ? biasCorrectHourly(data.hourly, observedCurrent, data.current, data.utcOffsetSeconds)
      : (data?.hourly ?? []);
  const syncedHourly = data
    ? syncHourlyToRadar(
        correctedHourly,
        radarRain,
        data.utcOffsetSeconds,
        currentWeather ?? undefined,
        syncWindowMin,
      )
    : [];

  return (
    <PageShell>
      {err && (
        <div className="panel p-4 flex items-center gap-3 text-danger">
          <AlertCircle className="size-5" />
          {err}
        </div>
      )}

      {/* Current conditions */}
      <section className="panel panel-hero p-6 lg:p-9 relative overflow-hidden">
        {/* decorative glow */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -right-24 size-[420px] rounded-full opacity-40 blur-3xl"
          style={{ background: "radial-gradient(closest-side, var(--primary), transparent 70%)" }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-20 size-[360px] rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(closest-side, oklch(0.7 0.18 295), transparent 70%)" }}
        />

        <div className="relative font-mono text-[11px] text-muted-foreground tracking-[0.18em] uppercase flex items-center gap-2 flex-wrap">
          <span className="flex items-center gap-1.5">
            <MapPin className="size-3.5 text-primary" />
            {city.name}
            {city.admin1 ? `, ${city.admin1}` : ""} · {city.country}
          </span>
          <span className="chip px-2 py-0.5 text-[10px] text-primary border-primary/40 flex items-center gap-1 normal-case tracking-normal">
            <Sparkles className="size-3" /> AI Ensemble
          </span>
          {data?.models?.filter((model) => model.includes("ENS") || model.includes("GEFS")).length ? (
            <span className="chip px-2 py-0.5 text-[10px] text-muted-foreground normal-case tracking-normal">
              {data.models.filter((model) => model.includes("ENS") || model.includes("GEFS")).join(" · ")}
            </span>
          ) : null}
        </div>

        <div className="relative mt-5 flex items-center gap-7 flex-wrap">
          <div className="leading-none relative">
            <div
              className="absolute inset-0 -m-3 rounded-full blur-2xl opacity-50"
              style={{ background: "radial-gradient(closest-side, var(--primary), transparent 70%)" }}
              aria-hidden
            />
            {data ? (
              <WeatherIcon
                code={currentWeather!.weatherCode}
                isDay={currentWeather!.isDay}
                cloudCover={currentWeather!.cloudCover}
                className="size-24 relative drop-shadow-[0_8px_24px_rgba(56,189,248,0.35)]"
              />
            ) : (
              <WeatherIcon code={2} className="size-24 relative" />
            )}
          </div>
          <div>
            <div className="text-7xl font-semibold tracking-tighter text-gradient leading-none">
              {currentWeather ? Math.round(toDisplayTemperature(currentWeather.temperature, units)) : "—"}°
              <span className="text-3xl font-light text-muted-foreground align-top ml-1">{units === "metric" ? "C" : "F"}</span>
            </div>
            <div className="text-sm text-muted-foreground mt-2 flex items-center gap-2 flex-wrap">
              {data ? (
                <>
                  <span>Feels like {formatTemperature(currentWeather!.apparent, units)}</span>
                  <span className="text-muted-foreground/40">·</span>
                  <span className="text-foreground/80 font-medium">
                    {weatherLabel(
                      currentWeather!.weatherCode,
                      currentWeather!.cloudCover,
                      currentWeather!.isDay,
                    )}
                  </span>
                  {station && (
                    <span
                      className="chip px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-success border-success/40"
                      title={`${station.stationName} (${station.stationId})${
                        station.distanceMi !== null
                          ? ` · ${formatDistance(station.distanceMi, units, 1)} away`
                          : ""
                      }`}
                    >
                      NOAA {station.stationId}
                    </span>
                  )}
                  {radarRain.hasRain ? (
                    <span className="chip px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-warning border-warning/40 flex items-center gap-1">
                      <Radar className="size-2.5" /> Radar-synced
                    </span>
                  ) : satClouds !== null ? (
                    <span className="chip px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-info border-info/40">
                      Sat-synced
                    </span>
                  ) : null}
                </>
              ) : loading ? (
                "Loading…"
              ) : (
                ""
              )}
            </div>
          </div>
        </div>

        <div className="relative mt-7 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
          <Metric
            icon={<Wind className="size-4" />}
            label="Wind"
            value={currentWeather ? formatWind(currentWeather.windSpeed, units) : "—"}
          />
          <Metric
            icon={<Wind className="size-4" />}
            label="Gusts"
            value={currentWeather ? formatWind(currentWeather.windGust, units) : "—"}
          />
          <Metric
            icon={<Droplets className="size-4" />}
            label="Humidity"
            value={currentWeather ? `${Math.round(currentWeather.humidity)}%` : "—"}
          />
          <Metric
            icon={<Gauge className="size-4" />}
            label="Pressure"
            value={currentWeather ? formatPressure(currentWeather.pressure, units) : "—"}
          />
          <Metric
            icon={<Compass className="size-4" />}
            label="Wind Dir"
            value={currentWeather ? `${Math.round(currentWeather.windDirection)}°` : "—"}
          />
          <Metric
            icon={<Thermometer className="size-4" />}
            label="Dew Point"
            value={currentWeather ? formatTemperature(currentWeather.dewPoint, units) : "—"}
          />
          <Metric
            icon={<Sun className="size-4" />}
            label="UV Index"
            value={currentWeather ? `${currentWeather.uvIndex}` : "—"}
          />

        </div>
      </section>

      <DailyForecastStrip days={data?.daily ?? []} loading={!data} />

      {/* Daily activity recommendations */}
      {data && (
        <DailyRecommendations current={currentWeather ?? data.current} today={data.daily[0]} cityName={city.name} />
      )}

      <WeatherDetailsGrid current={currentWeather} today={data?.daily?.[0]} />

      {/* Sun & Moon */}
      <SunMoonPanel sunrise={data?.daily?.[0]?.sunrise} sunset={data?.daily?.[0]?.sunset} />

      {/* Air quality + pollen */}
      <AirQualityPanel lat={city.latitude} lon={city.longitude} />

      <TideForecast lat={city.latitude} lon={city.longitude} />

      {/* Nearby weather cameras */}
      <WeatherCameras cityName={city.name} lat={city.latitude} lon={city.longitude} />

      {/* Hourly forecast — FREE */}
      <div className="space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2 px-1">
          <div className="text-xs text-muted-foreground font-mono uppercase tracking-wider">
            Radar → Hourly sync window
          </div>
          <div className="flex gap-1">
            {[30, 60, 90, 120].map((m) => (
              <button
                key={m}
                onClick={() => setSyncWindowMin(m)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono ${
                  syncWindowMin === m
                    ? "bg-primary/20 text-primary border border-primary/30"
                    : "chip text-muted-foreground hover:text-foreground"
                }`}
                title={`Override hourly forecast within ±${m} min of now using live radar`}
              >
                ±{m}m
              </button>
            ))}
          </div>
        </div>
        <HourlyForecast
          hourly={syncedHourly}
          loading={!data}
          utcOffsetSeconds={data?.utcOffsetSeconds ?? 0}
          current={currentWeather ?? undefined}
        />
      </div>
      {/* ECMWF-centered 10-day forecast; Premium extends the horizon to 16 days. */}
      <section className="panel p-6">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-lg font-semibold">
            {data?.isPremium ? "16-Day ECMWF Ensemble Forecast" : "10-Day ECMWF Ensemble Forecast"}
          </h2>
          {data?.isPremium && data.daily.length < 16 ? (
            <span className="text-[10px] text-warning">
              {data.daily.length} of 16 forecast days available right now
            </span>
          ) : null}
        </div>
        <ul className="divide-y divide-border">
          {(data?.daily ?? []).slice(0, data?.isPremium ? 16 : 10).map((d, i) => (
            <ForecastRow key={d.date} day={d} index={i} hourly={syncedHourly} />
          ))}
          {!data && <li className="text-sm text-muted-foreground py-2">Loading forecast…</li>}
        </ul>
        {data && !data.isPremium && (
          <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Unlock days 11–16 and MinuteCast through four hours with Premium.</p>
            <Link to="/premium" className="rounded-lg bg-primary text-primary-foreground px-4 py-2 text-xs font-semibold inline-flex items-center gap-2"><Crown className="size-3.5" /> Explore Premium</Link>
          </div>
        )}
      </section>

      {/* Live radar (synced with MinuteCast below) */}
      <section className="panel p-6">
        <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
          <span className="icon-tile"><Radar className="size-4" /></span>
          Live Radar
          <span className="chip px-2 py-0.5 text-[10px] text-primary border-primary/40">
            Past 2h radar · 60-min radar extrapolation
          </span>
        </h2>
        <RadarMap
          key={`home-${city.id}`}
          lat={city.latitude}
          lon={city.longitude}
          showForecast={true}
          onNowcast={handleNowcast}
          onMinuteCastRadar={handleRadarProjection}
          onSatelliteClouds={handleSatelliteClouds}
        />
      </section>

      {/* MinuteCast — minute by minute, synchronized with radar nowcast */}
      <section className="panel p-6">
        <h2 className="text-lg font-semibold mb-1 flex items-center gap-2">
          <span className="icon-tile"><CloudRain className="size-4" /></span>
          MinuteCast
          <span className="chip px-2 py-0.5 text-[10px] text-primary border-primary/40">
            {data?.isPremium ? "MinuteCast · up to 4 hours" : "MinuteCast · 60 minutes"}
          </span>
          {radarProjection.length > 0 && (
            <span className="chip px-2 py-0.5 text-[10px] text-warning border-warning/40">
              Radar-extrapolated
            </span>
          )}
        </h2>
        <p className="text-sm text-muted-foreground mb-4">
          {(() => {
            if (!data) return "Loading minute-by-minute precipitation…";
            const next = syncedMinutely(data.minutely, radarRain, currentWeather ?? undefined, radarProjection);
            if (next.length === 0) return "Minute-by-minute data unavailable for this region.";
            return describeMinuteCast(next, radarRain, currentWeather ?? undefined, data.isPremium ? 240 : 60);
          })()}
        </p>
        {data ? (
          <MinuteCastChart
            minutely={syncedMinutely(data.minutely, radarRain, currentWeather ?? undefined, radarProjection)}
            premium={data.isPremium}
          />
        ) : (
          <div className="h-24 rounded-lg border border-border bg-surface-2/40 grid place-items-center px-4 text-sm text-muted-foreground" role="status">
            {loading ? "Loading MinuteCast forecast…" : "MinuteCast is unavailable until forecast data loads."}
          </div>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">
          {data?.isPremium
            ? "The first hour combines radar extrapolation with short-range model guidance; later hours use model precipitation forecasts."
            : "The first hour combines radar extrapolation with short-range model precipitation guidance."}
        </p>
        {data && !data.isPremium && <Link to="/premium" className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-primary hover:underline"><Crown className="size-3.5" /> Unlock up to four hours with Premium</Link>}
        <div className="mt-3 flex gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-sm bg-primary/30" />
            Trace
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-sm bg-primary/60" />
            Light
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-sm bg-primary" />
            Moderate
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-sm bg-warning" />
            Heavy
          </span>
        </div>
      </section>

      {/* National Hurricane Center tropical outlook + active storms */}
      <HurricaneTracker />

      {/* Weather news headlines from NOAA + NWS */}
      <WeatherNews />

      {/* Earthquake tracker */}
      <section className="panel p-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="icon-tile"><Globe2 className="size-4" /></span>
            Earthquake Tracker
            <span className="text-[10px] uppercase tracking-wider chip px-2 py-0.5 text-success border-success/40">
              USGS Live
            </span>
          </h2>
          <div className="flex gap-1">
            {[6, 5, 4, 3, 0].map((m) => (
              <button
                key={m}
                onClick={() => setMagFilter(m)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono ${
                  magFilter === m
                    ? "bg-primary/20 text-primary border border-primary/30"
                    : "chip text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === 0 ? "M<3" : `M${m}+`}
              </button>
            ))}
          </div>
        </div>
        <EarthquakeMap
          quakes={quakes.filter((q) => q.mag >= magFilter)}
          centerLat={city.latitude}
          centerLon={city.longitude}
        />
        <ul className="space-y-2 mt-4">
          {filteredQuakes.map((q) => (
            <li key={q.id} className="flex items-center gap-3 chip px-3 py-2">
              <span
                className={`font-mono text-sm font-semibold w-12 text-center rounded-md px-1 py-0.5 ${
                  q.mag >= 5
                    ? "bg-danger/20 text-danger"
                    : q.mag >= 4
                      ? "bg-warning/20 text-warning"
                      : "bg-info/20 text-info"
                }`}
              >
                {q.mag.toFixed(1)}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-sm truncate">{q.place}</div>
                <div className="text-xs text-muted-foreground">
                  {new Date(q.time).toLocaleString()}
                </div>
              </div>
              <a
                href={q.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-primary hover:underline"
              >
                Details
              </a>
            </li>
          ))}
          {filteredQuakes.length === 0 && (
            <li className="text-sm text-muted-foreground">No quakes match this filter.</li>
          )}
        </ul>
      </section>

      <DonationForm />
    </PageShell>
  );
}

function MinuteCastChart({ minutely, premium }: { minutely: MinutelyPoint[]; premium: boolean }) {
  const { units } = usePreferences();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const horizon = premium ? 240 : 60;
  const source =
    minutely.length > 0
      ? minutely
      : Array.from({ length: horizon }).map((_, i) => ({
          time: new Date(Date.now() + i * 60_000).toISOString(),
          precip: 0,
          precipProb: 0,
        }));
  const bars = smoothMinuteCastBars(source);
  const max = Math.max(0.02, ...bars.map((b) => b.precip));
  const hover = hoverIdx !== null ? bars[hoverIdx] : null;
  const chartWidth = 1000;
  const chartHeight = 100;
  const chartBottom = 92;
  const chartTop = 8;
  const barSlot = chartWidth / Math.max(1, bars.length);
  const barWidth = Math.max(1, barSlot * 0.72);
  const intensity = (precip: number) =>
    precip > 0.05
      ? "Heavy"
      : precip > 0.02
        ? "Moderate"
        : precip > 0.005
          ? "Light"
          : precip > 0
            ? "Trace"
            : "None";

  return (
    <>
      <div
        className="relative h-24 bg-surface-2/40 rounded-lg px-2 py-2 border border-border"
        onPointerMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          setHoverIdx(Math.round(fraction * Math.max(0, bars.length - 1)));
        }}
        onPointerLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`Minute-by-minute precipitation bars over the next ${premium ? "four hours" : "60 minutes"}`}
      >
        <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none" className="w-full h-full overflow-visible">
          {(premium ? [0, 60, 120, 180, 240] : [0, 10, 20, 30, 40, 50, 60]).map((minute) => {
            const x = (minute / horizon) * chartWidth;
            return <line key={minute} x1={x} x2={x} y1={chartTop} y2={chartBottom} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 7" />;
          })}
          {bars.map((bar, index) => {
            const height = Math.max(1, (Math.max(0, bar.precip) / max) * (chartBottom - chartTop));
            const fill = bar.precip > 0.05 ? "#f59e0b" : bar.precip > 0.02 ? "#7048f5" : "#8b7cf6";
            return (
              <rect
                key={`${bar.time}-${index}`}
                x={index * barSlot + (barSlot - barWidth) / 2}
                y={chartBottom - height}
                width={barWidth}
                height={height}
                rx={Math.min(2, barWidth / 2)}
                fill={fill}
                fillOpacity={bar.precip > 0 ? 0.9 : 0.12}
              />
            );
          })}
          {hoverIdx !== null && bars[hoverIdx] && (
            <line x1={(hoverIdx + 0.5) * barSlot} x2={(hoverIdx + 0.5) * barSlot} y1={chartTop} y2={chartBottom} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="3 4" />
          )}
        </svg>
        {hover && hoverIdx !== null && (
          <div
            className="pointer-events-none absolute -top-2 -translate-y-full px-2.5 py-1.5 rounded-lg bg-popover border border-border shadow-lg text-xs font-mono whitespace-nowrap z-10"
            style={{
              left: `calc(${(hoverIdx / Math.max(1, bars.length - 1)) * 100}% )`,
              transform: "translate(-50%, -100%)",
            }}
          >
            <div className="font-semibold text-foreground">
              {hoverIdx === 0 ? "Now" : premium && hoverIdx % 60 === 0 ? `+${hoverIdx / 60} hr` : `+${hoverIdx} min`}
            </div>
            <div className="text-muted-foreground">
              {formatPrecipitation(hover.precip, units, 3)} · {intensity(hover.precip)}
            </div>
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between text-[10px] font-mono text-muted-foreground">
        {(premium ? [0, 60, 120, 180, 240] : [0, 10, 20, 30, 40, 50, 60]).map((m) => (
          <span key={m}>{m === 0 ? "Now" : premium ? `+${m / 60}h` : `+${m}m`}</span>
        ))}
      </div>
    </>
  );
}

function smoothMinuteCastBars(bars: MinutelyPoint[]): MinutelyPoint[] {
  const weights = [1, 2, 3, 2, 1];
  const radius = Math.floor(weights.length / 2);
  return bars.map((bar, index) => {
    let total = 0;
    let weightTotal = 0;
    for (let offset = -radius; offset <= radius; offset++) {
      const sample = bars[index + offset];
      if (!sample) continue;
      const weight = weights[offset + radius]!;
      total += sample.precip * weight;
      weightTotal += weight;
    }
    return { ...bar, precip: weightTotal > 0 ? total / weightTotal : bar.precip };
  });
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="chip chip-hover px-3 py-3 flex flex-col items-center text-center group">
      <div className="text-muted-foreground/90 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em]">
        <span className="text-primary/80 group-hover:text-primary transition-colors">{icon}</span>
        {label}
      </div>
      <div className="font-mono text-sm mt-1.5 text-foreground/95 font-medium">{value}</div>
    </div>
  );
}

function getDailyVisualSummary(day: DailyForecast, hourly: HourlyPoint[]) {
  const isSnowCode = (code: number) => [71, 73, 75, 77, 85, 86].includes(code);
  const isRainSignal = (hour: HourlyPoint) =>
    !isSnowCode(hour.weatherCode) &&
    (isRainWeatherCode(hour.weatherCode) || hour.precip >= 0.005 || (hour.precipProb ?? 0) >= 40 && hour.temp > 36);
  const sameDay = hourly.filter((hour) => localDateKey(hour.time) === day.date);
  const daytime = sameDay.filter((hour) => hour.isDay);
  const sample = daytime.length > 0 ? daytime : sameDay;
  const daytimeRainHours = daytime.filter(isRainSignal);
  const dayHasRain = daytimeRainHours.length > 0;
  if (sample.length === 0) {
    const fallbackCloud = day.weatherCode === 1 ? 30 : day.weatherCode === 2 ? 70 : 100;
    return {
      code: day.weatherCode,
      cloudCover: fallbackCloud,
      label: weatherLabel(day.weatherCode, fallbackCloud, true),
      dayHasRain:
        isRainWeatherCode(day.weatherCode) || (day.precipProb ?? 0) > 40 || day.precipSum > 0,
    };
  }

  const avgCloud = Math.round(
    sample.reduce((sum, hour) => sum + (hour.cloudCover ?? 0), 0) / sample.length,
  );
  const thunderHours = sample.filter((hour) => [95, 96, 99].includes(hour.weatherCode));
  const snowHours = sample.filter((hour) => isSnowCode(hour.weatherCode));
  const rainHours = sample.filter(isRainSignal);

  if (thunderHours.length >= Math.ceil(sample.length * 0.35)) {
    return { code: 95, cloudCover: 100, label: weatherLabel(95, 100, true), dayHasRain: true };
  }

  if (day.snowSum > 0 || snowHours.length >= Math.ceil(sample.length * 0.35)) {
    const rainAlongsideSnow = rainHours.length > 0;
    return {
      code: 73,
      cloudCover: 100,
      label: rainAlongsideSnow ? "Rain and snow" : weatherLabel(73, 100, true),
      dayHasRain: rainAlongsideSnow,
    };
  }

  if (dayHasRain || rainHours.length >= Math.ceil(sample.length * 0.45)) {
    const heavyRain = daytimeRainHours.some((hour) =>
      [65, 67, 82, 95, 96, 99].includes(hour.weatherCode),
    );
    const code = heavyRain ? 65 : 63;
    return { code, cloudCover: 100, label: weatherLabel(code, 100, true), dayHasRain: true };
  }

  const sunnyHours = sample.filter(
    (hour) =>
      hour.weatherCode === 0 ||
      hour.weatherCode === 1 ||
      (hour.weatherCode === 2 && hour.cloudCover <= 40),
  ).length;
  const mostlySunnyHours = sample.filter(
    (hour) =>
      hour.weatherCode === 1 ||
      (hour.weatherCode === 2 && hour.cloudCover > 40 && hour.cloudCover <= 60),
  ).length;
  const partlyHours = sample.filter(
    (hour) => hour.weatherCode === 2 && hour.cloudCover > 40 && hour.cloudCover <= 70,
  ).length;
  const cloudyHours = sample.filter(
    (hour) => hour.weatherCode === 3 || (hour.weatherCode === 2 && hour.cloudCover > 70),
  ).length;

  const sunnyShare = sunnyHours / sample.length;
  const mostlySunnyShare = mostlySunnyHours / sample.length;
  const partlyShare = partlyHours / sample.length;
  const cloudyShare = cloudyHours / sample.length;

  if (sunnyShare >= 0.55 && avgCloud <= 35) {
    return {
      code: 0,
      cloudCover: Math.min(avgCloud, 20),
      label: weatherLabel(0, avgCloud, true),
      dayHasRain,
    };
  }

  if (sunnyShare >= 0.5 || (sunnyShare + mostlySunnyShare >= 0.65 && avgCloud <= 50)) {
    return {
      code: 1,
      cloudCover: Math.min(Math.max(avgCloud, 25), 45),
      label: weatherLabel(1, avgCloud, true),
      dayHasRain,
    };
  }

  if (partlyShare >= 0.35 || (sunnyShare + partlyShare >= 0.5 && avgCloud <= 65)) {
    return { code: 2, cloudCover: 50, label: weatherLabel(2, 50, true), dayHasRain };
  }

  if (cloudyShare >= 0.35 || avgCloud > 65) {
    return { code: 2, cloudCover: 80, label: weatherLabel(2, 80, true), dayHasRain };
  }

  const fallbackCloud = avgCloud > 65 ? 80 : avgCloud > 40 ? 50 : 30;
  const fallbackCode = avgCloud <= 25 ? 0 : avgCloud <= 45 ? 1 : 2;
  return {
    code: fallbackCode,
    cloudCover: fallbackCloud,
    label: weatherLabel(fallbackCode, fallbackCloud, true),
    dayHasRain,
  };
}

function formatDailyLiquidTotal(valueInches: number, units: "metric" | "imperial") {
  if (valueInches <= 0) return units === "metric" ? "0.0 mm" : "0.00 in";
  if (units === "metric") {
    const mm = valueInches * 25.4;
    return mm < 0.05 ? "<0.1 mm" : `${mm.toFixed(1)} mm`;
  }
  return valueInches < 0.005 ? "<0.01 in" : `${valueInches.toFixed(2)} in`;
}

function formatSnowEstimate(valueInches: number, units: "metric" | "imperial") {
  if (units === "metric") {
    const cm = valueInches * 2.54;
    return cm < 0.05 ? "<0.1 cm" : `${cm.toFixed(1)} cm`;
  }
  return valueInches < 0.05 ? "<0.1 in" : `${valueInches.toFixed(1)} in`;
}

function ForecastRow({
  day,
  index,
  hourly,
}: {
  day: DailyForecast;
  index: number;
  hourly: HourlyPoint[];
}) {
  const [open, setOpen] = useState(false);
  const { units } = usePreferences();
  const date = parseCalendarDate(day.date);
  const visual = getDailyVisualSummary(day, hourly);
  const label =
    index === 0
      ? "Today"
      : index === 1
        ? "Tomorrow"
        : date.toLocaleDateString(undefined, { weekday: "short" });
  const md = `${date.getMonth() + 1}/${date.getDate()}`;
  const sameDayHours = hourly.filter((hour) => localDateKey(hour.time) === day.date);
  const rainHour = (hour: HourlyPoint) =>
    ![71, 73, 75, 77, 85, 86].includes(hour.weatherCode) &&
    (isRainWeatherCode(hour.weatherCode) || hour.precip >= 0.005 || (hour.precipProb ?? 0) >= 40 && hour.temp > 36);
  const daylightRain = sameDayHours.filter((hour) => hour.isDay && rainHour(hour));
  const overnightRain = sameDayHours.filter((hour) => !hour.isDay && rainHour(hour));
  const rainTiming = {
    daylightAmount: daylightRain.reduce((sum, hour) => sum + hour.precip, 0),
    daylightChance: Math.max(0, ...daylightRain.map((hour) => hour.precipProb ?? 0)),
    overnightAmount: overnightRain.reduce((sum, hour) => sum + hour.precip, 0),
    overnightChance: Math.max(0, ...overnightRain.map((hour) => hour.precipProb ?? 0)),
  };
  const snowPossible = day.snowSum > 0 || [71, 73, 75, 77, 85, 86].includes(day.weatherCode) || visual.code === 73;
  const rainPossible = visual.dayHasRain;

  return (
    <li>
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-4 py-3 text-left hover:bg-accent/30 rounded-lg px-2"
      >
        <span className="w-8 flex items-center justify-center">
          <WeatherIcon code={visual.code} isDay cloudCover={visual.cloudCover} className="size-7" />
        </span>
        <span>
          <div className="font-medium">{label}</div>
          <div className="text-xs text-muted-foreground font-mono">{md}</div>
        </span>
        <span className="hidden sm:block text-sm text-muted-foreground">{visual.label}</span>
        <span className="text-xs text-info flex items-center gap-2 min-w-[64px] justify-end">
          {snowPossible && (
            <span className="font-mono text-sky-500">
              <Snowflake aria-hidden="true" className="mr-1 inline size-3.5" />
              {day.snowSum > 0 ? formatSnowEstimate(day.snowSum, units) : "Snow possible"}
            </span>
          )}
          {rainPossible ? (
            <>
              {day.precipSum > 0 ? (
                <span className="font-mono">💧 {formatDailyLiquidTotal(day.precipSum, units)}</span>
              ) : (
                <span className="font-mono">Rain chance</span>
              )}
            </>
          ) : !snowPossible ? (
            <span className="font-mono text-muted-foreground/40">—</span>
          ) : null}
        </span>
        <span className="font-mono text-sm flex items-center gap-2">
          <span className="font-semibold">{Math.round(toDisplayTemperature(day.tMax, units))}°</span>
          <span className="text-muted-foreground">{Math.round(toDisplayTemperature(day.tMin, units))}°</span>
          <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open && (
        <div className="px-4 sm:px-12 pb-4 text-xs text-muted-foreground space-y-3">
          <p className="text-foreground/80 text-sm">
            {forecastNarrative(day, { code: visual.code, cloudCover: visual.cloudCover }, units, rainTiming)}
          </p>
          <p>
            High {formatTemperature(day.tMax, units)} · Low {formatTemperature(day.tMin, units)} · Liquid precip{" "}
            {formatDailyLiquidTotal(day.precipSum, units)}
            {day.precipSum === 0 && day.precipProb >= 40 ? ` (${Math.round(day.precipProb)}% chance)` : ""}
            {day.snowSum > 0 ? ` · Snow about ${formatSnowEstimate(day.snowSum, units)} (10:1 SLR)` : ""}
          </p>
          <HourlyGraph hours={hourly.filter((h) => localDateKey(h.time) === day.date)} />
        </div>
      )}
    </li>
  );
}

function syncHourlyToRadar(
  hourly: HourlyPoint[],
  radar: { intensity: number; hasRain: boolean; checked?: boolean },
  utcOffsetSeconds = 0,
  current?: CurrentWeather,
  windowMin = 60,
): HourlyPoint[] {
  if (!current || hourly.length === 0) return hourly;
  const now = cityNow(utcOffsetSeconds).getTime();
  const windowMs = Math.max(15, windowMin) * 60_000;
  return hourly.map((hour) => {
    const hourTime = parseLocalDateTime(hour.time).date.getTime();
    if (hourTime < now - windowMs || hourTime > now + windowMs) return hour;
    if (radar.hasRain) {
      return {
        ...hour,
        precip: Math.max(hour.precip, 0.03),
        precipProb: Math.max(hour.precipProb, 80),
        weatherCode: current.weatherCode,
        cloudCover: current.cloudCover,
      };
    }
    if (radar.checked) {
      return {
        ...hour,
        precip: 0,
        precipProb: Math.min(hour.precipProb, 20),
        weatherCode: isRainWeatherCode(hour.weatherCode)
          ? dryWeatherCodeFromCloud(current.cloudCover)
          : hour.weatherCode,
        cloudCover: current.cloudCover,
      };
    }
    return hour;
  });
}

/**
 * Returns the minutely series, but if the radar shows precipitation overhead
 * and the model says zero, lift the series to a light baseline so the chart
 * never under-reports rain that's actually falling. We never go the other way:
 * if the model predicts rain, we trust it.
 */
function syncedMinutely(
  base: MinutelyPoint[],
  radar: { intensity: number; hasRain: boolean; checked?: boolean },
  current?: CurrentWeather,
  radarProjection: number[] = [],
): MinutelyPoint[] {
  if (radarProjection.length >= 60) {
    const firstHour = radarProjection.slice(0, 60).map((precip, i) => ({
      time: base[i]?.time ?? new Date(Date.now() + i * 60_000).toISOString(),
      // Keep model rain in the trace when extrapolated radar echoes are
      // absent or weaker than the CAM signal.
      precip: Math.max(precip, base[i]?.precip ?? 0),
      precipProb: Math.max(precip > 0 ? 80 : 0, base[i]?.precipProb ?? 0),
    }));
    return [...firstHour, ...base.slice(60)];
  }
  const currentHasRain = current ? isRainWeatherCode(current.weatherCode) : false;
  const boosted = base.map((m) => ({
    ...m,
    precip: m.precip > 0 ? m.precip * 1.3 : m.precip,
  }));

  if (radar.checked && !radar.hasRain && !currentHasRain) {
    return boosted.map((m) => ({
      ...m,
      // A clear scan describes conditions now; keep model precipitation that
      // arrives later in the 60-minute window instead of erasing the CAM run.
      precipProb: m.precip > 0 ? Math.max(40, m.precipProb) : Math.min(m.precipProb, 20),
    }));
  }

  // If the current minute is showing rain (radar overhead or current conditions
  // say it's raining) but the model only registers a "trace" amount (< Light
  // threshold of 0.005 in/min), bump it up to at least Light, and to Moderate
  // when radar intensity is meaningful. The minutely series is heavily
  // smoothed/scaled-down compared to what's actually falling at the station.
  const LIGHT_MIN = 0.008; // safely above the chart's >0.005 "Light" cutoff
  const MODERATE_MIN = 0.025; // safely above the chart's >0.02 "Moderate" cutoff
  if ((radar.hasRain || currentHasRain) && boosted.length > 0) {
    const target =
      radar.intensity > 0.45
        ? MODERATE_MIN * 1.4 // lean Heavy-ish for strong returns
        : radar.intensity > 0.2
          ? MODERATE_MIN
          : LIGHT_MIN;
    boosted[0] = {
      ...boosted[0],
      precip: Math.max(boosted[0].precip, target),
      precipProb: Math.max(boosted[0].precipProb, 80),
    };
  }

  if ((!radar.hasRain && !currentHasRain) || base.length === 0) return boosted;
  const modelTotal = base.reduce((s, m) => s + m.precip, 0);
  if (modelTotal > 0.01) return boosted;
  const baseline = Math.max(0.007, Math.min(0.06, (radar.intensity || 0.15) * 0.05));
  return boosted.map((m, i) => ({
    ...m,
    // Keep the bumped "Now" value if it's already higher than the baseline curve.
    precip: Math.max(m.precip, baseline * (1 - Math.min(1, i / Math.max(60, base.length)) * 0.5)),
    precipProb: Math.max(m.precipProb, 70),
  }));
}

/**
 * Returns a human, AccuWeather-style MinuteCast summary, e.g.
 *   "Rain, heavy at times, will continue for 32 min."
 *   "Light rain starting in 8 min, lasting 15 min."
 *   "No precipitation expected in the next 60 minutes."
 */
function describeMinuteCast(
  minutely: MinutelyPoint[],
  radar: { intensity: number; hasRain: boolean; checked?: boolean },
  current?: CurrentWeather,
  horizonMinutes = 60,
): string {
  const THRESHOLD = 0.001;
  const wet = minutely.map((m) => m.precip > THRESHOLD);
  const anyWet = wet.some(Boolean);
  const currentHasRain = current ? isRainWeatherCode(current.weatherCode) : false;

  if (!anyWet && !radar.hasRain && !currentHasRain) {
    return horizonMinutes > 60
      ? "No precipitation expected in the next four hours."
      : "No precipitation expected in the next 60 minutes.";
  }

  // Find first dry-stretch end (when current rain stops) and first wet-stretch start.
  const startIdx = wet.findIndex(Boolean);
  const startsNow = startIdx <= 0 || radar.hasRain || currentHasRain;

  // Determine duration of the relevant stretch.
  let stretchStart: number;
  let stretchEnd: number;
  if (startsNow) {
    stretchStart = 0;
    // First minute where rain stops (and stays stopped for ≥3 min)
    let endIdx = wet.length;
    for (let i = 0; i < wet.length; i++) {
      if (!wet[i]) {
        const ahead = wet.slice(i, i + 3);
        if (ahead.every((w) => !w)) {
          endIdx = i;
          break;
        }
      }
    }
    stretchEnd = endIdx;
  } else {
    stretchStart = startIdx;
    let endIdx = wet.length;
    for (let i = startIdx; i < wet.length; i++) {
      if (!wet[i]) {
        const ahead = wet.slice(i, i + 3);
        if (ahead.every((w) => !w)) {
          endIdx = i;
          break;
        }
      }
    }
    stretchEnd = endIdx;
  }

  const stretch = minutely.slice(stretchStart, stretchEnd);
  const duration = Math.max(1, stretch.length);
  const peak = stretch.reduce((m, p) => Math.max(m, p.precip), 0);
  const avg = stretch.reduce((s, p) => s + p.precip, 0) / Math.max(1, stretch.length);

  // Intensity thresholds match the MinuteCast chart legend exactly
  // (inches/minute, applied to the SAME synced/boosted series the chart renders):
  //   Trace    > 0
  //   Light    > 0.005
  //   Moderate > 0.02
  //   Heavy    > 0.05
  const LIGHT = 0.005;
  const MODERATE = 0.02;
  const HEAVY = 0.05;

  const heavyMinutes = stretch.filter((p) => p.precip > HEAVY).length;
  const moderateMinutes = stretch.filter((p) => p.precip > MODERATE).length;
  const lightMinutes = stretch.filter((p) => p.precip > LIGHT).length;

  // Overall intensity = highest band that covers a meaningful share
  // (≥25% of the rain window, min 2 minutes) — keeps a couple of stray
  // heavy spikes from labeling a mostly-light shower as "Heavy".
  const minShare = Math.max(2, Math.ceil(stretch.length * 0.25));
  let intensity: "light" | "moderate" | "heavy";
  if (heavyMinutes >= minShare || avg > MODERATE) intensity = "heavy";
  else if (moderateMinutes >= minShare || avg > LIGHT) intensity = "moderate";
  else intensity = "light";

  // "…at times" only when a clearly higher band appears briefly (≥2 min)
  // without dominating the stretch.
  const variesHeavy = heavyMinutes >= 2 && intensity !== "heavy";
  const variesModerate = moderateMinutes >= 2 && intensity === "light";
  void peak;
  void lightMinutes;

  const noun =
    intensity === "heavy" ? "Heavy rain" : intensity === "moderate" ? "Rain" : "Light rain";

  const variation = variesHeavy
    ? ", heavy at times,"
    : variesModerate
      ? ", moderate at times,"
      : "";

  if (startsNow) {
    if (stretchEnd >= wet.length) {
      return `${noun}${variation} will continue for the next hour.`;
    }
    return `${noun}${variation} will continue for ${duration} min.`;
  }

  return `${noun}${variation} starting in ${stretchStart} min, lasting ${duration} min.`;
}
