import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import api from "@/lib/api";

const inputClass =
  "h-14 w-full rounded-xl border-2 border-transparent bg-stone-100 px-4 text-lg text-stone-950 placeholder:text-stone-400 outline-none transition-colors focus:border-stone-950 focus:bg-white";

const labelClass = "block text-base font-semibold text-stone-950";

export function LoginForm({ className, ...props }) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();

    if (!email || !password) {
      toast.error("Please enter both email and password.");
      return;
    }

    setLoading(true);

    try {
      const result = await login(email.trim(), password);

      if (result.success) {
        toast.success("Signed in. Welcome back.");
        navigate("/dashboard");
      } else {
        toast.error(result.error || "Login failed. Please try again.");
      }
    } catch (error) {
      toast.error("Login failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();

    if (!resetEmail) {
      toast.error("Please enter your email address.");
      return;
    }

    setResetLoading(true);

    try {
      await api.post("/auth/forgot-password", { email: resetEmail });
      toast.success("If that account exists, a reset link is on its way.");
      setIsForgotPasswordOpen(false);
      setResetEmail("");
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Failed to send the reset link. Please try again."
      );
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className={cn("flex flex-col", className)} {...props}>
      <Link
        to="/"
        aria-label="MyBiz home"
        className="mb-8 flex items-baseline self-center text-3xl font-extrabold tracking-tight text-stone-950"
      >
        My<span className="text-brand">Biz</span>
        <span
          aria-hidden="true"
          className="ml-0.5 h-2 w-2 rounded-full bg-brand"
        />
      </Link>

      <div className="rounded-3xl bg-white p-7 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.3)] sm:p-10">
        <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-950">
          Welcome back.
        </h1>
        <p className="mt-3 text-lg text-stone-600">
          Sign in to pick up where you left off.
        </p>

        <form onSubmit={handleLogin} className="mt-9 space-y-6">
          <div>
            <label htmlFor="email" className={labelClass}>
              Email address
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              className={`mt-2 ${inputClass}`}
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="password" className={labelClass}>
                Password
              </label>
              <button
                type="button"
                onClick={() => setIsForgotPasswordOpen(true)}
                className="text-base font-medium text-stone-600 underline decoration-stone-300 underline-offset-4 transition-colors hover:text-stone-950 hover:decoration-stone-950"
              >
                Forgot it?
              </button>
            </div>
            <div className="relative mt-2">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className={`${inputClass} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 transition-colors hover:text-stone-950"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-brand px-8 py-4 text-lg font-semibold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:bg-brand-dark hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)] disabled:translate-y-0 disabled:opacity-70 disabled:hover:bg-brand"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="mt-9 text-center text-lg text-stone-600">
          New to MyBiz?{" "}
          <Link
            to="/signup"
            className="font-semibold text-stone-950 underline decoration-brand decoration-2 underline-offset-4 hover:text-brand"
          >
            Create a free account
          </Link>
        </p>
      </div>

      <Dialog open={isForgotPasswordOpen} onOpenChange={setIsForgotPasswordOpen}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-9">
          <DialogHeader>
            <DialogTitle className="text-3xl font-extrabold tracking-tight text-stone-950">
              Reset your password
            </DialogTitle>
            <DialogDescription className="text-lg text-stone-600">
              Enter your email address and we will send you a link to set a new
              password.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleForgotPassword}>
            <div className="py-5">
              <label htmlFor="reset-email" className={labelClass}>
                Email address
              </label>
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                required
                className={`mt-2 ${inputClass}`}
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <button
                type="button"
                onClick={() => setIsForgotPasswordOpen(false)}
                className="rounded-full px-6 py-3 text-base font-semibold text-stone-950 transition-colors hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetLoading}
                className="rounded-full bg-brand px-7 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-dark disabled:opacity-70"
              >
                {resetLoading ? "Sending..." : "Send reset link"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}