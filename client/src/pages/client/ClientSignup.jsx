import { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useCustomerAuth } from "@/context/CustomerAuthContext";

const inputClass =
  "h-14 w-full rounded-xl border-2 border-transparent bg-stone-100 px-4 text-lg text-stone-950 placeholder:text-stone-400 outline-none transition-colors focus:border-stone-950 focus:bg-white";
const labelClass = "block text-base font-semibold text-stone-950";

const ClientSignup = () => {
  const { inviteCode } = useParams();
  const navigate = useNavigate();
  const { register, customer, isAuthenticated, loading: authLoading } = useCustomerAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [store, setStore] = useState({ businessName: "", ownerName: "" });
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
  });

  // No invite, no signup
  useEffect(() => {
    if (!inviteCode) {
      toast.error("This sign-up link is missing its invite code.");
      navigate("/");
    }
  }, [inviteCode, navigate]);

  // Show who the invitation is from
  useEffect(() => {
    if (!inviteCode) return;
    let cancelled = false;
    api
      .get(`/public/store-owner/${inviteCode}`)
      .then((res) => {
        if (!cancelled) {
          setStore({
            businessName: res.data.businessName || res.data.name || "",
            ownerName: res.data.name || "",
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [inviteCode]);

  // Already signed in: go to the store
  useEffect(() => {
    if (!authLoading && isAuthenticated && customer) {
      navigate(inviteCode ? `/client/store/${inviteCode}` : "/client/store", { replace: true });
    }
  }, [authLoading, isAuthenticated, customer, inviteCode, navigate]);

  const handleChange = (e) =>
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const result = await register({ ...formData, inviteCode });

      if (result.success) {
        toast.success(
          store.businessName
            ? `Welcome! You can now shop at ${store.businessName}.`
            : "Welcome! Your account is ready."
        );
        // Give the auth state a moment to settle before leaving
        await new Promise((resolve) => setTimeout(resolve, 400));
        navigate(`/client/store/${inviteCode}`, { replace: true });
      } else {
        toast.error(result.error || "We couldn't create your account.");
      }
    } catch (error) {
      console.error("Registration error:", error);
      toast.error("We couldn't create your account. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  if (authLoading) {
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
          {store.businessName || "Join the store"}
          <span aria-hidden="true" className="ml-1 inline-block h-2 w-2 rounded-full bg-green-600" />
        </p>

        <div className="rounded-3xl bg-white p-7 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.3)] sm:p-10">
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-950">
            You&rsquo;re invited.
          </h1>
          <p className="mt-3 text-lg text-stone-600">
            {store.ownerName && store.businessName
              ? `${store.ownerName} invited you to shop at ${store.businessName}. Make an account to get started.`
              : "Make an account to start shopping."}
          </p>

          <form onSubmit={handleSubmit} className="mt-9 space-y-6">
            <div>
              <label htmlFor="name" className={labelClass}>
                Full name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                autoComplete="name"
                value={formData.name}
                onChange={handleChange}
                required
                className={`mt-2 ${inputClass}`}
              />
            </div>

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
              <label htmlFor="phone" className={labelClass}>
                Phone number
              </label>
              <input
                id="phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                placeholder="+254 712 345 678"
                value={formData.phone}
                onChange={handleChange}
                required
                className={`mt-2 ${inputClass}`}
              />
            </div>

            <div>
              <label htmlFor="password" className={labelClass}>
                Create a password
              </label>
              <div className="relative mt-2">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={formData.password}
                  onChange={handleChange}
                  required
                  minLength={8}
                  aria-describedby="password-hint"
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
              <p id="password-hint" className="mt-1.5 text-base text-stone-500">
                At least 8 characters.
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-full bg-green-600 px-8 py-4 text-lg font-semibold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:bg-green-700 hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)] disabled:translate-y-0 disabled:opacity-70"
            >
              {isLoading ? "Creating your account..." : "Create my account"}
            </button>

            <p className="text-center text-base text-stone-500">
              By signing up you agree to the{" "}
              <Link to="/terms" target="_blank" className="font-semibold text-stone-950 underline underline-offset-4">
                Terms
              </Link>{" "}
              and{" "}
              <Link to="/privacy" target="_blank" className="font-semibold text-stone-950 underline underline-offset-4">
                Privacy policy
              </Link>
              .
            </p>
          </form>

          <p className="mt-9 text-center text-lg text-stone-600">
            Already have an account?{" "}
            <Link
              to={`/client/login/${inviteCode}`}
              className="font-semibold text-stone-950 underline decoration-green-600 decoration-2 underline-offset-4 hover:text-green-700"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default ClientSignup;