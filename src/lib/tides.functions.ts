import { createServerFn } from "@tanstack/react-start";

export const getTideForecast = createServerFn({ method: "GET" })
  .validator((input: { lat: number; lon: number }) => input)
  .handler(async ({ data }) => {
    const { getNearestTides } = await import("./tides.server");
    return getNearestTides(data.lat, data.lon);
  });
