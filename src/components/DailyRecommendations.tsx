import { Sparkles, Sun, Umbrella, Wind, Snowflake, Trees, Coffee, Bike, Tent, Camera, Waves, BookOpen, Droplets, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { CurrentWeather, DailyForecast } from "@/lib/weather";
import { formatTemperature, formatWind, usePreferences, type UnitSystem } from "@/lib/preferences";

type Recommendation = {
  icon: React.ReactNode;
  title: string;
  detail: string;
  tone: "good" | "warn" | "neutral";
};

/**
 * Generate context-aware daily activity recommendations from the current
 * weather + today's forecast. Pure heuristics, no API call. Returns 4-6
 * suggestions ranked by relevance.
 */
function recommend(current: CurrentWeather, today: DailyForecast | undefined, units: UnitSystem): Recommendation[] {
  const out: Recommendation[] = [];
  const t = current.temperature;
  const wind = current.windSpeed;
  const precip = today?.precipProb ?? 0;
  const code = current.weatherCode;
  const isRain = code >= 51 && code <= 67;
  const isSnow = code >= 71 && code <= 77;
  const isStorm = code >= 95;
  const isClear = code <= 1;
  const sunny = isClear && current.isDay;

  if (isStorm) {
    out.push({
      icon: <BookOpen className="size-4" />,
      title: "Stay in & cozy up",
      detail: "Thunderstorms in the area — perfect day for a book or movie marathon.",
      tone: "warn",
    });
    out.push({
      icon: <Coffee className="size-4" />,
      title: "Coffee shop visit",
      detail: "Drive carefully and post up at a local café until it passes.",
      tone: "neutral",
    });
  } else if (isSnow) {
    out.push({
      icon: <Snowflake className="size-4" />,
      title: "Snow day fun",
      detail: "Build a snowman, go sledding, or hit nearby slopes.",
      tone: "good",
    });
    out.push({
      icon: <Coffee className="size-4" />,
      title: "Hot cocoa weather",
      detail: "Warm drinks, fireplace, and a window seat.",
      tone: "neutral",
    });
  } else if (isRain || precip > 60) {
    out.push({
      icon: <Umbrella className="size-4" />,
      title: "Pack an umbrella",
      detail: "Rain is in the forecast — keep rain gear handy.",
      tone: "warn",
    });
    out.push({
      icon: <BookOpen className="size-4" />,
      title: "Indoor day ideas",
      detail: "Museum, bookstore, or catch up on errands.",
      tone: "neutral",
    });
  } else if (sunny && t >= 70 && t <= 90 && wind < 15) {
    out.push({
      icon: <Sun className="size-4" />,
      title: "Picnic perfect",
      detail: `${formatTemperature(t, units)} & sunny — pack a lunch and head to the park.`,
      tone: "good",
    });
    out.push({
      icon: <Bike className="size-4" />,
      title: "Bike or hike",
      detail: "Ideal conditions for getting outside and moving.",
      tone: "good",
    });
    out.push({
      icon: <Camera className="size-4" />,
      title: "Golden hour shots",
      detail: "Clear skies = great light for photography around sunset.",
      tone: "good",
    });
  } else if (t > 90) {
    out.push({
      icon: <Waves className="size-4" />,
      title: "Cool off at the water",
      detail: `Hot at ${formatTemperature(t, units)} — pool, lake, or AC is your friend.`,
      tone: "warn",
    });
    out.push({
      icon: <Droplets className="size-4" />,
      title: "Hydrate constantly",
      detail: "Carry water and avoid strenuous outdoor activity midday.",
      tone: "warn",
    });
  } else if (t < 32) {
    out.push({
      icon: <Snowflake className="size-4" />,
      title: "Bundle up",
      detail: `Freezing at ${formatTemperature(t, units)} — layers, hat, and gloves.`,
      tone: "warn",
    });
    out.push({
      icon: <Coffee className="size-4" />,
      title: "Warm up indoors",
      detail: "Find a cozy café or curl up with something hot.",
      tone: "neutral",
    });
  } else if (t >= 50 && t < 70) {
    out.push({
      icon: <Trees className="size-4" />,
      title: "Crisp walk weather",
      detail: `Comfortable ${formatTemperature(t, units)} — great for a long stroll outside.`,
      tone: "good",
    });
    out.push({
      icon: <Tent className="size-4" />,
      title: "Outdoor café",
      detail: "Patio dining or al fresco coffee is calling.",
      tone: "good",
    });
  } else {
    out.push({
      icon: <Trees className="size-4" />,
      title: "Get outside",
      detail: "Mild conditions — make the most of it before they change.",
      tone: "good",
    });
  }

  if (wind >= 20) {
    out.push({
      icon: <Wind className="size-4" />,
      title: "Windy — secure loose items",
      detail: `${formatWind(wind, units)} winds — skip the umbrella, watch for debris.`,
      tone: "warn",
    });
  }

  if (current.uvIndex >= 7 && current.isDay) {
    out.push({
      icon: <Sun className="size-4" />,
      title: "Sunscreen required",
      detail: `UV index ${current.uvIndex.toFixed(0)} — high burn risk, reapply every 2 hours.`,
      tone: "warn",
    });
  }

  return out.slice(0, 6);
}


export default function DailyRecommendations({
  current,
  today,
  cityName,
}: {
  current: CurrentWeather;
  today?: DailyForecast;
  cityName: string;
}) {
  const { units } = usePreferences();
  const recs = recommend(current, today, units);
  const [tab, setTab] = useState<"safety" | "activities">("safety");
  const visible = tab === "safety"
    ? recs.filter((recommendation) => recommendation.tone !== "good").concat(recs.filter((recommendation) => recommendation.tone === "good").slice(0, 2))
    : recs.filter((recommendation) => recommendation.tone === "good");
  const [selected, setSelected] = useState(0);
  const active = visible[Math.min(selected, Math.max(visible.length - 1, 0))];

  return (
    <section className="weather-overview panel p-4 sm:p-5">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <div><h2 className="text-xl font-semibold flex items-center gap-2"><Sparkles className="size-5 text-primary" /> Weather recommendations</h2><p className="text-xs text-muted-foreground mt-1">Suggestions for {cityName}, based on today’s forecast</p></div>
        <div className="flex gap-1 rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Recommendation category">
          <button type="button" role="tab" aria-selected={tab === "safety"} onClick={() => { setTab("safety"); setSelected(0); }} className={`rounded-lg px-3 py-2 text-sm ${tab === "safety" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Health and safety</button>
          <button type="button" role="tab" aria-selected={tab === "activities"} onClick={() => { setTab("activities"); setSelected(0); }} className={`rounded-lg px-3 py-2 text-sm ${tab === "activities" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Activities</button>
        </div>
      </div>
      <div className="grid lg:grid-cols-[minmax(230px,0.8fr)_1.8fr] gap-3">
        <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-1">{visible.map((r, i) => <button key={`${r.title}-${i}`} type="button" onClick={() => setSelected(i)} className={`weather-recommendation-row ${i === selected ? "weather-recommendation-active" : ""}`}>
          <span className={`size-9 rounded-full grid place-items-center shrink-0 ${r.tone === "good" ? "bg-success/15 text-success" : r.tone === "warn" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground"}`}>{r.icon}</span><span className="min-w-0 flex-1 text-left text-sm font-semibold">{r.title}</span><span className={`size-2.5 rounded-full shrink-0 ${r.tone === "good" ? "bg-success" : r.tone === "warn" ? "bg-warning" : "bg-primary"}`} />
        </button>)}</div>
        {active ? <article className="weather-recommendation-detail"><div className="flex items-center gap-3"><span className="size-11 rounded-full bg-primary/15 text-primary grid place-items-center">{active.icon}</span><h3 className="text-lg font-semibold">{active.title}</h3></div><div className="border-t border-dashed border-border my-4"/><p className="text-base text-muted-foreground">{active.detail}</p><div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-primary"/>Based on current conditions and today’s forecast</div></article> : <article className="weather-recommendation-detail text-sm text-muted-foreground">No recommendations in this category right now.</article>}
      </div>
    </section>
  );
}
