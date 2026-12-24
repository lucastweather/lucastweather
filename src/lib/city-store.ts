import { useEffect, useState } from "react";
import type { GeoResult } from "./weather";

const KEY = "lucast-city-v1";
const HOME_KEY = "lucast-home-city-v1";

const DEFAULT: GeoResult = {
  id: 5128581,
  name: "New York",
  country: "United States",
  country_code: "US",
  admin1: "NY",
  latitude: 40.7128,
  longitude: -74.006,
  timezone: "America/New_York",
};

let listeners: Array<(c: GeoResult) => void> = [];
let current: GeoResult = DEFAULT;
let hydrated = false;

function hydrateFromStorage() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      current = JSON.parse(raw);
      listeners.forEach((l) => l(current));
    }
  } catch {
    // ignore
  }
}

export function getCity() {
  return current;
}

export function setCity(c: GeoResult) {
  current = c;
  hydrated = true;
  if (typeof window !== "undefined") {
    localStorage.setItem(KEY, JSON.stringify(c));
  }
  listeners.forEach((l) => l(c));
}

export function useCity(): [GeoResult, (c: GeoResult) => void] {
  // Always start with DEFAULT to match SSR; hydrate from localStorage after mount.
  const [city, setLocal] = useState<GeoResult>(DEFAULT);
  useEffect(() => {
    const l = (c: GeoResult) => setLocal(c);
    listeners.push(l);
    hydrateFromStorage();
    if (current !== DEFAULT) setLocal(current);
    return () => {
      listeners = listeners.filter((x) => x !== l);
    };
  }, []);
  return [city, setCity];
}

export function getHomeCity(): GeoResult | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(HOME_KEY);
    return raw ? JSON.parse(raw) as GeoResult : null;
  } catch {
    return null;
  }
}

export function setHomeCity(city: GeoResult) {
  if (typeof window !== "undefined") localStorage.setItem(HOME_KEY, JSON.stringify(city));
  homeListeners.forEach((listener) => listener(city));
}

const homeListeners: Array<(city: GeoResult | null) => void> = [];

export function useHomeCity(): [GeoResult | null, (city: GeoResult | null) => void] {
  const [home, setHome] = useState<GeoResult | null>(null);
  useEffect(() => {
    const listener = (city: GeoResult | null) => setHome(city);
    homeListeners.push(listener);
    setHome(getHomeCity());
    return () => {
      const index = homeListeners.indexOf(listener);
      if (index >= 0) homeListeners.splice(index, 1);
    };
  }, []);
  return [home, (city) => {
    if (city) setHomeCity(city);
    else {
      if (typeof window !== "undefined") localStorage.removeItem(HOME_KEY);
      homeListeners.forEach((listener) => listener(null));
    }
  }];
}
