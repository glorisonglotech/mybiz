import { useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import api from "@/lib/api";

const inputClass =
  "h-12 w-full rounded-md border border-neutral-300 bg-white px-3 text-lg text-neutral-950 outline-none transition-colors focus:border-brand";

export function Signup({ className, ...props }) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
    phone: "",
    businessName: "",
  });

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleChange = (e) => {
    const { id, value } = e.target;
    setFormData((prev) => ({ ...prev, [id]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const { name, email, password, confirmPassword, phone, businessName } =
      formData;

    if (!name || !email || !password || !confirmPassword || !businessName) {
      setError("Please fill in every required field.");
      toast.error("Please fill in every required field.");
      setLoading(false);
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      toast.error("Password must be at least 8 characters long.");
      setLoading(false);
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      toast.error("Passwords do not match.");
      setLoading(false);
      return;
    }

    try {
      const response = await api.post("/auth/register", {
        name,
        email,
        password,
        phone,
        businessName,
      });

      localStorage.setItem("token", response.data.token);
      localStorage.setItem("user", JSON.stringify(response.data.user));

      toast.success("Account created. Opening your workspace...");
      // A full navigation remounts the auth provider so it loads the new
      // profile with the token we just stored.
      window.location.assign("/dashboard");
    } catch (error) {
      const message =
        error.response?.data?.message || "Signup failed. Please try again.";
      setError(message);
      toast.error(message);
      setLoading(false);
    }
  };

  return (
    <div className={cn("flex flex-col", className)} {...props}>
      <Link to="/" className="mb-8 flex items-center gap-2.5 self-center">
        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand text-lg font-bold text-white">
          M
        </span>
        <span className="text-2xl font-bold tracking-tight text-neutral-950">
          My<span className="text-brand">Biz</span>
        </span>
      </Link>

      <div className="rounded-lg border border-neutral-200 bg-white p-8">
        <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
          Create your account
        </h1>
        <p className="mt-2 text-lg text-neutral-600">
          One account creates your business workspace, free to start.
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label htmlFor="name" className="block text-base font-medium text-neutral-900">
              Your full name *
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
            <label htmlFor="businessName" className="block text-base font-medium text-neutral-900">
              Business name *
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
            <label htmlFor="email" className="block text-base font-medium text-neutral-900">
              Email address *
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
            <label htmlFor="phone" className="block text-base font-medium text-neutral-900">
              Phone number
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

          <div>
            <label htmlFor="password" className="block text-base font-medium text-neutral-900">
              Password *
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
                className={`${inputClass} pr-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-900"
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            <p className="mt-1.5 text-base text-neutral-500">
              At least 8 characters.
            </p>
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-base font-medium text-neutral-900">
              Confirm password *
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

          {error && (
            <p role="alert" className="text-base font-medium text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-brand px-6 py-3.5 text-lg font-semibold text-white transition-colors hover:bg-brand-dark disabled:opacity-70"
          >
            {loading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-7 border-t border-neutral-200 pt-6 text-lg text-neutral-700">
          Already have an account?{" "}
          <Link to="/loginpage" className="font-semibold text-brand hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
