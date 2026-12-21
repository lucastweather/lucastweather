import Stripe from "stripe";
import { createClient, type User } from "@supabase/supabase-js";

function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Premium billing is not configured yet.");
  return new Stripe(key);
}

function supabaseAuthClient() {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Premium account sign-in is not configured yet.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export async function authenticatePremiumAccount(
  input: { mode: "signin" | "signup"; email: string; password: string },
  origin: string,
) {
  const email = input.email.trim();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }
  if (input.password.length < 8 || input.password.length > 256) {
    throw new Error("Password must be between 8 and 256 characters.");
  }

  try {
    const auth = supabaseAuthClient().auth;
    const result = input.mode === "signin"
      ? await auth.signInWithPassword({ email, password: input.password })
      : await auth.signUp({
          email,
          password: input.password,
          options: { emailRedirectTo: `${origin}/` },
        });
    if (result.error) throw new Error(result.error.message);
    return {
      session: result.data.session
        ? {
            accessToken: result.data.session.access_token,
            refreshToken: result.data.session.refresh_token,
          }
        : null,
    };
  } catch (cause) {
    if (cause instanceof TypeError && /fetch|network/i.test(cause.message)) {
      console.error("Premium account service is unreachable.");
      throw new Error("The account service could not be reached. Please try again.");
    }
    throw cause;
  }
}

async function authenticatedUser(accessToken: string): Promise<User> {
  if (typeof accessToken !== "string" || accessToken.length < 20 || accessToken.length > 4096) {
    throw new Error("Please sign in to your Premium account.");
  }
  const { data, error } = await supabaseAuthClient().auth.getUser(accessToken);
  if (error || !data.user) throw new Error("Your session expired. Please sign in again.");
  if (!data.user.email || !data.user.email_confirmed_at) {
    throw new Error("Confirm your email address before using Premium.");
  }
  return data.user;
}

async function activePremiumSubscription(userId: string, email: string) {
  const stripe = stripeClient();
  const customers = await stripe.customers.list({ email, limit: 10 });
  for (const customer of customers.data) {
    if ("deleted" in customer && customer.deleted) continue;
    if (customer.email?.toLowerCase() !== email.toLowerCase()) continue;
    const subscriptions = await stripe.subscriptions.list({ customer: customer.id, status: "all", limit: 100 });
    let subscription = subscriptions.data.find(
      (candidate) =>
        candidate.metadata.plan === "premium" &&
        candidate.metadata.user_id === userId &&
        (candidate.status === "active" || candidate.status === "trialing"),
    );
    if (!subscription) {
      const legacy = subscriptions.data.find(
        (candidate) =>
          candidate.metadata.plan === "premium" &&
          !candidate.metadata.user_id &&
          (candidate.status === "active" || candidate.status === "trialing"),
      );
      if (legacy) {
        subscription = await stripe.subscriptions.update(legacy.id, {
          metadata: { ...legacy.metadata, user_id: userId },
        });
      }
    }
    if (subscription) return { customerId: customer.id, subscription };
  }
  return null;
}

export async function createPremiumCheckout(accessToken: string, origin: string) {
  const user = await authenticatedUser(accessToken);
  const stripe = stripeClient();
  const customers = await stripe.customers.list({ email: user.email!, limit: 1 });
  const customer = customers.data.find((entry) => !("deleted" in entry && entry.deleted));
  const session = await stripe.checkout.sessions.create({
    ...(customer ? { customer: customer.id } : { customer_email: user.email! }),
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
    metadata: { plan: "premium", user_id: user.id },
    subscription_data: { metadata: { plan: "premium", user_id: user.id } },
    success_url: `${origin}/premium?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/premium?status=cancelled`,
    allow_promotion_codes: true,
  });
  return { url: session.url };
}

export async function activatePremiumSession(sessionId: string, accessToken: string) {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    throw new Error("That checkout session is invalid.");
  }
  const user = await authenticatedUser(accessToken);
  const stripe = stripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (
    session.status !== "complete" ||
    session.mode !== "subscription" ||
    session.metadata?.plan !== "premium" ||
    session.metadata.user_id !== user.id ||
    !session.customer
  ) {
    throw new Error("That checkout is not linked to this Premium account.");
  }
  const active = await activePremiumSubscription(user.id, user.email!);
  const sessionCustomerId = typeof session.customer === "string" ? session.customer : session.customer.id;
  if (!active || active.customerId !== sessionCustomerId) {
    throw new Error("No active Premium subscription was found.");
  }
  return { premium: true, endsAt: new Date(active.subscription.items.data[0]!.current_period_end * 1000).toISOString() };
}

export async function getPremiumStatus(accessToken: string) {
  const user = await authenticatedUser(accessToken);
  const active = await activePremiumSubscription(user.id, user.email!);
  return {
    premium: !!active,
    endsAt: active
      ? new Date(active.subscription.items.data[0]!.current_period_end * 1000).toISOString()
      : null,
  };
}

export async function createPremiumPortal(accessToken: string, origin: string) {
  const user = await authenticatedUser(accessToken);
  const active = await activePremiumSubscription(user.id, user.email!);
  if (!active) throw new Error("No active Premium subscription was found.");
  const portal = await stripeClient().billingPortal.sessions.create({
    customer: active.customerId,
    return_url: `${origin}/premium`,
  });
  return { url: portal.url };
}
