import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Search, Settings, LogOut, User, Wallet } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import NotificationCenter from "./NotificationCenter";
import ProfilePicture from "./ProfilePicture";
import ThemeSwitcher from "./ThemeSwitcher";

// Mirrors the sidebar's sections and item names
const PAGES = {
  analytics: { name: "Analytics", section: "Dashboard" },
  graphs: { name: "Graphs", section: "Dashboard" },
  maps: { name: "Maps", section: "Dashboard" },
  inventory: { name: "Inventory", section: "Business" },
  products: { name: "Products", section: "Business" },
  ecommerce: { name: "E-Commerce", section: "Business" },
  discounts: { name: "Discounts", section: "Business" },
  services: { name: "Services", section: "Business" },
  appointments: { name: "Appointments", section: "Business" },
  finances: { name: "Finances", section: "Business" },
  purchasing: { name: "Purchasing", section: "Business" },
  subscriptions: { name: "Subscriptions", section: "Business" },
  sessions: { name: "Live Sessions", section: "Communication" },
  messages: { name: "Messages", section: "Communication" },
  support: { name: "Live Support", section: "Communication" },
  team: { name: "Team", section: "Team" },
  "ai-insights": { name: "AI Insights", section: "Team" },
  locations: { name: "Locations", section: "Team" },
  "security-dashboard": { name: "Security", section: "Security" },
  reports: { name: "Reports", section: "Tools" },
  history: { name: "History", section: "Tools" },
  search: { name: "Search", section: "Tools" },
  resources: { name: "Learning Center", section: "Tools" },
  gui: { name: "UI Components", section: "Tools" },
  wallet: { name: "Wallet", section: "Account" },
  profile: { name: "Profile", section: "Account" },
  settings: { name: "Settings", section: "Account" },
  help: { name: "Help & Support", section: "Account" },
};

const toTitle = (s) =>
  s.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

function getPageMeta(pathname) {
  const [root, page] = pathname.split("/").filter(Boolean);
  if (root !== "dashboard") return null;
  if (!page) return { name: "Overview", section: "Dashboard" };
  return PAGES[page] || { name: toTitle(page), section: "Dashboard" };
}

const menuItem =
  "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground focus:bg-secondary focus:text-foreground";

function DashboardTopbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");

  const meta = getPageMeta(pathname);
  const userName = user?.name || user?.fullName || "Admin";
  const userRole = (user?.role || "user").replace(/_/g, " ");

  const handleSearch = (e) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    navigate(`/dashboard/search?q=${encodeURIComponent(q)}`);
    toast.info(`Searching for: "${q}"`);
  };

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-4 border-b border-border bg-background px-6">
      {/* Page title, styled like the sidebar's section label + active item */}
      {meta && (
        <nav aria-label="Breadcrumb" className="hidden min-w-0 shrink-0 md:block">
          <p className="font-mono text-xs uppercase leading-none tracking-widest text-muted-foreground">
            {meta.section === "Dashboard" ? (
              meta.section
            ) : (
              <Link to="/dashboard" className="transition-colors hover:text-foreground">
                {meta.section}
              </Link>
            )}
          </p>
          <h1 className="mt-1 flex items-baseline truncate text-lg font-extrabold leading-none tracking-tight text-foreground">
            {meta.name}
            <span
              aria-hidden="true"
              className="ml-1 h-1.5 w-1.5 rounded-full bg-primary"
            />
          </h1>
        </nav>
      )}

      {/* Search, same shape as sidebar items */}
      <form
        onSubmit={handleSearch}
        role="search"
        className="relative mx-auto w-full max-w-md flex-1"
      >
        <label htmlFor="topbar-search" className="sr-only">
          Search across modules
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
        />
        <input
          id="topbar-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search across modules"
          className="h-10 w-full rounded-xl  pl-10 pr-3 text-[15px] font-medium text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      </form>

      {/* Actions */}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <ThemeSwitcher />
        <NotificationCenter />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Account menu"
              className={cn(
                "flex items-center gap-3 rounded-xl bg-secondary p-2 transition-colors hover:bg-accent",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary md:pr-4"
              )}
            >
              <ProfilePicture user={user} size="sm" editable={false} />
              <div className="hidden min-w-0 text-left md:block">
                <p className="max-w-[140px] truncate text-sm font-semibold text-foreground">
                  {userName}
                </p>
                <p className="truncate text-xs capitalize text-muted-foreground">
                  {userRole}
                </p>
              </div>
            </button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-56 rounded-xl border-border p-1.5">
            <DropdownMenuItem className={menuItem} onClick={() => navigate("/dashboard/profile")}>
              <User className="h-5 w-5" aria-hidden="true" />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem className={menuItem} onClick={() => navigate("/dashboard/wallet")}>
              <Wallet className="h-5 w-5" aria-hidden="true" />
              Wallet
            </DropdownMenuItem>
            <DropdownMenuItem className={menuItem} onClick={() => navigate("/dashboard/settings")}>
              <Settings className="h-5 w-5" aria-hidden="true" />
              Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className={cn(menuItem, "focus:bg-destructive/10 focus:text-destructive")}
              onClick={handleLogout}
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

export default DashboardTopbar;