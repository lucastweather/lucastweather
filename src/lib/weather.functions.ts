import { createServerFn } from "@tanstack/react-start";

export const getEnsembleWeather = createServerFn({ method: "GET" })
  .validator((input: { lat: number; lon: number; days?: number; timezone?: string; accessToken?: string }) => input)
  .handler(async ({ data }) => {
    const { buildEnsembleForecast } = await import("./models/ensemble.server");
    const { getPremiumStatus } = await import("./premium.server");
    let isPremium = false;
    if (data.accessToken && process.env.STRIPE_SECRET_KEY) {
      try {
        isPremium = (await getPremiumStatus(data.accessToken)).premium;
      } catch (error) {
        console.error("Premium status check failed; serving the free forecast horizon.", error);
      }
    }
    const forecast = await buildEnsembleForecast(
      data.lat,
      data.lon,
      Math.min(data.days ?? 16, isPremium ? 16 : 10),
      data.timezone,
      isPremium ? 240 : 60,
    );
    return { ...forecast, isPremium };
  });
