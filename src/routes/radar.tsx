import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Zap } from "lucide-react";
import PageShell from "@/components/PageShell";
import RadarMap from "@/components/RadarMap";
import { useCity } from "@/lib/city-store";

export const Route = createFileRoute("/radar")({
  head: () => ({
    meta: [
      { title: "Radar & Maps — Lucast Weather" },
      {
        name: "description",
        content:
          "Live AI-blended radar with past + 30-min nowcast forecast, lightning, satellite, and precipitation maps powered by RainViewer.",
      },
    ],
    links: [{ rel: "canonical", href: "https://lucastweather.vercel.app/radar" }],
  }),
  component: RadarPage,
});

const layers = [
  { id: "radar", label: "Radar", emoji: "📡" },
  { id: "satellite", label: "Satellite", emoji: "🛰️" },
  { id: "temp", label: "Temperature", emoji: "🌡️" },
  { id: "wind", label: "Wind", emoji: "🌬️" },
  { id: "precip", label: "Precipitation", emoji: "🌧️" },
  { id: "clouds", label: "Cloud Cover", emoji: "☁️" },
  { id: "lightning", label: "Lightning", emoji: "⚡" },
] as const;

function RadarPage() {
  const [city] = useCity();
  const [layer, setLayer] = useState<(typeof layers)[number]["id"]>("radar");
  const layerSource =
    layer === "radar"
      ? "RainViewer radar composite"
      : layer === "precip"
        ? "NOAA MRMS precipitation"
        : layer === "satellite" || layer === "clouds"
          ? "NOAA nowCOAST satellite"
          : layer === "temp"
            ? "WeatherAPI global temperature tiles"
            : layer === "wind"
              ? "WeatherAPI global wind tiles"
              : "Blitzortung.org live lightning map";

  return (
    <PageShell>
      <section className="panel p-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <div>
            <h1 className="text-2xl font-semibold">Radar & Nowcast</h1>
            <p className="text-sm text-muted-foreground">
              Live RainViewer composite over OpenStreetMap, centered on {city.name}
              {city.admin1 ? `, ${city.admin1}` : ""}
            </p>
          </div>
          <div className="flex gap-1 flex-wrap">
            {layers.map((l) => {
              return (
                <button
                  key={l.id}
                  onClick={() => {
                    setLayer(l.id);
                  }}
                  className={`px-3 py-1.5 rounded-md text-sm flex items-center gap-1.5 ${
                    layer === l.id
                      ? "bg-primary/20 text-primary border border-primary/30"
                      : "chip text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{l.emoji}</span>
                  {l.label}
                </button>
              );
            })}
          </div>
        </div>

        <RadarMap
          key={`${city.id}`}
          lat={city.latitude}
          lon={city.longitude}
          showForecast={true}
          layer={layer}
        />

        {layer === "lightning" && (
          <div className="mt-4 panel p-4 flex items-center gap-3 border-warning/30">
            <Zap className="size-5 text-warning drop-shadow-[0_0_8px_rgba(250,204,21,0.9)] animate-pulse" />
            <div className="text-sm">
              <div className="font-semibold">Global Lightning Map</div>
              <div className="text-muted-foreground text-xs">
                Community lightning detections near {city.name}; coverage varies and this
                map is not intended for safety decisions.
              </div>
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground mt-3">
          Layer: <span className="font-mono text-primary">{layer}</span> · Source:{" "}
          <span className="font-mono">{layerSource}</span> · Live map tiles refresh from
          their source service.
        </p>
      </section>

      <section className="grid sm:grid-cols-3 gap-4">
        {[
          { t: "Storm Tracker", d: "Auto-detect mesoscale convective systems near you." },
          { t: "Lightning Strikes", d: "Community lightning detections shown on a global live map." },
          { t: "Hurricane Paths", d: "NHC cone of uncertainty + ensemble model spaghetti." },
        ].map((c) => (
          <div key={c.t} className="panel p-5">
            <div className="text-base font-semibold">{c.t}</div>
            <div className="text-sm text-muted-foreground mt-1">{c.d}</div>
          </div>
        ))}
      </section>
    </PageShell>
  );
}
