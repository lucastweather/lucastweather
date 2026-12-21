import Stripe from "stripe";

const PREMIUM_COOKIE = "lucast_premium_customer";

function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Premium billing is not configured yet.");
  return new Stripe(key);
}

export function premiumCookieName() {
  return PREMIUM_COOKIE;
}

export async function activePremiumSubscription(customerId: string) {
  const stripe = stripeClient();
  const subscriptions = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 20,
  });
  return subscriptions.data.find(
    (subscription) =>
      subscription.metadata.plan === "premium" &&
      (subscription.status === "active" || subscription.status === "trialing"),
  ) ?? null;
}

export async function activatePremiumSession(sessionId: string) {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    throw new Error("That checkout session is invalid.");
  }
  const stripe = stripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["subscription"],
  });
  if (
    session.status !== "complete" ||
    session.mode !== "subscription" ||
    session.metadata?.plan !== "premium" ||
    !session.customer
  ) {
    throw new Error("The Premium subscription could not be verified.");
  }
  const customerId = typeof session.customer === "string" ? session.customer : session.customer.id;
  const subscription = await activePremiumSubscription(customerId);
  if (!subscription) throw new Error("No active Premium subscription was found.");
  return { customerId, endsAt: new Date(subscription.items.data[0]!.current_period_end * 1000).toISOString() };
}

export async function getPremiumStatus(customerId: string) {
  const subscription = await activePremiumSubscription(customerId);
  return {
    premium: !!subscription,
    endsAt: subscription
      ? new Date(subscription.items.data[0]!.current_period_end * 1000).toISOString()
      : null,
    customerId: subscription ? customerId : null,
  };
}
