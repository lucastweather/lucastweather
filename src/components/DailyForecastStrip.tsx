import { CalendarDays } from "lucide-react";
import WeatherIcon from "@/components/WeatherIcon";
import type { DailyForecast } from "@/lib/weather";
import { formatTemperature, formatPrecipitation, usePreferences } from "@/lib/preferences";

export default function DailyForecastStrip({ days, loading }: { days: DailyForecast[]; loading: boolean }) {
  const { units } = usePreferences();
  return <section className="weather-overview panel p-4 sm:p-5">
    <div className="flex items-center gap-2 mb-3"><span className="icon-tile"><CalendarDays className="size-4" /></span><h2 className="text-base font-semibold">10-day forecast</h2><span className="text-xs text-muted-foreground ml-auto">ECMWF ensemble</span></div>
    <div className="flex gap-2 overflow-x-auto pb-2 snap-x">
      {days.slice(0, 10).map((day, index) => {
        const d = new Date(`${day.date}T12:00:00`);
        const label = index === 0 ? "Today" : new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(d);
        const precip = day.precipSum > 0.005;
        return <article className={`weather-day snap-start ${index === 0 ? "weather-day-today" : ""}`} key={day.date}>
          <div className="text-sm font-semibold">{label}</div><div className="text-[11px] text-muted-foreground">{d.toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}</div>
          <WeatherIcon code={day.weatherCode} className="size-9 my-2" />
          <div className="text-sm font-semibold">{formatTemperature(day.tMax, units)}</div><div className="text-xs text-muted-foreground">{formatTemperature(day.tMin, units)}</div>
          <div className="mt-2 min-h-7 text-[10px] text-sky-500 leading-tight">{precip ? `Rain ${formatPrecipitation(day.precipSum, units)}` : day.snowSum > 0.05 ? `Snow ${formatPrecipitation(day.snowSum, units)}` : "Dry"}</div>
        </article>;
      })}
      {loading && <div className="weather-day text-sm text-muted-foreground">Loading forecast…</div>}
    </div>
  </section>;
}
