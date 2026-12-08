import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import api from "@/lib/api";
import { ROOT_DOMAIN, tenantStorefrontUrl } from "@/lib/tenant";

const inputClass =
  "h-14 w-full rounded-xl border-2 border-transparent bg-stone-100 px-4 text-lg text-stone-950 placeholder:text-stone-400 outline-none transition-colors focus:border-stone-950 focus:bg-white";

const labelClass = "block text-base font-semibold text-stone-950";

export function Signup({ className, ...props }) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
    phone: "",
    businessName: "",
    subdomain: "",
  });

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [subdomainStatus, setSubdomainStatus] = useState("idle"); // idle|checking|available|taken|invalid
  const [subdomainMessage, setSubdomainMessage] = useState("");

  const handleChange = (e) => {
    const { id, value } = e.target;
    setFormData((prev) => ({ ...prev, [id]: value }));
  };

  // Debounced subdomain availability check against the platform.
  useEffect(() => {
    const value = formData.subdomain.trim().toLowerCase();
    if (!value) {
      setSubdomainStatus("idle");
      setSubdomainMessage("");
      return undefined;
    }
    setSubdomainStatus("checking");
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get("/tenant/check-subdomain", { params: { value } });
        setSubdomainStatus(data.available ? "available" : "taken");
        const url = tenantStorefrontUrl(data.subdomain) || data.url;
        setSubdomainMessage(data.available ? `${url} is yours` : data.message || "That address is taken");
      } catch (err) {
        setSubdomainStatus("invalid");
        setSubdomainMessage(err.response?.data?.message || "That address is not valid");
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [formData.subdomain]);

  const fail = (message) => {
    setError(message);
    toast.error(message);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const { name, email, password, confirmPassword, phone, businessName, subdomain } =
      formData;

    if (!name || !email || !password || !confirmPassword || !businessName) {
      fail("Please fill in every required field.");
      return;
    }

    if (subdomain.trim() && subdomainStatus === "taken") {
      fail("That store address is already taken. Pick another one.");
      return;
    }

    if (password.length < 8) {
      fail("Password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      fail("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const response = await api.post("/auth/register", {
        name,
        email,
        password,
        phone,
        businessName,
        ...(subdomain.trim() ? { subdomain: subdomain.trim().toLowerCase() } : {}),
      });

      localStorage.setItem("token", response.data.token);
      localStorage.setItem("user", JSON.stringify(response.data.user));

      toast.success("Account created. Opening your workspace...");
      // A full navigation remounts the auth provider so it loads the new
      // profile with the token we just stored.
      window.location.assign("/dashboard");
    } catch (error) {
      fail(error.response?.data?.message || "Signup failed. Please try again.");
      setLoading(false);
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
          Let&rsquo;s set up your business.
        </h1>
        <p className="mt-3 text-lg text-stone-600">
          One account, one workspace. Free to start, no card needed.
        </p>

        <form onSubmit={handleSubmit} className="mt-9 space-y-6">
          <div>
            <label htmlFor="businessName" className={labelClass}>
              Business name
            </label>
            <input
              id="businessName"
              type="text"
              autoComplete="organization"
              value={formData.businessName}
              onChange={handleChange}
              placeholder="e.g. Mwangaza Hardware"
              required
              className={`mt-2 ${inputClass}`}
            />
          </div>

          <div>
            <label htmlFor="subdomain" className={labelClass}>
              Store address{" "}
              <span className="font-normal text-stone-500">(optional)</span>
            </label>
            <div className="mt-2 flex items-center overflow-hidden rounded-xl border-2 border-transparent bg-stone-100 transition-colors focus-within:border-stone-950 focus-within:bg-white">
              <input
                id="subdomain"
                type="text"
                autoComplete="off"
                value={formData.subdomain}
                onChange={handleChange}
                placeholder="my-store"
                className="h-14 w-full bg-transparent px-4 text-lg text-stone-950 placeholder:text-stone-400 outline-none"
              />
              <span className="whitespace-nowrap pr-4 text-base text-stone-500">
                .{ROOT_DOMAIN}
              </span>
            </div>
            {subdomainMessage && (
              <p
                className={cn(
                  "mt-2 text-sm font-medium",
                  subdomainStatus === "available" ? "text-emerald-700" : "text-red-700"
                )}
              >
                {subdomainStatus === "checking" ? "Checking availability…" : subdomainMessage}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="name" className={labelClass}>
              Your full name
            </label>
            <input
              id="name"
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
              type="email"
              autoComplete="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="you@example.com"
              required
              className={`mt-2 ${inputClass}`}
            />
          </div>

          <div>
            <label htmlFor="phone" className={labelClass}>
              Phone number{" "}
              <span className="font-normal text-stone-500">(optional)</span>
            </label>
            <input
              id="phone"
              type="tel"
              autoComplete="tel"
              value={formData.phone}
              onChange={handleChange}
              placeholder="+254 700 000 000"
              className={`mt-2 ${inputClass}`}
            />
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <label htmlFor="password" className={labelClass}>
                Password
              </label>
              <div className="relative mt-2">
                <input
                  id="password"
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
                  aria-label={showPassword ? "Hide passwords" : "Show passwords"}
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

            <div>
              <label htmlFor="confirmPassword" className={labelClass}>
                Confirm password
              </label>
              <input
                id="confirmPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={formData.confirmPassword}
                onChange={handleChange}
                required
                className={`mt-2 ${inputClass}`}
              />
            </div>

            <p
              id="password-hint"
              className="-mt-3 text-base text-stone-500 sm:col-span-2"
            >
              At least 8 characters.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-4 py-3 text-base font-medium text-red-800"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-brand px-8 py-4 text-lg font-semibold text-white shadow-[0_6px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:bg-brand-dark hover:shadow-[0_4px_0_0_rgb(0_0_0/0.18)] disabled:translate-y-0 disabled:opacity-70 disabled:hover:bg-brand"
          >
            {loading ? "Creating account..." : "Create my account"}
          </button>
        </form>

        <p className="mt-9 text-center text-lg text-stone-600">
          Already have an account?{" "}
          <Link
            to="/loginpage"
            className="font-semibold text-stone-950 underline decoration-brand decoration-2 underline-offset-4 hover:text-brand"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}