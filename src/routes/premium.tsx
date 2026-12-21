import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, Crown, Loader2, Settings, Sparkles } from "lucide-react";
import PageShell from "@/components/PageShell";
import { activatePremium, checkPremium, createPremiumCheckout, createPremiumPortal } from "@/lib/premium.functions";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (search.session_id) {
      setBusy(true);
      activatePremium({ data: { sessionId: search.session_id } })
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
    } else {
      checkPremium()
        .then((result) => {
          if (!cancelled) {
            setPremium(result.premium);
            setEndsAt(result.endsAt);
          }
        })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [search.session_id]);

  async function subscribe() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await createPremiumCheckout();
      if (url) window.location.assign(url);
      else throw new Error("Stripe did not return a checkout link.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start checkout.");
      setBusy(false);
    }
  }

  async function manage() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await createPremiumPortal();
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
          <li className="flex gap-2"><Check className="size-4 text-success shrink-0" /> 16-day forecast (7 days free)</li>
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
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {premium ? (
            <button onClick={manage} disabled={busy} className="bg-primary text-primary-foreground rounded-lg px-5 py-2.5 text-sm font-semibold inline-flex gap-2 items-center disabled:opacity-50">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Settings className="size-4" />} Manage subscription
            </button>
          ) : (
            <button onClick={subscribe} disabled={busy} className="bg-primary text-primary-foreground rounded-lg px-5 py-2.5 text-sm font-semibold inline-flex gap-2 items-center disabled:opacity-50">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Crown className="size-4" />} Start Premium
            </button>
          )}
          <Link to="/" className="chip px-5 py-2.5 text-sm">Back to forecast</Link>
        </div>
        <p className="mt-5 text-[11px] text-muted-foreground">Secure monthly billing is handled by Stripe. No account needed; Premium is linked to this browser.</p>
      </section>
    </PageShell>
  );
}
