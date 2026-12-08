import React from "react";
import { Link, useLocation } from "react-router-dom";

// Zig-zag torn edge for the bottom of the slip
const tornEdge = {
  backgroundImage:
    "linear-gradient(135deg, #fff 25%, transparent 25%), linear-gradient(225deg, #fff 25%, transparent 25%)",
  backgroundSize: "16px 16px",
};

function NotFound() {
  const { pathname } = useLocation();

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-stone-100 px-5 py-16">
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

      <div className="relative w-full max-w-md">
        <p className="mb-8 text-center text-3xl font-extrabold tracking-tight text-stone-950">
          My<span className="text-green-600">Biz</span>
          <span aria-hidden="true" className="ml-1 inline-block h-2 w-2 rounded-full bg-green-600" />
        </p>

        {/* The slip */}
        <div className="rotate-[-1.5deg]">
          <div className="bg-white px-7 pb-8 pt-8 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.35)]">
            <div className="flex items-start justify-between">
              <p className="font-mono text-sm uppercase tracking-widest text-stone-500">
                Page lookup
              </p>
              <span className="-rotate-6 rounded border-2 border-red-600 px-2.5 py-0.5 text-sm font-bold uppercase tracking-wider text-red-600">
                Not found
              </span>
            </div>

            <h1 className="mt-6 text-7xl font-extrabold leading-none tracking-tight text-stone-950">
              404
            </h1>
            <p className="mt-3 text-xl text-stone-700">
              We couldn&rsquo;t find that page.
            </p>

            <div className="mt-6 border-y border-dashed border-stone-300 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-base text-stone-500">You asked for</span>
                <span className="min-w-0 break-all text-right font-mono text-base text-stone-950">
                  {pathname}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-4">
                <span className="text-base text-stone-500">On file</span>
                <span className="font-mono text-base text-stone-950">0 pages</span>
              </div>
            </div>

            <p className="mt-5 text-base text-stone-600">
              The link may be old, or the address may have a typo. Nothing was charged.
            </p>

            <Link
              to="/"
              className="mt-7 block rounded-full bg-green-600 px-8 py-4 text-center text-lg font-semibold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:bg-green-700 hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)]"
            >
              Back to the home page
            </Link>

            <nav aria-label="Helpful pages" className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-base font-semibold">
              {[
                { to: "/features", label: "Features" },
                { to: "/pricing", label: "Pricing" },
                { to: "/contact", label: "Contact us" },
              ].map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className="text-stone-950 underline decoration-green-600 decoration-2 underline-offset-4 hover:text-green-700"
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>
          <div aria-hidden="true" className="h-4" style={tornEdge} />
        </div>
      </div>
    </main>
  );
}

export default NotFound;