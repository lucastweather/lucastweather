import { Cloud, CloudRain, Droplets, Eye, Gauge, Snowflake, Sun, Thermometer, Wind, Compass, ExternalLink } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { CurrentWeather, DailyForecast } from "@/lib/weather";
import { formatPrecipitation, formatPressure, formatTemperature, formatWind, usePreferences } from "@/lib/preferences";

export default function WeatherDetailsGrid({ current, today }: { current: CurrentWeather | null; today?: DailyForecast }) {
  const { units } = usePreferences();
  const dir = current ? ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(current.windDirection / 45) % 8] : "—";
  const items = [
    { icon: Thermometer, label: "Feels like", value: current ? formatTemperature(current.apparent, units) : "—", note: "Feels-like temperature" },
    { icon: Cloud, label: "Cloud cover", value: current ? `${Math.round(current.cloudCover)}%` : "—", note: "Current sky cover", bar: current?.cloudCover },
    { icon: CloudRain, label: "Precipitation", value: today ? formatPrecipitation(today.precipSum, units) : "—", note: "Rain forecast today" },
    { icon: Wind, label: "Wind", value: current ? formatWind(current.windSpeed, units) : "—", note: current ? `Gusts ${formatWind(current.windGust, units)}` : "Forecast wind" },
    { icon: Compass, label: "Wind direction", value: current ? `${dir} · ${Math.round(current.windDirection)}°` : "—", note: "Direction wind comes from" },
    { icon: Droplets, label: "Humidity", value: current ? `${Math.round(current.humidity)}%` : "—", note: "Relative humidity", bar: current?.humidity },
    { icon: Gauge, label: "Pressure", value: current ? formatPressure(current.pressure, units) : "—", note: "Sea-level pressure" },
    { icon: Sun, label: "UV index", value: current ? current.uvIndex.toFixed(0) : "—", note: current?.isDay ? "Current ultraviolet level" : "Sun is below the horizon" },
    { icon: Snowflake, label: "Snow forecast", value: today ? today.snowSum > 0.05 ? formatPrecipitation(today.snowSum, units) : "None expected" : "—", note: "Estimated with a 10:1 snow-to-liquid ratio" },
    { icon: Eye, label: "Visibility", value: "Unavailable", note: "No visibility field in current model feed" },
  ];
  return <section className="weather-overview">
    <div className="flex items-end justify-between gap-3 mb-3"><div><h2 className="text-xl font-semibold">Weather details</h2><p className="text-xs text-muted-foreground mt-1">Current conditions and today’s forecast</p></div><Link to="/alerts" className="text-xs text-primary hover:underline inline-flex items-center gap-1">Weather alerts <ExternalLink className="size-3"/></Link></div>
    <div className="weather-detail-grid">{items.map(({ icon: Icon, label, value, note, bar }) => <article className="weather-detail-card" key={label}><div className="text-sm text-muted-foreground flex items-center gap-2"><span className="size-7 rounded-full bg-primary/10 text-primary grid place-items-center"><Icon className="size-3.5"/></span>{label}</div><div className="text-2xl font-semibold tracking-tight mt-3">{value}</div>{bar != null && <div className="h-1.5 rounded-full bg-muted mt-3 overflow-hidden"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, Math.min(100, bar))}%` }}/></div>}<p className="text-[11px] leading-snug text-muted-foreground mt-2">{note}</p></article>)}</div>
  </section>;
}
