import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Check, AlertCircle } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const plans = [
  {
    id: "starter",
    name: "Starter",
    price: 0,
    description: "Perfect for getting started",
    features: [
      "100 products",
      "5 team members",
      "Basic inventory",
      "Email support",
      "Standard features",
    ],
  },
  {
    id: "professional",
    name: "Professional",
    price: 2999,
    description: "For growing businesses",
    popular: true,
    features: [
      "Unlimited products",
      "Unlimited team members",
      "Advanced inventory",
      "Priority support",
      "Advanced analytics",
      "API access",
      "Custom reports",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: null,
    description: "For large organisations",
    features: [
      "Everything in Professional",
      "Dedicated support",
      "Custom features",
      "SLA guarantee",
      "Training and onboarding",
      "White label options",
      "Advanced security",
    ],
  },
];

const planIndex = (id) => plans.findIndex((p) => p.id === id);

const dateText = (value) => {
  const d = new Date(value);
  return !value || Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
};

const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";

/* -------------------- Small components -------------------- */

function Meter({ label, used, limit }) {
  const unlimited = limit === -1 || limit === undefined || limit === null;
  const pct = !unlimited && limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const nearly = !unlimited && pct >= 80 && pct < 100;
  const full = !unlimited && pct >= 100;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-semibold text-foreground">{label}</p>
        <p className="text-base tabular-nums text-muted-foreground">
          <span className="font-bold text-foreground">{used}</span>
          {unlimited ? " (unlimited)" : ` of ${limit}`}
        </p>
      </div>
      {!unlimited && (
        <div
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-gray-100"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-500",
              full ? "bg-destructive" : nearly ? "bg-amber-500" : "bg-primary"
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {nearly && <p className="mt-1.5 text-sm text-muted-foreground">Nearly at your limit.</p>}
      {full && <p className="mt-1.5 text-sm text-destructive">You&rsquo;ve reached your limit.</p>}
    </div>
  );
}

/* -------------------- Page -------------------- */

export default function Subscriptions() {
  const navigate = useNavigate();
  const [currentSubscription, setCurrentSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [changeTo, setChangeTo] = useState(null);
  const [isCancelOpen, setIsCancelOpen] = useState(false);

  const fetchSubscriptionData = async () => {
    try {
      const [subRes, usageRes] = await Promise.all([
        api.get("/subscriptions/current"),
        api.get("/subscriptions/usage"),
      ]);
      setCurrentSubscription(subRes.data.subscription);
      setUsage(usageRes.data);
      setError(null);
    } catch (err) {
      console.error("Error fetching subscription:", err);
      setError("Couldn't load your subscription.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubscriptionData();
  }, []);

  const currentId = currentSubscription?.plan || "starter";
  const currentPlan = plans.find((p) => p.id === currentId) || plans[0];
  const isPaid = currentId !== "starter";
  const cancelling = !!currentSubscription?.cancelAtPeriodEnd;
  const status = currentSubscription?.status || "active";
  const isActive = status === "active";

  const used = {
    products: usage?.usage?.products || 0,
    teamMembers: usage?.usage?.teamMembers || 0,
  };

  /* ---- Actions ---- */

  const startChange = (plan) => {
    if (plan.id === "enterprise") {
      navigate("/contact");
      return;
    }
    setChangeTo(plan);
  };

  const confirmChange = async () => {
    if (!changeTo) return;

    setSaving(true);
    try {
      if (changeTo.id === "starter") {
        await api.post("/subscriptions/activate", { planId: "starter" });
        toast.success("You're now on Starter.");
      } else {
        // Paid plans are charged to the business wallet by the server
        const { data } = await api.post("/subscriptions/upgrade", { planId: changeTo.id });
        toast.success(
          data?.balance !== undefined
            ? `You're on ${changeTo.name}. Wallet balance: KES ${Number(data.balance).toLocaleString("en-KE")}`
            : `You're on ${changeTo.name}.`
        );
      }
      setChangeTo(null);
      fetchSubscriptionData();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to change your plan.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    setSaving(true);
    try {
      await api.post("/subscriptions/cancel");
      toast.success("Plan cancelled. You keep access until the end of this billing period.");
      setIsCancelOpen(false);
      fetchSubscriptionData();
    } catch (err) {
      toast.error("Failed to cancel your plan.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div role="status" className="py-24 text-center text-base text-muted-foreground">
        Loading your plan...
      </div>
    );
  }

  const downgrading = changeTo && planIndex(changeTo.id) < planIndex(currentId);
  const overStarter =
    downgrading && changeTo.id === "starter" && (used.products > 100 || used.teamMembers > 5);

  return (
    <div className="space-y-14 pb-10">
      {/* Header */}
      <div>
        <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
          Your plan, <span className="text-muted-foreground">in plain terms.</span>
        </h1>
        <p className="mt-3 text-lg text-muted-foreground">
          What you&rsquo;re on, what you&rsquo;re using, and what else is available.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 px-5 py-4 text-base font-medium text-destructive"
        >
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <span className="flex-1">{error} Plan changes are switched off until it loads.</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              fetchSubscriptionData();
            }}
            className="font-semibold underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {/* Current plan and usage */}
      {!error && (
        <section aria-label="Current plan" className="grid gap-4 lg:grid-cols-5">
          <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white lg:col-span-3 lg:p-8">
            <div className="flex items-center justify-between gap-3">
              <p className="text-base font-medium text-white/70">Current plan</p>
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-sm font-semibold capitalize text-white",
                  isActive ? "bg-primary" : "bg-destructive"
                )}
              >
                {status}
              </span>
            </div>

            <div className="mt-12">
              <p className="text-5xl font-extrabold leading-none tracking-tight text-white sm:text-6xl">
                {currentPlan.name}
              </p>
              <p className="mt-4 text-lg text-white/70">
                {currentPlan.price === 0
                  ? "Free forever"
                  : currentPlan.price
                    ? `KES ${currentPlan.price.toLocaleString("en-KE")} a month`
                    : "Custom pricing"}
              </p>
              {cancelling && dateText(currentSubscription?.nextBilling) ? (
                <p className="mt-3 text-base font-semibold text-white">
                  Ends on {dateText(currentSubscription.nextBilling)}. You keep access until then.
                </p>
              ) : (
                isPaid &&
                dateText(currentSubscription?.nextBilling) && (
                  <p className="mt-3 text-base text-white/70">
                    Next payment on {dateText(currentSubscription.nextBilling)}
                  </p>
                )
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-gray-200 bg-white p-7 lg:col-span-2 lg:p-8">
            <h2 className="text-2xl font-bold tracking-tight text-foreground">What you&rsquo;re using</h2>
            {usage ? (
              <div className="mt-6 space-y-6">
                <Meter label="Products" used={used.products} limit={usage.limits?.products} />
                <Meter label="Team members" used={used.teamMembers} limit={usage.limits?.teamMembers} />
              </div>
            ) : (
              <p className="mt-4 text-base text-muted-foreground">Usage isn&rsquo;t available right now.</p>
            )}
          </div>
        </section>
      )}

      {/* Plans */}
      <section aria-label="Plans">
        <h2 className="mb-6 text-2xl font-bold tracking-tight text-foreground">Choose a plan</h2>

        <div className="grid gap-4 lg:grid-cols-3">
          {plans.map((plan) => {
            const isCurrent = !error && plan.id === currentId;
            const lower = planIndex(plan.id) < planIndex(currentId);

            return (
              <div
                key={plan.id}
                className={cn(
                  "relative flex flex-col rounded-3xl border bg-white p-7",
                  plan.popular ? "border-foreground" : "border-gray-200",
                  isCurrent && "ring-2 ring-foreground"
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-2xl font-extrabold tracking-tight text-foreground">{plan.name}</h3>
                  {isCurrent ? (
                    <span className="rounded-full bg-foreground px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                      Your plan
                    </span>
                  ) : plan.popular ? (
                    <span className="rounded-full bg-primary px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                      Most popular
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-base text-muted-foreground">{plan.description}</p>

                <p className="mt-6 flex items-baseline gap-2">
                  {plan.price === null ? (
                    <span className="text-3xl font-extrabold tracking-tight text-foreground">Custom</span>
                  ) : (
                    <>
                      <span className="text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
                        {plan.price === 0 ? "Free" : `KES ${plan.price.toLocaleString("en-KE")}`}
                      </span>
                      {plan.price > 0 && <span className="text-base text-muted-foreground">a month</span>}
                    </>
                  )}
                </p>

                <ul className="mt-6 flex-1 space-y-3">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3 text-base text-foreground">
                      <Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>

                <Button
                  className={cn(
                    "mt-8 h-12 w-full rounded-full text-base font-semibold",
                    isCurrent ? "border-gray-200 bg-white" : "text-white"
                  )}
                  variant={isCurrent ? "outline" : "default"}
                  disabled={isCurrent || !!error}
                  onClick={() => startChange(plan)}
                >
                  {isCurrent
                    ? "Current plan"
                    : plan.id === "enterprise"
                      ? "Talk to us"
                      : lower
                        ? `Switch to ${plan.name}`
                        : `Upgrade to ${plan.name}`}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Billing */}
      {!error && isPaid && (
        <section aria-label="Billing" className="grid gap-10 sm:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-foreground">How you pay</h2>
            <p className="mt-2 text-base text-muted-foreground">
              Paid plans are charged to your business wallet. Keep enough in it to cover the next payment.
            </p>
            <button
              type="button"
              onClick={() => navigate("/dashboard/wallet")}
              className="mt-4 text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
            >
              Open your wallet
            </button>
          </div>

          <div>
            <h2 className="text-2xl font-bold tracking-tight text-foreground">Cancel your plan</h2>
            <p className="mt-2 text-base text-muted-foreground">
              {cancelling
                ? "Your plan is already set to end. You keep access until the billing period is over."
                : "You keep access until the end of the period you've paid for, then move to Starter."}
            </p>
            {!cancelling && (
              <Button
                variant="outline"
                className="mt-4 h-11 rounded-full border-gray-200 bg-white px-6 text-base font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setIsCancelOpen(true)}
              >
                Cancel plan
              </Button>
            )}
          </div>
        </section>
      )}

      {/* Confirm a plan change */}
      <Dialog open={!!changeTo} onOpenChange={(open) => !open && setChangeTo(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          {changeTo && (
            <>
              <DialogHeader>
                <DialogTitle className={dialogTitleClass}>
                  {downgrading ? `Switch to ${changeTo.name}?` : `Upgrade to ${changeTo.name}?`}
                </DialogTitle>
                <DialogDescription className="text-base">
                  {downgrading
                    ? "You'll move to a plan with lower limits."
                    : `${changeTo.name} is KES ${changeTo.price?.toLocaleString("en-KE")} a month, charged to your business wallet.`}
                </DialogDescription>
              </DialogHeader>

              {overStarter && (
                <p className="rounded-2xl bg-amber-100 px-4 py-3 text-base font-medium text-amber-900">
                  You&rsquo;re using {used.products} products and {used.teamMembers} team members.
                  Starter allows 100 and 5, so you may lose access to some of them.
                </p>
              )}

              <DialogFooter className="gap-2 sm:gap-2">
                <Button variant="ghost" className={cancelBtn} onClick={() => setChangeTo(null)}>
                  Not now
                </Button>
                <Button className={primaryBtn} onClick={confirmChange} disabled={saving}>
                  {saving
                    ? "Working..."
                    : downgrading
                      ? `Switch to ${changeTo.name}`
                      : `Pay and upgrade`}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm cancelling */}
      <Dialog open={isCancelOpen} onOpenChange={setIsCancelOpen}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Cancel your plan?</DialogTitle>
            <DialogDescription className="text-base">
              You keep {currentPlan.name} until the end of this billing period
              {dateText(currentSubscription?.nextBilling)
                ? `, on ${dateText(currentSubscription.nextBilling)}`
                : ""}
              .
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsCancelOpen(false)}>
              Keep my plan
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleCancel}
              disabled={saving}
            >
              {saving ? "Cancelling..." : "Cancel plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}