import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Check, Crown, Loader2, Settings, Sparkles } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import PageShell from "@/components/PageShell";
import { activatePremium, authenticatePremiumAccount, checkPremium, createPremiumCheckout, createPremiumPortal } from "@/lib/premium.functions";
import { getPremiumAuthClient } from "@/lib/premium-auth";

export const Route = createFileRoute("/premium")({
  validateSearch: (search: Record<string, unknown>) => ({
    session_id: typeof search.session_id === "string" ? search.session_id : undefined,
    status: typeof search.status === "string" ? search.status : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Premium — Lucast Weather" },
      { name: "description", content: "16-day weather forecasts and MinuteCast through four hours." },
    ],
  }),
  component: PremiumPage,
});

function PremiumPage() {
  const search = useSearch({ from: "/premium" });
  const [premium, setPremium] = useState(false);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let client: ReturnType<typeof getPremiumAuthClient>;
    try {
      client = getPremiumAuthClient();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Premium sign-in is unavailable.");
      setAuthReady(true);
      return;
    }
    const { data: authListener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setPremium(false);
        setEndsAt(null);
        return;
      }
      if (!search.session_id) {
        void checkPremium({ data: { accessToken: nextSession.access_token } })
          .then((result) => {
            if (!cancelled) {
              setPremium(result.premium);
              setEndsAt(result.endsAt);
            }
          })
          .catch(() => undefined);
      }
    });
    client.auth.getSession()
      .then(({ data }) => {
        if (cancelled) return;
        setSession(data.session);
        setAuthReady(true);
        if (data.session && !search.session_id) {
          return checkPremium({ data: { accessToken: data.session.access_token } }).then((result) => {
            if (!cancelled) {
              setPremium(result.premium);
              setEndsAt(result.endsAt);
            }
          });
        }
      })
      .catch(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => {
      cancelled = true;
      authListener.subscription.unsubscribe();
    };
  }, [search.session_id]);

  useEffect(() => {
    if (!search.session_id || !session) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    activatePremium({ data: { sessionId: search.session_id, accessToken: session.access_token } })
      .then((result) => {
        if (!cancelled) {
          setPremium(result.premium);
          setEndsAt(result.endsAt);
          window.history.replaceState(null, "", "/premium?status=success");
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not verify Premium.");
      })
      .finally(() => !cancelled && setBusy(false));
    return () => { cancelled = true; };
  }, [search.session_id, session?.access_token]);

  useEffect(() => {
    if (authReady && search.session_id && !session) {
      setError("Sign in to the Premium account used for this checkout to finish activation.");
    }
  }, [authReady, search.session_id, session]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setAuthMessage(null);
    try {
      const result = await authenticatePremiumAccount({ data: {
        mode: authMode,
        email: email.trim(),
        password,
      } });
      if (result.session) {
        const { data, error: sessionError } = await getPremiumAuthClient().auth.setSession({
          access_token: result.session.accessToken,
          refresh_token: result.session.refreshToken,
        });
        if (sessionError) throw sessionError;
        setSession(data.session);
        setAuthMessage("Signed in to your Premium account.");
      } else {
        setAuthMessage("Check your email to confirm your account, then return here to sign in.");
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not sign in.";
      setError(/failed to fetch|networkerror|fetch failed/i.test(message)
        ? "Could not reach the account service. Please try again in a moment."
        : message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await getPremiumAuthClient().auth.signOut();
      setAuthMessage("Signed out of your Premium account.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    }
  }

  async function subscribe() {
    if (!session) {
      setError("Sign in to a Premium account before subscribing.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { url } = await createPremiumCheckout({ data: { accessToken: session.access_token } });
      if (url) window.location.assign(url);
      else throw new Error("Stripe did not return a checkout link.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start checkout.");
      setBusy(false);
    }
  }

  async function manage() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const { url } = await createPremiumPortal({ data: { accessToken: session.access_token } });
      window.location.assign(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open billing settings.");
      setBusy(false);
    }
  }

  return (
    <PageShell>
      <section className="panel p-8 text-center max-w-3xl mx-auto">
        <span className="icon-tile inline-grid size-12 place-items-center"><Crown className="size-6 text-warning" /></span>
        <h1 className="text-4xl font-semibold mt-4">Lucast Weather Premium</h1>
        <p className="text-muted-foreground mt-3 max-w-xl mx-auto">
          See further ahead with a 16-day forecast and track incoming precipitation with MinuteCast up to four hours.
        </p>
        <div className="mt-6 text-4xl font-semibold">$3<span className="text-base font-normal text-muted-foreground"> / month</span></div>
        <ul className="mt-6 space-y-3 text-sm text-left max-w-sm mx-auto">
          <li className="flex gap-2"><Check className="size-4 text-success shrink-0" /> 16-day forecast (10 days free)</li>
          <li className="flex gap-2"><Check className="size-4 text-success shrink-0" /> MinuteCast up to four hours (60 minutes free)</li>
          <li className="flex gap-2"><Check className="size-4 text-success shrink-0" /> Cancel any time through Stripe billing settings</li>
        </ul>
        {premium && (
          <p className="mt-6 chip inline-flex items-center gap-2 px-4 py-2 text-success">
            <Sparkles className="size-4" /> Premium is active{endsAt ? ` through ${new Date(endsAt).toLocaleDateString()}` : ""}.
          </p>
        )}
        {search.status === "cancelled" && <p className="mt-4 text-sm text-muted-foreground">Checkout was cancelled.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
        {authMessage && <p role="status" className="mt-4 text-sm text-success">{authMessage}</p>}
        {authReady && (session ? (
          <div className="mt-6 inline-flex items-center gap-3 chip px-4 py-2 text-sm">
            <span>Signed in as <strong>{session.user.email}</strong></span>
            <button type="button" onClick={signOut} className="text-primary hover:underline">Sign out</button>
          </div>
        ) : (
          <form onSubmit={submitAuth} className="mt-7 mx-auto max-w-sm text-left rounded-xl border border-border bg-background/50 p-4">
            <h2 className="text-sm font-semibold text-center">Sign in for Premium</h2>
            <p className="mt-1 text-xs text-center text-muted-foreground">A Premium account keeps your subscription and forecast access with you.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setAuthMode("signin"); setError(null); }} className={`chip py-2 text-xs ${authMode === "signin" ? "text-primary border-primary/50" : "text-muted-foreground"}`}>Sign in</button>
              <button type="button" onClick={() => { setAuthMode("signup"); setError(null); }} className={`chip py-2 text-xs ${authMode === "signup" ? "text-primary border-primary/50" : "text-muted-foreground"}`}>Create account</button>
            </div>
            <label className="mt-4 block text-xs text-muted-foreground" htmlFor="premium-email">Email</label>
            <input id="premium-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            <label className="mt-3 block text-xs text-muted-foreground" htmlFor="premium-password">Password</label>
            <input id="premium-password" type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
            <button type="submit" disabled={busy} className="mt-4 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              {busy ? "Please wait…" : authMode === "signin" ? "Sign in" : "Create Premium account"}
            </button>
          </form>
        ))}
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {premium ? (
            <button onClick={manage} disabled={busy} className="bg-primary text-primary-foreground rounded-lg px-5 py-2.5 text-sm font-semibold inline-flex gap-2 items-center disabled:opacity-50">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Settings className="size-4" />} Manage subscription
            </button>
          ) : session ? (
            <button onClick={subscribe} disabled={busy} className="bg-primary text-primary-foreground rounded-lg px-5 py-2.5 text-sm font-semibold inline-flex gap-2 items-center disabled:opacity-50">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Crown className="size-4" />} Start Premium
            </button>
          ) : null}
          <Link to="/" className="chip px-5 py-2.5 text-sm">Back to forecast</Link>
        </div>
        <p className="mt-5 text-[11px] text-muted-foreground">Secure monthly billing is handled by Stripe. Only Premium features require an account; free forecasts remain open.</p>
      </section>
    </PageShell>
  );
}
