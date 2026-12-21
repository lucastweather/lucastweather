import { createServerFn } from "@tanstack/react-start";
import type { GeoResult } from "./weather";

type PhotonFeature = {
  properties?: {
    name?: string;
    country?: string;
    countrycode?: string;
    state?: string;
    osm_id?: number;
  };
  geometry?: { coordinates?: [number, number] };
};

function toGeoResult(feature: PhotonFeature, index = 0): GeoResult | null {
  const [longitude, latitude] = feature.geometry?.coordinates ?? [];
  const place = feature.properties;
  if (!place?.name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    id: place.osm_id ?? index,
    name: place.name,
    country: place.country ?? "",
    country_code: (place.countrycode ?? "").toUpperCase(),
    admin1: place.state,
    latitude,
    longitude,
    timezone: "auto",
  };
}

async function photon(url: URL): Promise<PhotonFeature[]> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "LucastWeather/1.0 (city search)" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Geocoding service returned ${response.status}.`);
  const payload = (await response.json()) as { features?: PhotonFeature[] };
  return payload.features ?? [];
}

export const searchCities = createServerFn({ method: "GET" })
  .validator((input: { query: string }) => input)
  .handler(async ({ data }): Promise<GeoResult[]> => {
    const query = data.query.trim().slice(0, 120);
    if (query.length < 2) return [];
    const url = new URL("https://photon.komoot.io/api/");
    url.search = new URLSearchParams({ q: query, limit: "8", lang: "en" }).toString();
    const features = await photon(url);
    return features.flatMap((feature, index) => {
      const result = toGeoResult(feature, index);
      return result ? [result] : [];
    });
  });

export const reverseLookupCity = createServerFn({ method: "GET" })
  .validator((input: { latitude: number; longitude: number }) => input)
  .handler(async ({ data }): Promise<GeoResult | null> => {
    if (!Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return null;
    const url = new URL("https://photon.komoot.io/reverse");
    url.search = new URLSearchParams({ lat: String(data.latitude), lon: String(data.longitude), lang: "en" }).toString();
    const features = await photon(url);
    return features.length ? toGeoResult(features[0]!) : null;
  });
