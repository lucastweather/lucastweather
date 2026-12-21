// Weather and geocoding helpers for downloadable ECMWF IFS/AIFS and NOAA GFS
// forecasts, with NOAA/ECCC rapid-refresh guidance for MinuteCast.

export type GeoResult = {
  id: number;
  name: string;
  country: string;
  country_code: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone: string;
};

export type CurrentWeather = {
  temperature: number;
  apparent: number;
  humidity: number;
  pressure: number;
  windSpeed: number;
  windGust: number;
  windDirection: number;
  dewPoint: number;
  uvIndex: number;
  cloudCover: number;
  isDay: boolean;
  weatherCode: number;
};

export type DailyForecast = {
  date: string;
  weatherCode: number;
  tMax: number;
  tMin: number;
  precipSum: number;
  precipProb: number;
  sunrise?: string;
  sunset?: string;
};

export type HourlyPoint = {
  time: string;
  temp: number;
  precipProb: number;
  precip: number;
  weatherCode: number;
  windSpeed: number;
  windGust: number;
  apparent: number;
  humidity: number;
  dewPoint: number;
  pressure: number;
  uvIndex: number;
  isDay: boolean;
  cloudCover: number;
};

export type MinutelyPoint = { time: string; precip: number; precipProb: number };

const GEO = "https://photon.komoot.io/api/";
export const RAIN_WEATHER_CODES = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99];

export function isRainWeatherCode(code: number): boolean {
  return RAIN_WEATHER_CODES.includes(code);
}

export function rainCodeFromIntensity(intensity: number): number {
  if (intensity >= 0.65) return 65;
  if (intensity >= 0.25) return 63;
  return 61;
}

export function dryWeatherCodeFromCloud(cloudCover: number): number {
  if (cloudCover >= 88) return 3;
  if (cloudCover >= 45) return 2;
  if (cloudCover >= 20) return 1;
  return 0;
}

export function syncCurrentWeather(
  current: CurrentWeather,
  radar: { intensity: number; hasRain: boolean; checked?: boolean },
  satelliteCloudCover: number | null,
): CurrentWeather {
  if (radar.hasRain) {
    return {
      ...current,
      weatherCode: rainCodeFromIntensity(radar.intensity),
      cloudCover: 100,
    };
  }

  const cloudCover = satelliteCloudCover ?? current.cloudCover;
  if (radar.checked && isRainWeatherCode(current.weatherCode)) {
    return {
      ...current,
      weatherCode: dryWeatherCodeFromCloud(cloudCover),
      cloudCover,
    };
  }

  return {
    ...current,
    cloudCover,
  };
}

export async function geocode(query: string): Promise<GeoResult[]> {
  const params = new URLSearchParams({ q: query, limit: "8", lang: "en" });
  const res = await fetch(`${GEO}?${params}`, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`City search failed (${res.status}).`);
  const data = (await res.json()) as { features?: PhotonFeature[] };
  return (data.features ?? []).flatMap((feature, index) => {
    const [longitude, latitude] = feature.geometry?.coordinates ?? [];
    const place = feature.properties;
    if (!place?.name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    return [{
      id: place.osm_id ?? index,
      name: place.name,
      country: place.country ?? "",
      country_code: (place.countrycode ?? "").toUpperCase(),
      admin1: place.state,
      latitude,
      longitude,
      timezone: "auto",
    }];
  });
}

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

export async function reverseGeocode(latitude: number, longitude: number): Promise<GeoResult | null> {
  const params = new URLSearchParams({ lat: String(latitude), lon: String(longitude), lang: "en" });
  const res = await fetch(`https://photon.komoot.io/reverse?${params}`, {
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const place = data.features?.[0]?.properties;
  if (!place?.name) return null;
  return {
    id: place.osm_id ?? Math.floor(Math.random() * 1e9),
    name: place.name,
    country: place.country ?? "",
    country_code: (place.countrycode ?? "").toUpperCase(),
    admin1: place.state,
    latitude,
    longitude,
    timezone: "auto",
  };
}

export async function fetchWeather(
  lat: number,
  lon: number,
  forecastDays = 16,
  timezone?: string,
) {
  const { getEnsembleWeather } = await import("./weather.functions");
  let accessToken: string | undefined;
  if (typeof window !== "undefined") {
    try {
      const { getPremiumAuthClient } = await import("./premium-auth");
      accessToken = (await getPremiumAuthClient().auth.getSession()).data.session?.access_token;
    } catch {
      // Weather remains available without Premium sign-in being configured.
    }
  }
  const d = await getEnsembleWeather({
    data: { lat, lon, days: Math.max(1, Math.min(16, forecastDays)), timezone, accessToken },
  });

  return {
    current: d.current as CurrentWeather,
    daily: d.daily as DailyForecast[],
    hourly: d.hourly as HourlyPoint[],
    minutely: d.minutely as MinutelyPoint[],
    utcOffsetSeconds: d.utcOffsetSeconds,
    isPremium: d.isPremium,
  };
}


export function weatherIcon(code: number, isDay = true, cloudCover = 0): string {
  if (code === 0) return isDay ? "☀️" : "🌙";
  if (code === 1) return isDay ? "🌤️" : "🌙";
  if (code === 2) return isDay ? "⛅" : "☁️";
  if (code === 3) return "☁️";
  if ([45, 48].includes(code)) return "🌫️";
  if ([51, 53, 55, 56, 57].includes(code)) return "🌦️";
  if ([61, 63, 80, 81].includes(code)) return "🌧️";
  if ([65, 82].includes(code)) return "⛈️";
  if ([66, 67].includes(code)) return "🌧️";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "❄️";
  if ([95, 96, 99].includes(code)) return "⛈️";
  if (cloudCover > 70) return "☁️";
  return isDay ? "⛅" : "☁️";
}

/**
 * Build a short human-readable narrative for a daily forecast row. Combines
 * conditions, temperature spread, and precipitation outlook into one sentence
 * the way a TV meteorologist would phrase it.
 */
export function forecastNarrative(
  d: DailyForecast,
  override?: { code?: number; cloudCover?: number },
  units: "imperial" | "metric" = "imperial",
): string {
  const code = override?.code ?? d.weatherCode;
  const cloud = override?.cloudCover ?? 0;
  const cond = weatherLabel(code, cloud, true).toLowerCase();
  const convertTemp = (value: number) => units === "metric" ? (value - 32) * (5 / 9) : value;
  const highF = Math.round(d.tMax);
  const lowF = Math.round(d.tMin);
  const high = Math.round(convertTemp(d.tMax));
  const low = Math.round(convertTemp(d.tMin));
  const precipAmount = units === "metric"
    ? `${(d.precipSum * 25.4).toFixed(1)} mm`
    : `${d.precipSum.toFixed(2)} in`;
  let precip = "";
  if (d.precipSum >= 0.5) {
    precip = ` Heavy rainfall expected (${precipAmount} total).`;
  } else if (d.precipSum >= 0.1) {
    precip = ` Periods of rain likely (${precipAmount}).`;
  } else if ((d.precipProb ?? 0) >= 40) {
    precip = ` Scattered showers possible.`;
  } else if (isRainWeatherCode(code)) {
    precip = ` Rain is possible during the day.`;
  } else if ((d.precipProb ?? 0) >= 15) {
    precip = ` Slight chance of a passing shower.`;
  } else {
    precip = ` Dry conditions throughout the day.`;
  }
  let temp = "";
  if (highF - lowF >= 25) temp = " Big diurnal swing — bundle up after sunset.";
  else if (highF >= 90) temp = " Hot and uncomfortable; stay hydrated.";
  else if (highF <= 35) temp = " Bitterly cold; dress in layers.";
  else if (highF <= 50) temp = " Crisp and cool throughout the day.";
  else temp = " Comfortable temperatures.";
  const temperatureUnit = units === "metric" ? "°C" : "°F";
  return `Expect ${cond} with a high near ${high}${temperatureUnit} and a low around ${low}${temperatureUnit}.${precip}${temp}`;
}

export function weatherLabel(code: number, cloudCover = 0, isDay = true): string {
  const map: Record<number, string> = {
    0: isDay ? "Sunny" : "Clear",
    1: isDay ? "Mostly sunny" : "Mostly clear",
    2: cloudCover > 65 ? "Mostly cloudy" : isDay ? "Partly sunny" : "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Freezing fog",
    51: "Light drizzle",
    53: "Drizzle",
    55: "Heavy drizzle",
    56: "Light freezing drizzle",
    57: "Freezing drizzle",
    61: "Light rain",
    63: "Rain",
    65: "Heavy rain",
    66: "Freezing rain",
    67: "Heavy freezing rain",
    71: "Light snow",
    73: "Snow",
    75: "Heavy snow",
    77: "Snow grains",
    80: "Light showers",
    81: "Showers",
    82: "Violent showers",
    85: "Snow showers",
    86: "Heavy snow showers",
    95: "Thunderstorms",
    96: "Thunderstorms with hail",
    99: "Severe thunderstorms",
  };
  return map[code] ?? "—";
}

export type Earthquake = {
  id: string;
  mag: number;
  place: string;
  time: number;
  url: string;
  coords: [number, number, number];
};

type UsgsFeature = {
  id: string;
  properties: {
    mag?: number;
    place?: string;
    time: number;
    url: string;
  };
  geometry: { coordinates: [number, number, number] };
};

export async function fetchEarthquakes(): Promise<Earthquake[]> {
  const res = await fetch(
    "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",
  );
  if (!res.ok) return [];
  const data = await res.json();
  return ((data.features ?? []) as UsgsFeature[])
    .map((f) => ({
      id: f.id,
      mag: f.properties.mag ?? 0,
      place: f.properties.place ?? "Unknown",
      time: f.properties.time,
      url: f.properties.url,
      coords: f.geometry.coordinates as [number, number, number],
    }))
    .sort((a, b) => b.time - a.time);
}

// ---------------------------------------------------------------------------
// Lucast hyperlocal post-processing
//
// Model output is never shown raw. The nearest NOAA surface station is treated
// as ground truth for current conditions, and the resulting observation minus
// model bias is propagated forward through the short-range hours with a
// decaying weight (the same approach our AI ensemble uses to downscale coarse
// model grids to a specific point).
// ---------------------------------------------------------------------------

import type { StationObservation } from "./noaa-station";

/** Replaces modelled current conditions with live NOAA station observations. */
export function applyStationObservation(
  current: CurrentWeather,
  obs: StationObservation | null,
): CurrentWeather {
  if (!obs) return current;
  const cloudCover = obs.cloudCover ?? current.cloudCover;
  return {
    ...current,
    temperature: obs.temperature ?? current.temperature,
    apparent: obs.apparent ?? current.apparent,
    humidity: obs.humidity !== null ? Math.round(obs.humidity) : current.humidity,
    pressure: obs.pressure ?? current.pressure,
    windSpeed: obs.windSpeed ?? current.windSpeed,
    windGust: obs.windGust ?? obs.windSpeed ?? current.windGust,
    windDirection:
      obs.windDirection !== null ? Math.round(obs.windDirection) : current.windDirection,
    dewPoint: obs.dewPoint ?? current.dewPoint,
    cloudCover,
    weatherCode: obs.weatherCode ?? current.weatherCode,
  };
}

/**
 * Bias-corrects the hourly model trace so it starts from what the station is
 * actually reporting, blending back to raw model guidance over ~6 hours.
 */
export function biasCorrectHourly(
  hourly: HourlyPoint[],
  observed: CurrentWeather,
  modelled: CurrentWeather,
  utcOffsetSeconds: number,
  decayHours = 6,
): HourlyPoint[] {
  if (hourly.length === 0) return hourly;
  const dT = observed.temperature - modelled.temperature;
  const dApparent = observed.apparent - modelled.apparent;
  const dDew = observed.dewPoint - modelled.dewPoint;
  const dHum = observed.humidity - modelled.humidity;
  const dWind = observed.windSpeed - modelled.windSpeed;
  if (
    [dT, dApparent, dDew, dHum, dWind].every((d) => Math.abs(d) < 0.05)
  ) {
    return hourly;
  }

  const nowMs = Date.now() + utcOffsetSeconds * 1000;
  return hourly.map((h) => {
    const hMs = Date.parse(`${h.time}Z`);
    const hoursAhead = (hMs - nowMs) / 3_600_000;
    if (!Number.isFinite(hoursAhead) || hoursAhead < -1) return h;
    const w = Math.max(0, 1 - Math.max(0, hoursAhead) / decayHours);
    if (w <= 0) return h;
    return {
      ...h,
      temp: h.temp + dT * w,
      apparent: h.apparent + dApparent * w,
      dewPoint: h.dewPoint + dDew * w,
      humidity: Math.max(0, Math.min(100, h.humidity + dHum * w)),
      windSpeed: Math.max(0, h.windSpeed + dWind * w),
      windGust: Math.max(0, h.windGust + dWind * w),
    };
  });
}
