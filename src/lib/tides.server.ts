type Station = { id: string; name: string; lat: number; lng: number };
export type TideEvent = { time: string; height: number; type: "High" | "Low" };
export type TideForecast = { station: string; distanceKm: number; events: TideEvent[] } | null;

let stationsCache: { expires: number; stations: Station[] } | null = null;
const rad = (x: number) => x * Math.PI / 180;
function distanceKm(a: number, b: number, c: number, d: number) {
  const x = rad(c - a), y = rad(d - b);
  const z = Math.sin(x / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(y / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(z));
}

export async function getNearestTides(lat: number, lon: number): Promise<TideForecast> {
  try {
    if (!stationsCache || stationsCache.expires < Date.now()) {
      const response = await fetch("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions&units=metric");
      if (!response.ok) return null;
      const json = await response.json() as { stations?: Array<{ id: string; name: string; lat: number; lng: number }> };
      stationsCache = { expires: Date.now() + 24 * 60 * 60 * 1000, stations: json.stations ?? [] };
    }
    const station = stationsCache.stations
      .map((item) => ({ item, km: distanceKm(lat, lon, item.lat, item.lng) }))
      .filter(({ item, km }) => item.id && Number.isFinite(km) && km <= 250)
      .sort((a, b) => a.km - b.km)[0];
    if (!station) return null;
    const now = new Date();
    const end = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const date = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
    const url = new URL("https://api.tidesandcurrents.noaa.gov/api/prod/datagetter");
    url.search = new URLSearchParams({ product: "predictions", application: "LucastWeather", begin_date: date(now), end_date: date(end), datum: "MLLW", station: station.item.id, time_zone: "lst_ldt", units: "metric", interval: "hilo", format: "json" }).toString();
    const response = await fetch(url);
    if (!response.ok) return null;
    const json = await response.json() as { predictions?: Array<{ t: string; v: string; type: "H" | "L" }> };
    return {
      station: station.item.name,
      distanceKm: Math.round(station.km),
      events: (json.predictions ?? []).map((event) => ({ time: event.t, height: Number(event.v), type: event.type === "H" ? "High" : "Low" })),
    };
  } catch {
    return null;
  }
}
