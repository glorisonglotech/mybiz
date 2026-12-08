import { useState, useEffect, useRef } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useCustomerAuth } from "@/context/CustomerAuthContext";

const inputClass =
  "h-14 w-full rounded-xl border-2 border-transparent bg-stone-100 px-4 text-lg text-stone-950 placeholder:text-stone-400 outline-none transition-colors focus:border-stone-950 focus:bg-white";
const labelClass = "block text-base font-semibold text-stone-950";

const ClientLogin = () => {
  const navigate = useNavigate();
  const { inviteCode } = useParams();
  const { login, customer, isAuthenticated, loading } = useCustomerAuth();
  const hasRedirected = useRef(false);

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [storeName, setStoreName] = useState("");
  const [formData, setFormData] = useState({ email: "", password: "" });

  const storeUrl = inviteCode ? `/client/store/${inviteCode}` : "/client/store";

  // The store's real name, if we can find it
  useEffect(() => {
    if (!inviteCode) return;
    let cancelled = false;
    api
      .get(`/public/store-owner/${inviteCode}`)
      .then((res) => {
        if (!cancelled) setStoreName(res.data.businessName || res.data.name || "");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [inviteCode]);

  // Already signed in: go straight to the store, once
  useEffect(() => {
    if (!hasRedirected.current && !loading && isAuthenticated && customer) {
      hasRedirected.current = true;
      navigate(storeUrl, { replace: true });
    }
  }, [loading, isAuthenticated, customer, storeUrl, navigate]);

  const handleChange = (e) =>
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const result = await login(formData);

      if (result.success) {
        toast.success(`Welcome back${result.customer?.name ? `, ${result.customer.name}` : ""}.`);
        // Give the auth state a moment to settle before leaving
        await new Promise((resolve) => setTimeout(resolve, 400));
        navigate(storeUrl, { replace: true });
      } else {
        toast.error(result.error || "Login failed.");
      }
    } catch (error) {
      console.error("Login error:", error);
      toast.error("Login failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
        <p role="status" className="text-lg text-stone-600">
          Loading...
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-md">
        <p className="mb-8 text-center text-3xl font-extrabold tracking-tight text-stone-950">
          {storeName || "Sign in"}
          <span aria-hidden="true" className="ml-1 inline-block h-2 w-2 rounded-full bg-green-600" />
        </p>

        <div className="rounded-3xl bg-white p-7 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.3)] sm:p-10">
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-950">
            Welcome back.
          </h1>
          <p className="mt-3 text-lg text-stone-600">
            {storeName ? `Sign in to keep shopping at ${storeName}.` : "Sign in to keep shopping."}
          </p>

          <form onSubmit={handleSubmit} className="mt-9 space-y-6">
            <div>
              <label htmlFor="email" className={labelClass}>
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={handleChange}
                required
                className={`mt-2 ${inputClass}`}
              />
            </div>

            <div>
              <label htmlFor="password" className={labelClass}>
                Password
              </label>
              <div className="relative mt-2">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={formData.password}
                  onChange={handleChange}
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
              disabled={isLoading}
              className="w-full rounded-full bg-green-600 px-8 py-4 text-lg font-semibold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:bg-green-700 hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)] disabled:translate-y-0 disabled:opacity-70"
            >
              {isLoading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          {inviteCode && (
            <p className="mt-9 text-center text-lg text-stone-600">
              New here?{" "}
              <Link
                to={`/client/signup/${inviteCode}`}
                className="font-semibold text-stone-950 underline decoration-green-600 decoration-2 underline-offset-4 hover:text-green-700"
              >
                Create an account
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default ClientLogin;