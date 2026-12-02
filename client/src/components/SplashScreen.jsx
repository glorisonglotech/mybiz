import React, { useState, useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";

const DEFAULT_STEPS = [
  "Starting MyBiz",
  "Opening your workspace",
  "Connecting to services",
  "Syncing your data",
  "Preparing your dashboard",
];

// Zig-zag torn edge for the bottom of the slip
const tornEdge = {
  backgroundImage:
    "linear-gradient(135deg, #fff 25%, transparent 25%), linear-gradient(225deg, #fff 25%, transparent 25%)",
  backgroundSize: "16px 16px",
};

const SplashScreen = ({
  onComplete,
  duration = 3000,
  customLogo = null,
  title = "MyBiz",
  subtitle = "Your business, on one clear screen.",
  loadingSteps = DEFAULT_STEPS,
}) => {
  const [progress, setProgress] = useState(0); // 0 to 1
  const [visible, setVisible] = useState(true);
  const reduceMotion = useReducedMotion();

  // Keep the latest callback without restarting the timer when the parent re-renders.
  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  // Accept plain strings or { label } objects.
  const steps = useMemo(
    () => loadingSteps.map((s) => (typeof s === "string" ? s : s.label)),
    [loadingSteps]
  );

  // Time-based progress, so it stays accurate on slow devices.
  useEffect(() => {
    const start = performance.now();
    let frame;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      setProgress(p);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration]);

  // Short pause on 100%, then leave.
  const finished = progress >= 1;
  useEffect(() => {
    if (!finished) return undefined;
    const t = setTimeout(() => setVisible(false), 350);
    return () => clearTimeout(t);
  }, [finished]);

  // Esc to skip
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setVisible(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const currentStep = Math.min(steps.length - 1, Math.floor(progress * steps.length));
  const percent = Math.round(progress * 100);

  return (
    <AnimatePresence onExitComplete={() => onCompleteRef.current?.()}>
      {visible && (
        <motion.div
          key="splash"
          role="status"
          aria-live="polite"
          aria-label="Loading MyBiz"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : 0.4 } }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-stone-100 px-5"
        >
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

          <div className="relative flex w-full max-w-sm flex-col items-center">
            {/* Wordmark */}
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: "easeOut" }}
              className="text-center"
            >
              {customLogo || (
                <h1 className="text-6xl font-extrabold tracking-tight text-stone-950 sm:text-7xl">
                  {title === "MyBiz" ? (
                    <>
                      My<span className="text-brand">Biz</span>
                    </>
                  ) : (
                    title
                  )}
                </h1>
              )}
              <p className="mt-3 text-lg text-stone-600">{subtitle}</p>
            </motion.div>

            {/* Setup slip */}
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 24, rotate: 0 }}
              animate={{ opacity: 1, y: 0, rotate: -1.5 }}
              transition={{ duration: 0.6, delay: 0.15, ease: "easeOut" }}
              className="mt-12 w-full"
            >
              <div className="bg-white px-6 pb-6 pt-6 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.35)]">
                <p className="font-mono text-sm uppercase tracking-widest text-stone-500">
                  Setting up
                </p>

                <ul className="mt-4 space-y-2.5">
                  {steps.map((label, index) => {
                    const done = index < currentStep || finished;
                    const active = index === currentStep && !finished;
                    return (
                      <li
                        key={label}
                        className={`flex items-center justify-between gap-4 text-lg transition-colors duration-300 ${
                          done
                            ? "text-stone-950"
                            : active
                            ? "font-semibold text-stone-950"
                            : "text-stone-300"
                        }`}
                      >
                        <span>{label}</span>
                        <span className="flex h-5 w-5 items-center justify-center" aria-hidden="true">
                          {done ? (
                            <svg className="h-5 w-5 text-brand" viewBox="0 0 20 20" fill="currentColor">
                              <path
                                fillRule="evenodd"
                                d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 111.4-1.4l3.8 3.8 6.8-6.8a1 1 0 011.4 0z"
                                clipRule="evenodd"
                              />
                            </svg>
                          ) : active ? (
                            <span className="relative flex h-2.5 w-2.5">
                              {!reduceMotion && (
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-60" />
                              )}
                              <span className="relative h-2.5 w-2.5 rounded-full bg-brand" />
                            </span>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-6 border-t border-dashed border-stone-300 pt-5">
                  <div className="flex items-end justify-between">
                    <span className="text-base text-stone-500">Ready</span>
                    <span className="font-mono text-3xl font-bold tabular-nums text-stone-950">
                      {percent}%
                    </span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-200">
                    <div
                      className="h-full origin-left rounded-full bg-brand"
                      style={{ transform: `scaleX(${progress})` }}
                    />
                  </div>
                </div>
              </div>
              <div aria-hidden="true" className="h-4" style={tornEdge} />
            </motion.div>

            {/* Skip */}
            <button
              type="button"
              onClick={() => setVisible(false)}
              className="mt-10 inline-flex items-center gap-2 text-base font-semibold text-stone-600 transition-colors hover:text-stone-950"
            >
              <span className="border-b-2 border-stone-300 pb-0.5">Skip</span>
              <kbd className="hidden rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-xs text-stone-500 sm:inline">
                Esc
              </kbd>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SplashScreen;