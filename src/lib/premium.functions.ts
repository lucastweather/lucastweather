import { createServerFn } from "@tanstack/react-start";

export const authenticatePremiumAccount = createServerFn({ method: "POST" })
  .validator((input: { mode: "signin" | "signup"; email: string; password: string }) => input)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { authenticatePremiumAccount } = await import("./premium.server");
    return authenticatePremiumAccount(data, new URL(getRequest().url).origin);
  });

export const createPremiumCheckout = createServerFn({ method: "POST" })
  .validator((input: { accessToken: string }) => input)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { createPremiumCheckout } = await import("./premium.server");
    return createPremiumCheckout(data.accessToken, new URL(getRequest().url).origin);
  });

export const activatePremium = createServerFn({ method: "POST" })
  .validator((input: { sessionId: string; accessToken: string }) => input)
  .handler(async ({ data }) => {
    const { activatePremiumSession } = await import("./premium.server");
    return activatePremiumSession(data.sessionId, data.accessToken);
  });

export const checkPremium = createServerFn({ method: "POST" })
  .validator((input: { accessToken: string }) => input)
  .handler(async ({ data }) => {
    const { getPremiumStatus } = await import("./premium.server");
    return getPremiumStatus(data.accessToken);
  });

export const createPremiumPortal = createServerFn({ method: "POST" })
  .validator((input: { accessToken: string }) => input)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { createPremiumPortal } = await import("./premium.server");
    return createPremiumPortal(data.accessToken, new URL(getRequest().url).origin);
  });
