import React from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import Features from "@/components/Features";
import { Link } from "react-router-dom";

const benefits = [
  {
    title: "Less double entry",
    description:
      "Stock, orders, invoices and appointments share one set of records, so the same figure is never typed twice.",
  },
  {
    title: "Decisions from real data",
    description:
      "Sales trends, top products and branch comparisons come from the transactions you actually recorded.",
  },
  {
    title: "The right access for each person",
    description:
      "Admins, managers and staff see what their role allows — enforced by the API, not just hidden in the interface.",
  },
  {
    title: "Records you can follow",
    description:
      "Money movements are written to a ledger and sensitive actions are logged with who did what and when.",
  },
];

const industries = [
  {
    name: "Retail and shops",
    description:
      "Keep shelf and back-room stock accurate, then sell through your own catalogue.",
    features: ["Per-location stock", "Order management", "Supplier purchase orders"],
  },
  {
    name: "Salons, clinics and studios",
    description:
      "Publish services, assign staff and manage bookings in one calendar view.",
    features: ["Service catalogue", "Appointment slots", "Customer records"],
  },
  {
    name: "Professional services",
    description:
      "Invoice per engagement, track expenses and see what has actually been paid.",
    features: ["Line-item invoices", "Expense tracking", "Payment history"],
  },
  {
    name: "Multi-branch businesses",
    description:
      "Run several locations from one account with clean, separate reporting.",
    features: ["Multiple locations", "Branch stock", "Location reporting"],
  },
];

function FeaturesPage() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      {/* Hero */}
      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
          <p className="text-[15px] font-semibold uppercase tracking-[0.14em] text-brand">
            Product features
          </p>
          <h1 className="mt-6 max-w-4xl text-[42px] font-bold leading-[1.08] tracking-tight text-neutral-950 sm:text-5xl lg:text-[56px]">
            One platform for the work that keeps the business running.
          </h1>
          <p className="mt-7 max-w-2xl text-xl leading-relaxed text-neutral-700">
            Inventory, storefront orders, appointments, invoicing, purchasing,
            customers and team management — connected, not stitched together.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/signup"
              className="rounded-md bg-brand px-7 py-3.5 text-center text-lg font-semibold text-white transition-colors hover:bg-brand-dark"
            >
              Start free
            </Link>
            <Link
              to="/pricing"
              className="rounded-md border border-neutral-300 px-7 py-3.5 text-center text-lg font-semibold text-neutral-950 transition-colors hover:border-neutral-950"
            >
              View pricing
            </Link>
          </div>
        </div>
      </section>

      <Features />

      {/* Benefits */}
      <section className="border-y border-neutral-200 bg-neutral-50 py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            What changes day to day
          </h2>
          <p className="mt-4 max-w-2xl text-xl leading-relaxed text-neutral-700">
            The practical difference of keeping operations in one place.
          </p>

          <div className="mt-12 grid grid-cols-1 gap-x-16 sm:grid-cols-2">
            {benefits.map((benefit) => (
              <div key={benefit.title} className="border-t border-neutral-300 py-7">
                <h3 className="text-xl font-semibold text-neutral-950">
                  {benefit.title}
                </h3>
                <p className="mt-2 text-lg leading-relaxed text-neutral-700">
                  {benefit.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Industries */}
      <section className="border-b border-neutral-200 bg-white py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            Who it is built for
          </h2>
          <p className="mt-4 max-w-2xl text-xl leading-relaxed text-neutral-700">
            The same modules adapt to how each kind of business operates.
          </p>

          <div className="mt-12 grid grid-cols-1 gap-10 sm:grid-cols-2">
            {industries.map((industry) => (
              <div key={industry.name} className="border-t border-neutral-200 pt-7">
                <h3 className="text-2xl font-semibold text-neutral-950">
                  {industry.name}
                </h3>
                <p className="mt-2 text-lg leading-relaxed text-neutral-700">
                  {industry.description}
                </p>
                <ul className="mt-4 space-y-2">
                  {industry.features.map((feature) => (
                    <li key={feature} className="text-lg text-neutral-800">
                      <span className="mr-2 text-brand">—</span>
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-white py-20">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            See it running on your own data
          </h2>
          <p className="mt-5 text-xl leading-relaxed text-neutral-700">
            The free plan costs nothing and needs no card. Add a product or a
            service and see how the dashboard reads.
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
              Talk to us
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default FeaturesPage;
