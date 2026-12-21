import { createServerFn } from "@tanstack/react-start";

export const createPremiumCheckout = createServerFn({ method: "POST" }).handler(async () => {
  const { getRequest } = await import("@tanstack/react-start/server");
  const Stripe = (await import("stripe")).default;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Premium checkout is not configured yet.");
  const stripe = new Stripe(key);
  const origin = new URL(getRequest().url).origin;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{
      price_data: {
        currency: "usd",
        unit_amount: 300,
        recurring: { interval: "month" },
        product_data: {
          name: "Lucast Weather Premium",
          description: "16-day forecasts and MinuteCast up to four hours.",
        },
      },
      quantity: 1,
    }],
    metadata: { plan: "premium" },
    subscription_data: { metadata: { plan: "premium" } },
    success_url: `${origin}/premium?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/premium?status=cancelled`,
    allow_promotion_codes: true,
  });
  return { url: session.url };
});

export const activatePremium = createServerFn({ method: "POST" })
  .validator((input: { sessionId: string }) => input)
  .handler(async ({ data }) => {
    const { setCookie } = await import("@tanstack/react-start/server");
    const { activatePremiumSession, premiumCookieName } = await import("./premium.server");
    const result = await activatePremiumSession(data.sessionId);
    setCookie(premiumCookieName(), result.customerId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return { premium: true, endsAt: result.endsAt };
  });

export const checkPremium = createServerFn({ method: "GET" }).handler(async () => {
  const { getCookie, deleteCookie } = await import("@tanstack/react-start/server");
  const { getPremiumStatus, premiumCookieName } = await import("./premium.server");
  const customerId = getCookie(premiumCookieName());
  if (!customerId) return { premium: false, endsAt: null };
  if (!process.env.STRIPE_SECRET_KEY) return { premium: false, endsAt: null };
  const result = await getPremiumStatus(customerId);
  if (!result.premium) deleteCookie(premiumCookieName(), { path: "/" });
  return { premium: result.premium, endsAt: result.endsAt };
});

export const createPremiumPortal = createServerFn({ method: "POST" }).handler(async () => {
  const { getCookie, getRequest, setResponseStatus } = await import("@tanstack/react-start/server");
  const { getPremiumStatus, premiumCookieName } = await import("./premium.server");
  const customerId = getCookie(premiumCookieName());
  if (!customerId || !(await getPremiumStatus(customerId)).premium) {
    setResponseStatus(401);
    throw new Error("No active Premium subscription was found.");
  }
  const Stripe = (await import("stripe")).default;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Premium billing is not configured yet.");
  const stripe = new Stripe(key);
  const portal = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: new URL("/premium", getRequest().url).toString(),
  });
  return { url: portal.url };
});
