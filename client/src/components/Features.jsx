import React from "react";
import { Link } from "react-router-dom";

const modules = [
  {
    title: "Inventory",
    description:
      "Stock levels per location, reorder points, supplier records and a history of every movement.",
  },
  {
    title: "Orders and storefront",
    description:
      "Sell from your own catalogue and keep payment status and fulfilment in step with the stock.",
  },
  {
    title: "Services and appointments",
    description:
      "Publish what you offer, assign the right staff member and manage bookings in one place.",
  },
  {
    title: "Invoicing",
    description:
      "Line-item invoices with correct tax treatment, sequential numbers and totals rounded half-up.",
  },
  {
    title: "Expenses",
    description:
      "Record what the business spends, by category and location, next to the income it produced.",
  },
  {
    title: "Purchasing",
    description:
      "Raise purchase orders against a supplier, and keep totals accurate as the lines change.",
  },
  {
    title: "Wallet and ledger",
    description:
      "Money in and out is written to a ledger, so the balance reconciles instead of drifting.",
  },
  {
    title: "Customers",
    description:
      "One record per customer with their orders, bookings, invoices and message history.",
  },
  {
    title: "Team and roles",
    description:
      "Admins, managers and staff each get the access their role needs, enforced by the API.",
  },
  {
    title: "Locations",
    description:
      "Run several branches from one account, with stock and reporting kept separate.",
  },
  {
    title: "Discounts",
    description:
      "Codes with a percentage or fixed value, an expiry date and a limit on how often they apply.",
  },
  {
    title: "Support and activity",
    description:
      "Support tickets and an activity log that shows who changed what, and when.",
  },
];

// Static class names so Tailwind can see them
const spanClass = {
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
};

// Spans sum to 6 per row across the 12 modules
const bentoSpans = [4, 2, 2, 4, 2, 2, 2, 3, 3, 2, 2, 2];

const flow = ["A sale", "updates stock", "raises an invoice", "posts to the ledger"];

function Features({ limit }) {
  const visible = limit ? modules.slice(0, limit) : modules;

  return (
    <section className="relative overflow-hidden bg-stone-100 py-20 lg:py-28">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgb(120 113 108 / 0.25) 1px, transparent 1.5px)",
          backgroundSize: "22px 22px",
        }}
      />

      <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
        <h2 className="max-w-3xl text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-950 sm:text-5xl">
          One system <span className="text-stone-400">instead of six.</span>
        </h2>
        <p className="mt-6 max-w-xl text-xl leading-relaxed text-stone-700">
          Every module reads and writes the same records, so nothing gets
          copied between tools.
        </p>

        {/* How the records connect */}
        <ol className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-3">
          {flow.map((step, i) => (
            <li key={step} className="flex items-center gap-3">
              <span
                className={`rounded-full px-4 py-2 text-base font-semibold ${
                  i === 0
                    ? "bg-stone-950 text-white"
                    : "bg-white text-stone-900 shadow-sm"
                }`}
              >
                {step}
              </span>
              {i < flow.length - 1 && (
                <span aria-hidden="true" className="text-xl text-brand">
                  →
                </span>
              )}
            </li>
          ))}
        </ol>

        {/* Modules */}
        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          {visible.map((module, index) => {
            const span = limit ? 2 : bentoSpans[index];
            const accent = module.title === "Invoicing";
            return (
              <article
                key={module.title}
                className={`${spanClass[span]} flex flex-col justify-between rounded-2xl p-7 ${
                  accent
                    ? "bg-stone-950 text-white"
                    : "bg-white text-stone-950"
                }`}
              >
                <p
                  className={`font-mono text-sm tabular-nums ${
                    accent ? "text-brand" : "text-stone-400"
                  }`}
                >
                  {String(index + 1).padStart(2, "0")}
                </p>
                <div className="mt-10">
                  <h3 className="text-2xl font-bold tracking-tight">
                    {module.title}
                  </h3>
                  <p
                    className={`mt-3 max-w-md text-lg leading-relaxed ${
                      accent ? "text-stone-300" : "text-stone-600"
                    }`}
                  >
                    {module.description}
                  </p>
                </div>
              </article>
            );
          })}
        </div>

        {limit && (
          <Link
            to="/features"
            className="group mt-10 inline-flex items-center gap-2 text-lg font-semibold text-stone-950"
          >
            <span className="border-b-2 border-stone-950 pb-0.5">
              See all twelve modules
            </span>
            <span
              aria-hidden="true"
              className="transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </Link>
        )}
      </div>
    </section>
  );
}

export default Features;