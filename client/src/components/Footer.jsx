import React from "react";
import { Link } from "react-router-dom";

const groups = [
  {
    title: "Product",
    links: [
      { to: "/features", label: "Features" },
      { to: "/pricing", label: "Pricing" },
      { to: "/signup", label: "Create an account" },
      { to: "/loginpage", label: "Sign in" },
    ],
  },
  {
    title: "Company",
    links: [
      { to: "/about", label: "About us" },
      { to: "/contact", label: "Contact" },
      { to: "/contact", label: "Request a demo" },
    ],
  },
  {
    title: "Legal",
    links: [
      { to: "/privacy", label: "Privacy policy" },
      { to: "/terms", label: "Terms of service" },
    ],
  },
];

const Footer = () => {
  return (
    <footer className="relative overflow-hidden bg-stone-950 text-stone-300">
      <div className="mx-auto max-w-6xl px-5 pt-20 sm:px-8">
        {/* Closing pitch */}
        <div className="flex flex-col gap-8 border-b border-stone-800 pb-16 lg:flex-row lg:items-end lg:justify-between">
          <h2 className="max-w-2xl text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-5xl">
            Close the notebook.
            <br />
            <span className="text-stone-500">Open the whole business.</span>
          </h2>
          <Link
            to="/signup"
            className="self-start rounded-full bg-white px-8 py-4 text-lg font-semibold text-stone-950 transition-colors hover:bg-brand hover:text-white lg:self-auto"
          >
            Start free
          </Link>
        </div>

        {/* Links */}
        <div className="grid gap-12 py-14 lg:grid-cols-[1.2fr_2fr]">
          <p className="max-w-sm text-lg leading-relaxed text-stone-400">
            Stock, orders, appointments, invoices and your team in one
            workspace, made for businesses that have outgrown a spreadsheet.
          </p>

          <nav
            aria-label="Footer"
            className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-3"
          >
            {groups.map((group) => (
              <div key={group.title}>
                <p className="font-mono text-sm uppercase tracking-widest text-stone-500">
                  {group.title}
                </p>
                <ul className="mt-4 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={`${group.title}-${link.label}`}>
                      <Link
                        to={link.to}
                        className="text-lg text-stone-200 transition-colors hover:text-brand"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        {/* Fine print */}
        <div className="flex flex-col gap-2 border-t border-stone-800 py-6 text-base text-stone-500 sm:flex-row sm:justify-between">
          <p>© {new Date().getFullYear()} MyBiz. All rights reserved.</p>
          <p>Made in Nairobi, Kenya</p>
        </div>
      </div>

      {/* Oversized wordmark, cropped at the bottom edge */}
      <Link
        to="/"
        aria-label="MyBiz home"
        className="block select-none overflow-hidden text-center"
      >
        <span
          aria-hidden="true"
          className="block translate-y-[28%] text-[26vw] font-black leading-[0.8] tracking-tighter text-stone-900 sm:text-[20vw] lg:text-[240px]"
        >
          My<span className="text-brand/30">Biz</span>
        </span>
      </Link>
    </footer>
  );
};

export default Footer;