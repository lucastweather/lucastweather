import { get, put } from "@vercel/blob";
import type { ModelHour } from "./metno.server";

const CACHE_TTL_MS = 9 * 60 * 60 * 1000;
const QUEUE_COOLDOWN_MS = 10 * 60 * 1000;
const RAPID_REFRESH_MS = 70 * 60 * 1000;
const PRECIP_UNIT_SCHEMA_VERSION = 2;
const MODEL_BLEND_VERSION = 2;
const queuedAt = new Map<string, number>();
const rapidQueuedAt = new Map<string, number>();

export type RapidPrecipPoint = { timeMs: number; precip: number; model: string };
export type DownloadedModelForecast = {
  hours: ModelHour[];
  modelSources?: string[];
  rapidUpdatedAt?: number;
  rapidPrecip?: RapidPrecipPoint[];
};

export function modelForecastKey(lat: number, lon: number): string {
  const normalized = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  return Buffer.from(normalized).toString("base64url");
}

export async function getDownloadedModelHours(
  lat: number,
  lon: number,
): Promise<DownloadedModelForecast | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const key = modelForecastKey(lat, lon);
  try {
    const blob = await get(`model-cache/${key}.json`, { access: "public", useCache: false });
    if (!blob || blob.statusCode !== 200) return null;
    const value = (await new Response(blob.stream).json()) as {
      generatedAt?: number;
      precipUnitVersion?: number;
      modelBlendVersion?: number;
      modelSources?: string[];
      hours?: ModelHour[];
      rapidUpdatedAt?: number;
      rapidPrecip?: RapidPrecipPoint[];
    };
    if (
      value.precipUnitVersion !== PRECIP_UNIT_SCHEMA_VERSION ||
      value.modelBlendVersion !== MODEL_BLEND_VERSION ||
      !value.generatedAt ||
      Date.now() - value.generatedAt > CACHE_TTL_MS ||
      !Array.isArray(value.hours) ||
      value.hours.length < 12
    ) {
      return null;
    }
    return {
      hours: value.hours,
      modelSources: Array.isArray(value.modelSources) ? value.modelSources : [],
      rapidUpdatedAt: value.rapidUpdatedAt,
      rapidPrecip: Array.isArray(value.rapidPrecip) ? value.rapidPrecip : [],
    };
  } catch {
    return null;
  }
}

export async function enqueueRapidModelDownload(lat: number, lon: number): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const key = modelForecastKey(lat, lon);
  const now = Date.now();
  if (now - (rapidQueuedAt.get(key) ?? 0) < QUEUE_COOLDOWN_MS) return;
  rapidQueuedAt.set(key, now);
  const roundedLat = Number(lat.toFixed(2));
  const roundedLon = Number(lon.toFixed(2));
  try {
    await put(
      `model-rapid-queue/${key}.json`,
      JSON.stringify({ key, lat: roundedLat, lon: roundedLon, requestedAt: now }),
      {
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
        ttlDays: 2,
      },
    );
  } catch {
    rapidQueuedAt.delete(key);
  }
}

export function rapidForecastIsStale(forecast: DownloadedModelForecast | null): boolean {
  return !forecast?.rapidUpdatedAt || Date.now() - forecast.rapidUpdatedAt > RAPID_REFRESH_MS;
}

export function supportsRapidModelRegion(lat: number, lon: number): boolean {
  return lat >= 24 && lat <= 83 && lon >= -141 && lon <= -48;
}

export async function enqueueModelDownload(lat: number, lon: number): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  const key = modelForecastKey(lat, lon);
  const now = Date.now();
  if (now - (queuedAt.get(key) ?? 0) < QUEUE_COOLDOWN_MS) return;
  queuedAt.set(key, now);
  const roundedLat = Number(lat.toFixed(2));
  const roundedLon = Number(lon.toFixed(2));
  try {
    await put(
      `model-queue/${key}.json`,
      JSON.stringify({ key, lat: roundedLat, lon: roundedLon, requestedAt: Date.now() }),
      {
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
        ttlDays: 3,
      },
    );
  } catch {
    queuedAt.delete(key);
    // Keep the live provider fallback available if queue storage is down.
  }
}
