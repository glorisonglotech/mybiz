import { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";

const navLinks = [
  { to: "/features", label: "Features" },
  { to: "/pricing", label: "Pricing" },
  { to: "/about", label: "About" },
  { to: "/contact", label: "Contact" },
];

const Navbar = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const navRef = useRef(null);
  const { pathname } = useLocation();

  // Close the mobile menu on outside click or Escape.
  useEffect(() => {
    if (!isMenuOpen) return undefined;

    const handleClickOutside = (event) => {
      if (navRef.current && !navRef.current.contains(event.target)) {
        setIsMenuOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === "Escape") setIsMenuOpen(false);
    };

    document.addEventListener("click", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("click", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isMenuOpen]);

  const close = () => setIsMenuOpen(false);

  return (
    <header ref={navRef} className="sticky top-0 z-50 px-3 pt-3 sm:px-5">
      <nav
        aria-label="Main"
        className="relative mx-auto flex h-16 max-w-6xl items-center justify-between rounded-full border border-stone-200 bg-white/90 pl-6 pr-2.5 shadow-[0_8px_30px_-12px_rgb(28_25_23/0.25)] backdrop-blur"
      >
        <Link
          to="/"
          onClick={close}
          aria-label="MyBiz home"
          className="flex items-baseline text-2xl font-extrabold tracking-tight text-stone-950"
        >
          My<span className="text-brand">Biz</span>
          <span
            aria-hidden="true"
            className="ml-0.5 h-1.5 w-1.5 rounded-full bg-brand"
          />
        </Link>

        {/* Desktop links */}
        <div className="hidden items-center gap-1 md:flex">
          {navLinks.map((link) => {
            const active = pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-4 py-2 text-[17px] font-medium transition-colors ${
                  active
                    ? "bg-stone-100 text-stone-950"
                    : "text-stone-600 hover:bg-stone-100 hover:text-stone-950"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </div>

        {/* Desktop actions */}
        <div className="hidden items-center gap-2 md:flex">
          <Link
            to="/loginpage"
            className="rounded-full px-4 py-2 text-[17px] font-medium text-stone-950 transition-colors hover:text-brand"
          >
            Sign in
          </Link>
          <Link
            to="/signup"
            className="rounded-full bg-brand px-6 py-2.5 text-[17px] font-semibold text-white transition-colors hover:bg-brand-dark"
          >
            Start free
          </Link>
        </div>

        {/* Mobile toggle */}
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-stone-950 text-white md:hidden"
          aria-label={isMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={isMenuOpen}
          aria-controls="mobile-menu"
          onClick={() => setIsMenuOpen((open) => !open)}
        >
          <svg
            className="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            {isMenuOpen ? (
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            ) : (
              <path d="M4 8h16M4 16h16" strokeLinecap="round" />
            )}
          </svg>
        </button>

        {/* Mobile panel */}
        {isMenuOpen && (
          <div
            id="mobile-menu"
            className="absolute inset-x-0 top-[calc(100%+8px)] rounded-3xl border border-stone-200 bg-white p-4 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.35)] md:hidden"
          >
            <div className="flex flex-col">
              {navLinks.map((link) => {
                const active = pathname === link.to;
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    onClick={close}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-2xl px-3 py-3 text-2xl font-bold tracking-tight ${
                      active
                        ? "bg-stone-100 text-stone-950"
                        : "text-stone-700 hover:bg-stone-100"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full ${
                        active ? "bg-brand" : "bg-stone-300"
                      }`}
                    />
                    {link.label}
                  </Link>
                );
              })}
            </div>

            <div className="mt-3 flex flex-col gap-2 border-t border-stone-200 pt-4">
              <Link
                to="/signup"
                onClick={close}
                className="rounded-full bg-brand px-6 py-3.5 text-center text-lg font-semibold text-white hover:bg-brand-dark"
              >
                Start free
              </Link>
              <Link
                to="/loginpage"
                onClick={close}
                className="rounded-full px-6 py-3 text-center text-lg font-semibold text-stone-950 hover:bg-stone-100"
              >
                Sign in
              </Link>
            </div>
          </div>
        )}
      </nav>
    </header>
  );
};

export default Navbar;