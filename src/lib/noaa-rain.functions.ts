import { createServerFn } from "@tanstack/react-start";

export const getObservedRainfall = createServerFn({ method: "GET" })
  .validator((input: { lat: number; lon: number }) => input)
  .handler(async ({ data }) => {
    const { getNearestStationRainfall } = await import("./noaa-rain.server");
    return getNearestStationRainfall(data.lat, data.lon);
  });
