import { useSyncExternalStore } from "react";

export type ThemeMode = "light" | "dark";
export type UnitSystem = "imperial" | "metric";

export type Preferences = {
  theme: ThemeMode;
  units: UnitSystem;
};

const STORAGE_KEY = "lucast-weather-preferences";
const DEFAULT_PREFERENCES: Preferences = { theme: "light", units: "imperial" };
let preferences = DEFAULT_PREFERENCES;
let initialized = false;
const listeners = new Set<() => void>();

function initialize() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<Preferences> | null;
    if (stored) {
      preferences = {
        theme: stored.theme === "dark" ? "dark" : "light",
        units: stored.units === "metric" ? "metric" : "imperial",
      };
    }
  } catch {
    preferences = DEFAULT_PREFERENCES;
  }
}

function getSnapshot() {
  initialize();
  return preferences;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      initialized = false;
      initialize();
      listeners.forEach((notify) => notify());
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }
  return () => listeners.delete(listener);
}

export function updatePreferences(update: Partial<Preferences>) {
  initialize();
  preferences = { ...preferences, ...update };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Preferences still work for this session when storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export function usePreferences() {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_PREFERENCES);
}

export function toDisplayTemperature(valueF: number, units: UnitSystem) {
  return units === "metric" ? (valueF - 32) * (5 / 9) : valueF;
}

export function formatTemperature(valueF: number, units: UnitSystem) {
  return `${Math.round(toDisplayTemperature(valueF, units))}°${units === "metric" ? "C" : "F"}`;
}

export function formatWind(valueMph: number, units: UnitSystem) {
  const speed = units === "metric" ? valueMph * 1.60934 : valueMph;
  return `${Math.round(speed)} ${units === "metric" ? "km/h" : "mph"}`;
}

export function formatPrecipitation(valueInches: number, units: UnitSystem, digits = 2) {
  if (units === "metric") return `${(valueInches * 25.4).toFixed(digits === 2 ? 1 : 2)} mm`;
  return `${valueInches.toFixed(digits)} in`;
}

export function formatPressure(valueInHg: number, units: UnitSystem) {
  return units === "metric"
    ? `${Math.round(valueInHg * 33.8639)} hPa`
    : `${valueInHg.toFixed(2)} inHg`;
}

export function formatDistance(valueMiles: number, units: UnitSystem, digits = 0) {
  const distance = units === "metric" ? valueMiles * 1.60934 : valueMiles;
  return `${distance.toFixed(digits)} ${units === "metric" ? "km" : "mi"}`;
}
