import type { AirQuality } from "./airquality";

/**
 * Air quality data is intentionally unavailable until a direct, supported
 * provider is configured. Forecasts never fall back to Open-Meteo.
 */
export async function buildBlendedAirQuality(
  _lat: number,
  _lon: number,
): Promise<AirQuality | null> {
  return null;
}
