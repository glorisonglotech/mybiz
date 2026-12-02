import React from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Link } from "react-router-dom";
import glorison from "@/assets/glorison.jpg";
import dan from "@/assets/dan.jpg";

const values = [
  {
    title: "Customer first",
    description:
      "Every module starts from a task a business owner does every week, not from a feature list.",
  },
  {
    title: "Trust by default",
    description:
      "Business data is isolated per account, permissions are enforced on the server and actions are logged.",
  },
  {
    title: "Clarity over clutter",
    description:
      "Numbers should be easy to read and easy to act on. If a screen does not help you decide, it does not ship.",
  },
  {
    title: "Say what is true",
    description:
      "We would rather ship one working workflow than announce ten that are still being built.",
  },
];

const principles = [
  {
    title: "One workspace, real data",
    description:
      "Inventory, orders, appointments, invoicing and team management share the same records, so nothing is typed twice.",
  },
  {
    title: "Built for local operations",
    description:
      "Kenyan Shillings and 16% VAT are sensible defaults, and invoice totals are calculated to the cent.",
  },
  {
    title: "Grows with the team",
    description:
      "Start alone, add managers and staff, then add locations as the business expands.",
  },
  {
    title: "Honest about limits",
    description:
      "If something is not available yet, we say so instead of showing a screen that does nothing.",
  },
];

const team = [
  {
    name: "Daniel Ndk",
    role: "CEO and founder",
    image: dan,
    bio: "Leads product direction and works directly with businesses on how MyBiz should fit their day-to-day operations.",
  },
  {
    name: "Glorison Ouma",
    role: "CTO and co-founder",
    image: glorison,
    bio: "Owns the platform architecture, from data isolation between businesses to the reliability of the money modules.",
  },
];

function About() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      {/* Hero */}
      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
          <p className="text-[15px] font-semibold uppercase tracking-[0.14em] text-brand">
            About MyBiz
          </p>
          <h1 className="mt-6 max-w-4xl text-[42px] font-bold leading-[1.08] tracking-tight text-neutral-950 sm:text-5xl lg:text-[56px]">
            Business software that tells the truth about your numbers.
          </h1>
          <p className="mt-7 max-w-2xl text-xl leading-relaxed text-neutral-700">
            MyBiz is a single workspace for the stock, sales, bookings and money
            that keep a business running. We build for owners who need a clear
            answer today, not an enterprise rollout next year.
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
              Get in touch
            </Link>
          </div>
        </div>
      </section>

      {/* Mission and vision */}
      <section className="border-b border-neutral-200 bg-white py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 sm:px-8 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-brand">
              Our mission
            </h2>
            <p className="mt-4 text-2xl leading-relaxed text-neutral-900">
              Give small and growing businesses the operational clarity larger
              companies take for granted: one place to see stock, orders,
              bookings, invoices and team activity without stitching together
              spreadsheets.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-brand">
              Our vision
            </h2>
            <p className="mt-4 text-2xl leading-relaxed text-neutral-900">
              A single workspace a business can grow into rather than outgrow —
              adding locations, staff and modules as it scales, with the same
              records and the same rules throughout.
            </p>
          </div>
        </div>
      </section>

      {/* Values */}
      <section className="border-b border-neutral-200 bg-neutral-50 py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            What we hold to
          </h2>
          <p className="mt-4 max-w-2xl text-xl leading-relaxed text-neutral-700">
            Four principles shape what we build and what we refuse to ship.
          </p>

          <div className="mt-12 grid grid-cols-1 gap-x-16 sm:grid-cols-2">
            {values.map((value, index) => (
              <div key={value.title} className="border-t border-neutral-300 py-7">
                <p className="text-base font-semibold text-brand">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h3 className="mt-2 text-xl font-semibold text-neutral-950">
                  {value.title}
                </h3>
                <p className="mt-2 text-lg leading-relaxed text-neutral-700">
                  {value.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How we build */}
      <section className="border-b border-neutral-200 bg-white py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            How MyBiz is put together
          </h2>
          <p className="mt-4 max-w-2xl text-xl leading-relaxed text-neutral-700">
            The decisions behind the product, in plain terms.
          </p>

          <div className="mt-12 grid grid-cols-1 gap-x-16 sm:grid-cols-2">
            {principles.map((principle) => (
              <div
                key={principle.title}
                className="border-l-2 border-brand py-2 pl-6"
              >
                <h3 className="text-xl font-semibold text-neutral-950">
                  {principle.title}
                </h3>
                <p className="mt-2 text-lg leading-relaxed text-neutral-700">
                  {principle.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Team */}
      <section className="border-b border-neutral-200 bg-white py-20">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
            Who you are working with
          </h2>
          <p className="mt-4 max-w-2xl text-xl leading-relaxed text-neutral-700">
            A small team, close to the product and to the businesses using it.
          </p>

          <div className="mt-12 grid grid-cols-1 gap-10 sm:grid-cols-2">
            {team.map((member) => (
              <div key={member.name} className="border-t border-neutral-200 pt-7">
                <div className="flex items-center gap-4">
                  <img
                    src={member.image}
                    alt={member.name}
                    className="h-16 w-16 rounded-full object-cover"
                  />
                  <div>
                    <h3 className="text-xl font-semibold text-neutral-950">
                      {member.name}
                    </h3>
                    <p className="text-base font-medium text-brand">
                      {member.role}
                    </p>
                  </div>
                </div>
                <p className="mt-4 text-lg leading-relaxed text-neutral-700">
                  {member.bio}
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
            Want to see whether MyBiz fits?
          </h2>
          <p className="mt-5 text-xl leading-relaxed text-neutral-700">
            Create a free account and try it with your own products and services,
            or talk to us about your workflow first.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/signup"
              className="rounded-md bg-brand px-7 py-3.5 text-center text-lg font-semibold text-white transition-colors hover:bg-brand-dark"
            >
              Create a free account
            </Link>
            <Link
              to="/contact"
              className="rounded-md border border-neutral-300 px-7 py-3.5 text-center text-lg font-semibold text-neutral-950 transition-colors hover:border-neutral-950"
            >
              Contact us
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default About;
