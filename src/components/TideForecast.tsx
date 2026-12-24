import { useEffect, useState } from "react";
import { Waves } from "lucide-react";
import { getTideForecast } from "@/lib/tides.functions";
import type { TideForecast as TideData } from "@/lib/tides.server";
import { usePreferences } from "@/lib/preferences";

export default function TideForecast({ lat, lon }: { lat: number; lon: number }) {
  const [data, setData] = useState<TideData>();
  const { units } = usePreferences();
  useEffect(() => {
    let active = true;
    setData(undefined);
    getTideForecast({ data: { lat, lon } }).then((result) => { if (active) setData(result ?? null); });
    return () => { active = false; };
  }, [lat, lon]);

  return <section className="panel p-6">
    <h2 className="text-lg font-semibold mb-4 flex items-center gap-2"><span className="icon-tile"><Waves className="size-4" /></span>Tide forecast</h2>
    {data === undefined ? <p className="text-sm text-muted-foreground">Finding the nearest NOAA tide station…</p> : data === null ?
      <p className="text-sm text-muted-foreground">No NOAA tide prediction station found within 250 km of this location.</p> : <>
        <p className="text-sm text-muted-foreground">{data.station} · {data.distanceKm} km away · NOAA predictions</p>
        {data.events.length ? <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">{data.events.map((event) => <div key={`${event.time}-${event.type}`} className="chip p-3">
          <div className="text-xs text-muted-foreground">{event.type} tide</div><div className="font-semibold">{(event.height * (units === "imperial" ? 3.28084 : 1)).toFixed(2)} {units === "imperial" ? "ft" : "m"}</div><div className="text-xs text-muted-foreground" title="Local time at the station">{event.time} station local</div>
        </div>)}</div> : <p className="mt-3 text-sm text-muted-foreground">No tide events returned for the next 24 hours.</p>}
      </>}
  </section>;
}
