import React from "react";
import { Link } from "react-router-dom";

const lines = [
  { item: "Cement 50kg", qty: "2 × 650", amount: "1,300.00" },
  { item: "Binding wire", qty: "3 × 320", amount: "960.00" },
];

// Zig-zag torn edge for the bottom of the receipt
const tornEdge = {
  backgroundImage:
    "linear-gradient(135deg, #fff 25%, transparent 25%), linear-gradient(225deg, #fff 25%, transparent 25%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0",
};

function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-stone-100">
      {/* faint dotted paper grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgb(120 113 108 / 0.25) 1px, transparent 1.5px)",
          backgroundSize: "22px 22px",
        }}
      />

      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-24 pt-16 sm:px-8 lg:grid-cols-12 lg:gap-8 lg:pb-32 lg:pt-24">
        {/* Copy */}
        <div className="lg:col-span-6">
          <h1 className="text-[44px] font-extrabold leading-[1.02] tracking-tight text-stone-950 sm:text-6xl lg:text-[68px]">
            Know what sold,{" "}
            <span className="relative whitespace-nowrap">
              <span className="relative z-10">what&rsquo;s owed</span>
              <span
                aria-hidden="true"
                className="absolute inset-x-[-4px] bottom-1 z-0 h-[0.38em] -rotate-1 bg-brand/25"
              />
            </span>
            , and what&rsquo;s running out.
          </h1>

          <p className="mt-7 max-w-lg text-xl leading-relaxed text-stone-700">
            MyBiz puts your stock, orders, appointments, invoices and staff in
            one place, across every branch. Open it in the morning and the day
            makes sense.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
            <Link
              to="/signup"
              className="rounded-full bg-brand px-8 py-4 text-lg font-semibold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:bg-brand-dark hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)]"
            >
              Start free
            </Link>
            <Link
              to="/features"
              className="group inline-flex items-center gap-2 text-lg font-semibold text-stone-950"
            >
              <span className="border-b-2 border-stone-950 pb-0.5">
                See what&rsquo;s inside
              </span>
              <span
                aria-hidden="true"
                className="transition-transform group-hover:translate-x-1"
              >
                →
              </span>
            </Link>
          </div>

          <p className="mt-6 text-base text-stone-500">
            No card needed. Set up in KES with 16% VAT and Nairobi time.
          </p>
        </div>

        {/* Receipt composition */}
        <div className="relative mx-auto w-full max-w-md lg:col-span-6 lg:max-w-none lg:pl-10">
          {/* Today tile */}
          <div className="absolute -left-2 top-6 z-20 hidden rotate-[-4deg] rounded-xl bg-stone-950 px-5 py-4 text-white shadow-xl sm:block lg:-left-6">
            <p className="text-sm font-medium text-stone-400">Sales today</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">KES 184,300</p>
          </div>

          {/* Receipt */}
          <div className="relative mx-auto max-w-sm rotate-[2deg]">
            <div className="bg-white px-7 pb-8 pt-8 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.35)]">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-mono text-sm uppercase tracking-widest text-stone-500">
                    Mwangaza Hardware
                  </p>
                  <p className="mt-1 text-base text-stone-500">
                    Kilimani, Nairobi
                  </p>
                </div>
                <span className="-rotate-6 rounded border-2 border-brand px-2.5 py-0.5 text-sm font-bold uppercase tracking-wider text-brand">
                  Paid
                </span>
              </div>

              <p className="mt-6 font-mono text-base text-stone-700">
                INV-2026-00014 &middot; 02 Dec 2026
              </p>

              <div className="mt-5 border-y border-dashed border-stone-300 py-5">
                {lines.map((line) => (
                  <div
                    key={line.item}
                    className="flex items-baseline justify-between gap-4 py-1.5"
                  >
                    <p className="text-lg text-stone-950">
                      {line.item}
                      <span className="ml-2 font-mono text-sm text-stone-500">
                        {line.qty}
                      </span>
                    </p>
                    <p className="font-mono text-lg tabular-nums text-stone-950">
                      {line.amount}
                    </p>
                  </div>
                ))}
              </div>

              <dl className="mt-5 space-y-1.5 font-mono text-base text-stone-700">
                <div className="flex justify-between">
                  <dt>Subtotal</dt>
                  <dd className="tabular-nums">2,260.00</dd>
                </div>
                <div className="flex justify-between">
                  <dt>VAT 16%</dt>
                  <dd className="tabular-nums">361.60</dd>
                </div>
              </dl>

              <div className="mt-4 flex items-baseline justify-between">
                <span className="text-lg font-semibold text-stone-950">
                  Total
                </span>
                <span className="font-mono text-3xl font-bold tabular-nums text-stone-950">
                  2,621.60
                </span>
              </div>
            </div>
            <div aria-hidden="true" className="h-4" style={tornEdge} />
          </div>

          {/* Low stock note */}
          <div className="absolute -bottom-8 right-0 z-20 max-w-[260px] -rotate-2 rounded-xl border border-amber-300 bg-amber-100 px-5 py-4 shadow-lg sm:-right-2 lg:right-2">
            <p className="text-sm font-bold uppercase tracking-wider text-amber-900">
              Low stock
            </p>
            <p className="mt-1 text-base leading-snug text-amber-950">
              Cement 50kg: 12 left at Kilimani. Eldoret has 140.
            </p>
          </div>

          <p className="mt-14 text-center text-sm text-stone-500 lg:text-left">
            Sample data. Totals are worked out to the cent.
          </p>
        </div>
      </div>
    </section>
  );
}

export default HeroSection;