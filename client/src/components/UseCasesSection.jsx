import React, { useState } from "react";
import { Link } from "react-router-dom";

const allModules = [
  "Inventory",
  "Orders",
  "Purchasing",
  "Services",
  "Appointments",
  "Customers",
  "Invoicing",
  "Expenses",
  "Reports",
  "Team",
];

const useCases = [
  {
    title: "Shops and retail",
    description:
      "Keep shelf and back-room stock honest, ring up orders and see which products actually move.",
    modules: ["Inventory", "Orders", "Purchasing"],
  },
  {
    title: "Salons and studios",
    description:
      "Publish the service list, assign the staff member and stop juggling bookings in a notebook.",
    modules: ["Services", "Appointments", "Customers"],
  },
  {
    title: "Clinics and practices",
    description:
      "Manage appointments and customer records next to invoicing, with access limited by role.",
    modules: ["Appointments", "Invoicing", "Team"],
  },
  {
    title: "Service businesses",
    description:
      "Quote, invoice and track expenses for every job, and keep a clear record of what was paid.",
    modules: ["Invoicing", "Expenses", "Reports"],
  },
];

const UseCasesSection = () => {
  const [active, setActive] = useState(0);
  const current = useCases[active];

  return (
    <section className="bg-white py-20 lg:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <h2 className="max-w-3xl text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-950 sm:text-5xl">
          Same app. <span className="text-stone-400">Shaped to your trade.</span>
        </h2>
        <p className="mt-6 max-w-xl text-xl leading-relaxed text-stone-700">
          Start with the pieces you need today and switch the rest on as you
          grow.
        </p>

        <div className="mt-14 grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Business types */}
          <div
            role="tablist"
            aria-label="Business type"
            className="lg:col-span-6"
          >
            {useCases.map((useCase, index) => {
              const isActive = index === active;
              return (
                <button
                  key={useCase.title}
                  type="button"
                  role="tab"
                  id={`usecase-tab-${index}`}
                  aria-selected={isActive}
                  aria-controls="usecase-panel"
                  onClick={() => setActive(index)}
                  className="group flex w-full items-center gap-4 border-b border-stone-200 py-5 text-left first:border-t"
                >
                  <span
                    aria-hidden="true"
                    className={`h-3 w-3 shrink-0 rounded-full transition-colors ${
                      isActive
                        ? "bg-brand"
                        : "bg-stone-300 group-hover:bg-stone-400"
                    }`}
                  />
                  <span
                    className={`text-3xl font-bold tracking-tight transition-colors sm:text-4xl ${
                      isActive
                        ? "text-stone-950"
                        : "text-stone-400 group-hover:text-stone-600"
                    }`}
                  >
                    {useCase.title}
                  </span>
                </button>
              );
            })}

            <Link
              to="/features"
              className="group mt-8 inline-flex items-center gap-2 text-lg font-semibold text-stone-950"
            >
              <span className="border-b-2 border-stone-950 pb-0.5">
                See the full feature list
              </span>
              <span
                aria-hidden="true"
                className="transition-transform group-hover:translate-x-1"
              >
                →
              </span>
            </Link>
          </div>

          {/* Workspace panel */}
          <div
            role="tabpanel"
            id="usecase-panel"
            aria-labelledby={`usecase-tab-${active}`}
            className="lg:col-span-6"
          >
            <div className="rounded-2xl bg-stone-100 p-6 sm:p-8">
              <p className="text-xl leading-relaxed text-stone-800">
                {current.description}
              </p>

              <p className="mt-8 font-mono text-sm uppercase tracking-widest text-stone-500">
                Switched on for you
              </p>
              <ul className="mt-4 divide-y divide-stone-200 rounded-xl bg-white px-5">
                {allModules.map((name) => {
                  const on = current.modules.includes(name);
                  return (
                    <li
                      key={name}
                      className="flex items-center justify-between py-3"
                    >
                      <span
                        className={`text-lg transition-colors ${
                          on ? "font-semibold text-stone-950" : "text-stone-400"
                        }`}
                      >
                        {name}
                      </span>
                      <span
                        aria-label={on ? "On" : "Off"}
                        className={`relative h-6 w-11 rounded-full transition-colors ${
                          on ? "bg-brand" : "bg-stone-300"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                            on ? "left-[22px]" : "left-0.5"
                          }`}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default UseCasesSection;