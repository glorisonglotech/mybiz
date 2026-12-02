import React, { useState, useEffect } from "react";
import { Check, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";

const MONTHLY_PRICE = 29;
const ANNUAL_PRICE_PER_MONTH = 24;
const ANNUAL_TOTAL = ANNUAL_PRICE_PER_MONTH * 12;
const ANNUAL_SAVING = MONTHLY_PRICE * 12 - ANNUAL_TOTAL;

function Pricing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [isAnnual, setIsAnnual] = useState(false);
  const [activating, setActivating] = useState(false);
  const [currentSubscription, setCurrentSubscription] = useState(null);

  useEffect(() => {
    if (!user) {
      setCurrentSubscription(null);
      return undefined;
    }

    let cancelled = false;

    const fetchCurrentSubscription = async () => {
      try {
        const response = await api.get("/subscriptions/current");
        if (!cancelled) {
          setCurrentSubscription(response.data?.subscription || null);
        }
      } catch (error) {
        // A missing subscription is expected for new accounts; stay quiet.
        console.error("Could not load the current subscription:", error);
      }
    };

    fetchCurrentSubscription();
    const interval = setInterval(fetchCurrentSubscription, 60000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user]);

  const currentPlanId = currentSubscription?.plan;

  const plans = [
    {
      id: "starter",
      name: "Starter",
      priceLabel: "Free",
      meta: "Free forever",
      description: "For a single owner getting organised for the first time.",
      popular: false,
      features: [
        "Up to 100 products",
        "Up to 5 team members",
        "Inventory and orders",
        "Invoices, expenses and wallet",
        "Basic reports",
      ],
      limitations: ["One location", "Basic analytics"],
      cta: "Start free",
    },
    {
      id: "professional",
      name: "Professional",
      priceLabel: `$${isAnnual ? ANNUAL_PRICE_PER_MONTH : MONTHLY_PRICE}`,
      meta: isAnnual
        ? `per month, billed $${ANNUAL_TOTAL} yearly — save $${ANNUAL_SAVING}`
        : "per month, billed monthly",
      description: "For growing businesses running more than one workflow.",
      popular: true,
      features: [
        "Unlimited products",
        "Unlimited team members",
        "Multiple locations",
        "Purchasing and suppliers",
        "Full analytics and reports",
        "Discounts and support tickets",
        "Priority support",
      ],
      limitations: [],
      cta: "Talk to sales",
    },
    {
      id: "enterprise",
      name: "Enterprise",
      priceLabel: "Custom",
      meta: "Priced with your team",
      description: "For organisations with several branches or specific needs.",
      popular: false,
      features: [
        "Everything in Professional",
        "Onboarding and data migration",
        "Custom roles and workflows",
        "Invoicing in your currency",
        "A named contact on our team",
      ],
      limitations: [],
      cta: "Contact sales",
    },
  ];

  const handlePlanSelect = async (plan) => {
    if (plan.id !== "starter") {
      navigate("/contact");
      return;
    }

    if (!user) {
      navigate("/signup");
      return;
    }

    setActivating(true);
    try {
      await api.post("/subscriptions/activate", { planId: "starter" });
      toast.success("You are on the Starter plan.");
      const response = await api.get("/subscriptions/current");
      setCurrentSubscription(response.data?.subscription || null);
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Could not activate the Starter plan."
      );
    } finally {
      setActivating(false);
    }
  };

  const faqs = [
    {
      question: "Is there a free plan?",
      answer:
        "Yes. Starter is free for as long as you need it and does not require a card. It covers up to 100 products and 5 team members.",
    },
    {
      question: "How do I move to a paid plan?",
      answer:
        "Online card billing is not switched on yet. Contact us and we will set up Professional or Enterprise with you, including an invoice if your business needs one.",
    },
    {
      question: "Can I change plan or cancel?",
      answer:
        "Yes. You can return to the Starter plan at any time from inside the app. Your records stay intact, and limits apply again once the paid plan ends.",
    },
    {
      question: "What currency and tax does MyBiz use?",
      answer:
        "Business records default to Kenyan Shillings and 16% VAT. Invoice totals are calculated to the cent, with rounding applied consistently.",
    },
  ];

  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      {/* Hero */}
      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
          <p className="text-[15px] font-semibold uppercase tracking-[0.14em] text-brand">
            Pricing
          </p>
          <h1 className="mt-6 max-w-3xl text-[42px] font-bold leading-[1.08] tracking-tight text-neutral-950 sm:text-5xl lg:text-[56px]">
            Clear plans, no surprises.
          </h1>
          <p className="mt-7 max-w-2xl text-xl leading-relaxed text-neutral-700">
            Start free and stay free while you are small. Move up only when you
            need more products, people or locations.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-4">
            <span
              className={`text-lg ${!isAnnual ? "font-semibold text-neutral-950" : "text-neutral-600"}`}
            >
              Monthly
            </span>
            <Switch
              checked={isAnnual}
              onCheckedChange={setIsAnnual}
              aria-label="Toggle annual billing"
              className="data-[state=checked]:bg-brand"
            />
            <span
              className={`text-lg ${isAnnual ? "font-semibold text-neutral-950" : "text-neutral-600"}`}
            >
              Annual
            </span>
            <span className="rounded bg-brand/10 px-3 py-1 text-base font-semibold text-brand">
              Save ${ANNUAL_SAVING}
            </span>
          </div>

          {currentSubscription && (
            <p className="mt-6 text-lg text-neutral-700">
              Current plan:{" "}
              <span className="font-semibold text-neutral-950">
                {currentPlanId
                  ? currentPlanId.charAt(0).toUpperCase() + currentPlanId.slice(1)
                  : "Starter"}
              </span>
            </p>
          )}
        </div>
      </section>

      {/* Plans */}
      <section className="border-b border-neutral-200 bg-white py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
            {plans.map((plan) => {
              const isCurrent = currentPlanId === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`flex flex-col border-t-2 pt-7 ${
                    plan.popular ? "border-brand" : "border-neutral-200"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-2xl font-semibold text-neutral-950">
                      {plan.name}
                    </h2>
                    {plan.popular && (
                      <span className="text-base font-semibold text-brand">
                        Most popular
                      </span>
                    )}
                  </div>

                  <p className="mt-2 text-lg leading-relaxed text-neutral-600">
                    {plan.description}
                  </p>

                  <div className="mt-6">
                    <p className="text-4xl font-bold tracking-tight text-neutral-950">
                      {plan.priceLabel}
                    </p>
                    <p className="mt-2 text-base text-neutral-600">{plan.meta}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePlanSelect(plan)}
                    disabled={activating || isCurrent}
                    className={`mt-7 w-full rounded-md px-6 py-3.5 text-lg font-semibold transition-colors ${
                      plan.popular
                        ? "bg-brand text-white hover:bg-brand-dark"
                        : "border border-neutral-300 text-neutral-950 hover:border-neutral-950"
                    } ${isCurrent ? "cursor-default opacity-70" : ""}`}
                  >
                    {isCurrent
                      ? "Current plan"
                      : activating && plan.id === "starter"
                        ? "Activating..."
                        : plan.cta}
                  </button>

                  <ul className="mt-8 space-y-3">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3">
                        <Check
                          className="mt-1.5 h-4 w-4 shrink-0 text-brand"
                          aria-hidden="true"
                        />
                        <span className="text-lg leading-snug text-neutral-800">
                          {feature}
                        </span>
                      </li>
                    ))}
                    {plan.limitations.map((limitation) => (
                      <li key={limitation} className="flex items-start gap-3">
                        <X
                          className="mt-1.5 h-4 w-4 shrink-0 text-neutral-400"
                          aria-hidden="true"
                        />
                        <span className="text-lg leading-snug text-neutral-500">
                          {limitation}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          <p className="mt-12 max-w-2xl text-base leading-relaxed text-neutral-600">
            Online card billing is not enabled in this release. Paid plans are
            arranged directly with our team — the free plan stays available
            either way.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section className="border-b border-neutral-200 bg-neutral-50 py-20">
        <div className="mx-auto max-w-4xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            Questions people ask
          </h2>
          <p className="mt-4 text-xl leading-relaxed text-neutral-700">
            If something is still unclear, contact us and we will answer
            directly.
          </p>

          <div className="mt-12">
            {faqs.map((faq) => (
              <div key={faq.question} className="border-t border-neutral-300 py-7">
                <h3 className="text-xl font-semibold text-neutral-950">
                  {faq.question}
                </h3>
                <p className="mt-2 text-lg leading-relaxed text-neutral-700">
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-white py-20">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            Try it before you pay anything
          </h2>
          <p className="mt-5 text-xl leading-relaxed text-neutral-700">
            Create a free account, add your own products and see whether MyBiz
            fits how you work.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/signup"
              className="rounded-md bg-brand px-7 py-3.5 text-center text-lg font-semibold text-white transition-colors hover:bg-brand-dark"
            >
              Start free
            </Link>
            <Link
              to="/contact"
              className="rounded-md border border-neutral-300 px-7 py-3.5 text-center text-lg font-semibold text-neutral-950 transition-colors hover:border-neutral-950"
            >
              Ask about paid plans
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default Pricing;
