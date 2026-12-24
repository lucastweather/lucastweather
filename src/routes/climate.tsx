import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CalendarDays, Thermometer, CloudRain } from "lucide-react";
import PageShell from "@/components/PageShell";
import { useCity } from "@/lib/city-store";
import { getClimateNormals, type ClimateNormals } from "@/lib/climate.functions";
import { fetchWeather } from "@/lib/weather";
import { usePreferences } from "@/lib/preferences";

export const Route = createFileRoute("/climate")({ component: ClimatePage });

const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const temp = (c: number | null, metric: boolean) => c == null ? "—" : `${Math.round(metric ? c : c * 9 / 5 + 32)}°`;
function ClimatePage() {
  const [city] = useCity();
  const { units } = usePreferences();
  const [normals, setNormals] = useState<ClimateNormals>();
  const [forecast, setForecast] = useState<Awaited<ReturnType<typeof fetchWeather>> | null>(null);
  const [selected, setSelected] = useState(new Date().getMonth());
  useEffect(() => {
    let active = true;
    setNormals(undefined);
    getClimateNormals({ data: { lat: city.latitude, lon: city.longitude } }).then((value) => { if (active) setNormals(value); });
    fetchWeather(city.latitude, city.longitude, 10, city.timezone).then((value) => { if (active) setForecast(value); }).catch(() => { if (active) setForecast(null); });
    return () => { active = false; };
  }, [city.latitude, city.longitude, city.timezone]);

  const month = normals?.months[selected];
  const forecastDays = (forecast?.daily ?? []).slice(0, 10);
  const forecastMeanC = forecastDays.length ? forecastDays.reduce((sum, day) => sum + ((day.tMax + day.tMin) / 2 - 32) * 5 / 9, 0) / forecastDays.length : null;
  const forecastRainMm = forecastDays.reduce((sum, day) => sum + day.precipSum * 25.4, 0);
  const normalRainMm = month?.rainMmPerDay == null ? null : month.rainMmPerDay * forecastDays.length;
  const tempDelta = month?.temperature == null || forecastMeanC == null ? null : forecastMeanC - month.temperature;
  const rainDelta = normalRainMm == null || !forecastDays.length ? null : forecastRainMm - normalRainMm;
  const metric = units === "metric";

  return <PageShell>
    <section className="panel p-6 lg:p-8">
      <div className="flex items-start justify-between gap-4 flex-wrap"><div><div className="flex items-center gap-2 text-primary"><CalendarDays className="size-5"/><span className="font-mono text-xs uppercase tracking-widest">Climate</span></div><h1 className="text-3xl font-semibold mt-2">Monthly climate calendar</h1><p className="text-sm text-muted-foreground mt-2">Long-term monthly averages for {city.name}, alongside the current 10-day model forecast.</p></div><span className="chip px-3 py-2 text-xs">Climate normals · NASA POWER</span></div>
      {!normals && <p className="mt-8 text-sm text-muted-foreground">{normals === null ? "Climate normals are unavailable right now." : "Loading monthly climate normals…"}</p>}
      {normals && <>
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">{monthNames.map((name, index) => { const item = normals.months[index]; return <button type="button" key={name} onClick={() => setSelected(index)} aria-pressed={selected === index} className={`panel p-3 text-left transition-colors ${selected === index ? "border-primary bg-primary/10" : "hover:bg-accent/50"}`}><div className="text-xs text-muted-foreground">{name}</div><div className="mt-1 font-semibold">{temp(item?.high ?? null, metric)} <span className="text-muted-foreground">/ {temp(item?.low ?? null, metric)}</span></div><div className="text-xs text-sky-400 mt-1">{item?.rainMmPerDay == null ? "—" : `${(item.rainMmPerDay * (metric ? 1 : 1 / 25.4)).toFixed(1)} ${metric ? "mm" : "in"}/day avg`}</div></button>; })}</div>
        <div className="mt-6 grid md:grid-cols-2 gap-4"><article className="chip p-5"><h2 className="font-semibold flex gap-2 items-center"><Thermometer className="size-4 text-orange-400"/>{monthNames[selected]} temperature normal</h2><div className="text-3xl font-semibold mt-3">{temp(month?.high ?? null, metric)} <span className="text-muted-foreground">/ {temp(month?.low ?? null, metric)}</span></div><p className="text-xs text-muted-foreground mt-2">Typical monthly high / low · monthly mean {temp(month?.temperature ?? null, metric)}</p></article><article className="chip p-5"><h2 className="font-semibold flex gap-2 items-center"><CloudRain className="size-4 text-sky-400"/>Rainfall normal</h2><div className="text-3xl font-semibold mt-3">{month?.rainMmPerDay == null ? "—" : `${(month.rainMmPerDay * (metric ? 1 : 1 / 25.4)).toFixed(1)} ${metric ? "mm" : "in"}/day`}</div><p className="text-xs text-muted-foreground mt-2">Long-term average precipitation per day in {monthNames[selected]}.</p></article></div>
        <section className="mt-6 rounded-2xl border border-border p-5"><h2 className="font-semibold">10-day forecast vs {monthNames[new Date().getMonth()]} normal</h2><p className="text-sm text-muted-foreground mt-1">Comparison is against the current calendar month’s daily climatology.</p>{forecastDays.length ? <div className="mt-4 grid sm:grid-cols-2 gap-3"><div className="chip p-4"><div className="text-xs text-muted-foreground">Average temperature anomaly</div><div className="text-xl font-semibold mt-1">{tempDelta == null ? "—" : `${Math.round(Math.abs(tempDelta) * (metric ? 1 : 1.8))}° ${metric ? "C" : "F"} ${tempDelta >= 0 ? "above" : "below"} normal`}</div></div><div className="chip p-4"><div className="text-xs text-muted-foreground">10-day precipitation vs expected</div><div className="text-xl font-semibold mt-1">{rainDelta == null ? "—" : `${Math.abs(rainDelta / (metric ? 1 : 25.4)).toFixed(1)} ${metric ? "mm" : "in"} ${rainDelta >= 0 ? "above" : "below"} normal`}</div><div className="text-xs text-muted-foreground mt-1">Forecast {(forecastRainMm / (metric ? 1 : 25.4)).toFixed(1)} {metric ? "mm" : "in"} · expected {(normalRainMm! / (metric ? 1 : 25.4)).toFixed(1)} {metric ? "mm" : "in"}</div></div></div> : <p className="text-sm text-muted-foreground mt-3">Loading the ECMWF-centered 10-day forecast…</p>}</section>
      </>}
    </section>
  </PageShell>;
}
