import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CalendarDays, Thermometer, CloudRain, Gauge, MapPin } from "lucide-react";
import PageShell from "@/components/PageShell";
import { useCity } from "@/lib/city-store";
import { getClimateNormals, type ClimateNormals } from "@/lib/climate.functions";
import { getObservedRainfall } from "@/lib/noaa-rain.functions";
import type { ObservedRainfall } from "@/lib/noaa-rain.server";
import { fetchWeather } from "@/lib/weather";
import { usePreferences } from "@/lib/preferences";

export const Route = createFileRoute("/climate")({ component: ClimatePage });

const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const temp = (c: number | null, metric: boolean) => c == null ? "—" : `${Math.round(metric ? c : c * 9 / 5 + 32)}°`;
const rainAmount = (inches: number, metric: boolean) => `${(inches * (metric ? 25.4 : 1)).toFixed(2)} ${metric ? "mm" : "in"}`;

function ClimatePage() {
  const [city] = useCity();
  const { units } = usePreferences();
  const [normals, setNormals] = useState<ClimateNormals>();
  const [observed, setObserved] = useState<ObservedRainfall>();
  const [forecast, setForecast] = useState<Awaited<ReturnType<typeof fetchWeather>> | null>(null);
  const [selected, setSelected] = useState(new Date().getMonth());
  useEffect(() => {
    let active = true;
    setNormals(undefined);
    setObserved(undefined);
    setForecast(null);
    getClimateNormals({ data: { lat: city.latitude, lon: city.longitude } }).then((value) => { if (active) setNormals(value); });
    getObservedRainfall({ data: { lat: city.latitude, lon: city.longitude } }).then((value) => { if (active) setObserved(value); });
    fetchWeather(city.latitude, city.longitude, 10, city.timezone).then((value) => { if (active) setForecast(value); }).catch(() => { if (active) setForecast(null); });
    return () => { active = false; };
  }, [city.latitude, city.longitude, city.timezone]);

  const month = normals?.months[selected];
  const currentMonth = normals?.months[new Date().getMonth()];
  const forecastDays = (forecast?.daily ?? []).slice(0, 10);
  const forecastMeanC = forecastDays.length ? forecastDays.reduce((sum, day) => sum + ((day.tMax + day.tMin) / 2 - 32) * 5 / 9, 0) / forecastDays.length : null;
  const forecastRainInches = forecastDays.reduce((sum, day) => sum + day.precipSum, 0);
  const expectedForecastRain = currentMonth?.rainMmPerDay == null ? null : currentMonth.rainMmPerDay / 25.4 * forecastDays.length;
  const tempDelta = currentMonth?.temperature == null || forecastMeanC == null ? null : forecastMeanC - currentMonth.temperature;
  const forecastRainDelta = expectedForecastRain == null || !forecastDays.length ? null : forecastRainInches - expectedForecastRain;
  const observedRainDelta = observed?.totalInches == null || currentMonth?.rainMmPerDay == null ? null : observed.totalInches - currentMonth.rainMmPerDay / 25.4;
  const metric = units === "metric";

  return <PageShell>
    <section className="panel p-6 lg:p-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div><div className="flex items-center gap-2 text-primary"><CalendarDays className="size-5"/><span className="font-mono text-xs uppercase tracking-widest">Climate</span></div><h1 className="text-3xl font-semibold mt-2">Monthly climate calendar</h1><p className="text-sm text-muted-foreground mt-2">Monthly mean temperatures and rainfall averages for {city.name}.</p></div>
        <span className="chip px-3 py-2 text-xs">NASA POWER · 2001–2025 normals</span>
      </div>
      {normals === undefined && <p className="mt-8 text-sm text-muted-foreground">Loading climate normals…</p>}
      {normals === null && <p className="mt-8 text-sm text-muted-foreground">Climate normals are unavailable right now.</p>}
      {normals && <>
        <div className="mt-6 flex gap-2 overflow-x-auto pb-2">{monthNames.map((name, index) => { const item = normals.months[index]; return <button type="button" key={name} onClick={() => setSelected(index)} aria-pressed={selected === index} className={`weather-month ${selected === index ? "weather-month-selected" : ""}`}><span className="text-xs text-muted-foreground">{name}</span><span className="text-xl font-semibold mt-1">{temp(item?.temperature ?? null, metric)}</span><span className="text-[11px] text-sky-500 mt-1">{item?.rainMmPerDay == null ? "Rain —" : `${(item.rainMmPerDay * (metric ? 1 : 1 / 25.4)).toFixed(2)} ${metric ? "mm" : "in"}/day`}</span></button>; })}</div>
        <div className="mt-5 grid md:grid-cols-2 gap-3">
          <article className="weather-climate-feature"><h2 className="flex items-center gap-2 text-sm text-muted-foreground"><Thermometer className="size-4 text-orange-400"/>{monthNames[selected]} monthly mean temperature</h2><div className="text-4xl font-semibold mt-3">{temp(month?.temperature ?? null, metric)} <span className="text-base text-muted-foreground">average</span></div><p className="text-xs text-muted-foreground mt-2">Monthly average temperature. This is not the month’s record high or low.</p></article>
          <article className="weather-climate-feature"><h2 className="flex items-center gap-2 text-sm text-muted-foreground"><CloudRain className="size-4 text-sky-400"/>{monthNames[selected]} average rainfall</h2><div className="text-4xl font-semibold mt-3">{month?.rainMmPerDay == null ? "—" : rainAmount(month.rainMmPerDay / 25.4, metric)} <span className="text-base text-muted-foreground">per day</span></div><p className="text-xs text-muted-foreground mt-2">Long-term daily average precipitation for this month.</p></article>
        </div>

        <section className="mt-4 rounded-2xl border border-border p-5 bg-surface">
          <div className="flex items-start justify-between gap-3 flex-wrap"><div><h2 className="font-semibold flex items-center gap-2"><Gauge className="size-4 text-primary"/>Observed rainfall anomaly</h2><p className="text-xs text-muted-foreground mt-1">Past 24 hours compared with one average day for {monthNames[new Date().getMonth()]}.</p></div>
            {observed && <span className="chip px-2.5 py-1 text-[11px] inline-flex items-center gap-1"><MapPin className="size-3"/>{observed.stationName}{observed.distanceMi != null ? ` · ${observed.distanceMi.toFixed(1)} mi` : ""}</span>}
          </div>
          {observed === undefined ? <p className="text-sm text-muted-foreground mt-4">Loading the nearest NOAA station…</p> : observed === null ? <p className="text-sm text-muted-foreground mt-4">No nearby NOAA station rainfall observation is available.</p> : observed.totalInches == null ? <p className="text-sm text-muted-foreground mt-4">{observed.stationId} has not reported enough hourly precipitation readings for a 24-hour total ({observed.sampleHours}/24 hours reported).</p> : <div className="mt-4 grid sm:grid-cols-2 gap-3"><div className="chip p-4"><div className="text-xs text-muted-foreground">Observed at {observed.stationId} · past 24 hours</div><div className="text-2xl font-semibold mt-1">{rainAmount(observed.totalInches, metric)}</div></div><div className="chip p-4"><div className="text-xs text-muted-foreground">Anomaly vs monthly average daily rainfall</div><div className={`text-2xl font-semibold mt-1 ${observedRainDelta! >= 0 ? "text-sky-500" : "text-muted-foreground"}`}>{observedRainDelta! >= 0 ? "+" : "−"}{rainAmount(Math.abs(observedRainDelta!), metric)}</div></div></div>}
        </section>

        <section className="mt-4 rounded-2xl border border-border p-5"><h2 className="font-semibold">10-day forecast vs {monthNames[new Date().getMonth()]} average</h2><p className="text-sm text-muted-foreground mt-1">Forecast compared against the current month’s climatological average.</p>{forecastDays.length ? <div className="mt-4 grid sm:grid-cols-2 gap-3"><div className="chip p-4"><div className="text-xs text-muted-foreground">Average temperature anomaly</div><div className="text-xl font-semibold mt-1">{tempDelta == null ? "—" : `${tempDelta >= 0 ? "+" : "−"}${Math.round(Math.abs(tempDelta) * (metric ? 1 : 1.8))}° ${metric ? "C" : "F"}`}</div></div><div className="chip p-4"><div className="text-xs text-muted-foreground">10-day precipitation anomaly</div><div className="text-xl font-semibold mt-1">{forecastRainDelta == null ? "—" : `${forecastRainDelta >= 0 ? "+" : "−"}${rainAmount(Math.abs(forecastRainDelta), metric)}`}</div><div className="text-xs text-muted-foreground mt-1">Forecast {rainAmount(forecastRainInches, metric)} · expected {expectedForecastRain == null ? "—" : rainAmount(expectedForecastRain, metric)}</div></div></div> : <p className="text-sm text-muted-foreground mt-3">Loading the ECMWF-centered 10-day forecast…</p>}</section>
      </>}
    </section>
  </PageShell>;
}
