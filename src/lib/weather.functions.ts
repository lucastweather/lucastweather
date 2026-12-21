import { createServerFn } from "@tanstack/react-start";

export const getEnsembleWeather = createServerFn({ method: "GET" })
  .inputValidator((input: { lat: number; lon: number; days?: number; timezone?: string }) => input)
  .handler(async ({ data }) => {
    const { buildEnsembleForecast } = await import("./models/ensemble.server");
    const { getCookie } = await import("@tanstack/react-start/server");
    const { getPremiumStatus, premiumCookieName } = await import("./premium.server");
    const customerId = getCookie(premiumCookieName());
    let isPremium = false;
    if (customerId && process.env.STRIPE_SECRET_KEY) {
      try {
        isPremium = (await getPremiumStatus(customerId)).premium;
      } catch (error) {
        console.error("Premium status check failed; serving the free forecast horizon.", error);
      }
    }
    const forecast = await buildEnsembleForecast(
      data.lat,
      data.lon,
      Math.min(data.days ?? 16, isPremium ? 16 : 7),
      data.timezone,
      isPremium ? 240 : 60,
    );
    return { ...forecast, isPremium };
  });
