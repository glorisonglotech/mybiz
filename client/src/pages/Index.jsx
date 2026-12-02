import React from "react";
import { Link } from "react-router-dom";
import Footer from "@/components/Footer";
import HeroSection from "@/components/HeroSection";
import Navbar from "@/components/Navbar";
import Features from "@/components/Features";
import UseCasesSection from "@/components/UseCasesSection";

const steps = [
  {
    title: "Create your business",
    description:
      "Sign up with your name, business name and phone number. Your workspace is created immediately, with Kenyan Shillings and 16% VAT ready.",
  },
  {
    title: "Add what you sell",
    description:
      "Enter products for a shop, services for a salon or clinic, or both. Stock levels, prices and booking slots are yours to set.",
  },
  {
    title: "Run the day from one screen",
    description:
      "Take orders, book appointments, issue invoices and record expenses. The dashboard shows what happened and what is still outstanding.",
  },
];

function Index() {
  return (
    <div className="min-h-screen bg-white">
      <Navbar />
      <main>
        <HeroSection />

        <Features limit={6} />

        {/* How it works */}
        <section className="border-t border-neutral-200 bg-white py-20 lg:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-3xl">
              <p className="text-[15px] font-semibold uppercase tracking-[0.14em] text-brand">
                Getting started
              </p>
              <h2 className="mt-5 text-4xl font-bold tracking-tight text-neutral-950">
                Three steps to your first invoice
              </h2>
            </div>

            <div className="mt-14 grid grid-cols-1 gap-10 md:grid-cols-3">
              {steps.map((step, index) => (
                <div key={step.title} className="border-t-2 border-neutral-950 pt-6">
                  <p className="text-base font-semibold text-brand">
                    Step {index + 1}
                  </p>
                  <h3 className="mt-3 text-2xl font-semibold text-neutral-950">
                    {step.title}
                  </h3>
                  <p className="mt-3 text-lg leading-relaxed text-neutral-700">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <UseCasesSection />

        {/* Closing */}
        <section className="border-t border-neutral-200 bg-white py-20 lg:py-24">
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <h2 className="text-4xl font-bold tracking-tight text-neutral-950">
              Start with one module. Grow into all of them.
            </h2>
            <p className="mt-5 text-xl leading-relaxed text-neutral-700">
              Create your account, add your business details and invite your
              team. The free plan needs no card and no sales call.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/signup"
                className="rounded-md bg-brand px-7 py-3.5 text-center text-lg font-semibold text-white transition-colors hover:bg-brand-dark"
              >
                Create a free account
              </Link>
              <Link
                to="/pricing"
                className="rounded-md border border-neutral-300 px-7 py-3.5 text-center text-lg font-semibold text-neutral-950 transition-colors hover:border-neutral-950"
              >
                Compare plans
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

export default Index;
