import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  TrendingUp,
  PieChart,
  Map,
  Boxes,
  Package,
  ShoppingCart,
  Tag,
  Briefcase,
  Calendar,
  DollarSign,
  ClipboardList,
  CreditCard,
  Video,
  MessageCircle,
  Headphones,
  Users,
  Brain,
  MapPin,
  Shield,
  FileText,
  History,
  Search,
  BookOpen,
  Layout,
  Settings,
  Monitor,
  Receipt,
  Calculator,
  SlidersHorizontal,
  User,
  Wallet,
  HelpCircle,
  LogOut,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";

const sections = [
  { id: "main", label: "Dashboard" },
  { id: "business", label: "Business" },
  { id: "communication", label: "Communication" },
  { id: "team", label: "Team" },
  { id: "security", label: "Security" },
  { id: "tools", label: "Tools" },
];

const navigationItems = [
  // Dashboard & analytics
  { name: "Overview", href: "/dashboard", icon: BarChart3, section: "main" },
  { name: "Analytics", href: "/dashboard/analytics", icon: TrendingUp, section: "main" },
  { name: "Graphs", href: "/dashboard/graphs", icon: PieChart, section: "main" },
  { name: "Maps", href: "/dashboard/maps", icon: Map, section: "main" },

  // Business operations
  { name: "Inventory", href: "/dashboard/inventory", icon: Boxes, section: "business" },
  { name: "Products", href: "/dashboard/products", icon: Package, section: "business" },
  { name: "E-Commerce", href: "/dashboard/ecommerce", icon: ShoppingCart, section: "business" },
  { name: "Discounts", href: "/dashboard/discounts", icon: Tag, section: "business" },
  { name: "Services", href: "/dashboard/services", icon: Briefcase, section: "business" },
  { name: "Appointments", href: "/dashboard/appointments", icon: Calendar, section: "business" },
  { name: "Finances", href: "/dashboard/finances", icon: DollarSign, section: "business" },
  { name: "Purchasing", href: "/dashboard/purchasing", icon: ClipboardList, section: "business" },
  { name: "Subscriptions", href: "/dashboard/subscriptions", icon: CreditCard, section: "business" },
  { name: "POS Terminal", href: "/dashboard/pos", icon: Monitor, section: "business" },
  { name: "POS Sales", href: "/dashboard/pos/sales", icon: Receipt, section: "business" },
  { name: "Registers", href: "/dashboard/pos/registers", icon: Calculator, section: "business" },
  { name: "POS Reports", href: "/dashboard/pos/reports", icon: BarChart3, section: "business" },
  { name: "POS Settings", href: "/dashboard/pos/settings", icon: SlidersHorizontal, section: "business" },

  // Communication & support
  { name: "Live Sessions", href: "/dashboard/sessions", icon: Video, section: "communication", badge: "New" },
  { name: "Messages", href: "/dashboard/messages", icon: MessageCircle, section: "communication" },
  { name: "Live Support", href: "/dashboard/support", icon: Headphones, section: "communication" },

  // Team & management
  { name: "Team", href: "/dashboard/team", icon: Users, section: "team" },
  { name: "AI Insights", href: "/dashboard/ai-insights", icon: Brain, section: "team" },
  { name: "Locations", href: "/dashboard/locations", icon: MapPin, section: "team" },

  // Security & monitoring
  { name: "Security", href: "/dashboard/security-dashboard", icon: Shield, section: "security", badge: "AI" },

  // Tools & resources
  { name: "Reports", href: "/dashboard/reports", icon: FileText, section: "tools" },
  { name: "History", href: "/dashboard/history", icon: History, section: "tools" },
  { name: "Search", href: "/dashboard/search", icon: Search, section: "tools" },
  { name: "Learning Center", href: "/dashboard/resources", icon: BookOpen, section: "tools" },
  { name: "UI Components", href: "/dashboard/gui", icon: Layout, section: "tools" },
];

const accountItems = [
  { name: "Wallet", href: "/dashboard/wallet", icon: Wallet },
  { name: "Profile", href: "/dashboard/profile", icon: User },
  { name: "Settings", href: "/dashboard/settings", icon: Settings },
  { name: "Help & Support", href: "/dashboard/help", icon: HelpCircle },
];

const getInitials = (name) =>
  (name || "Guest")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

function NavItem({ item, active, collapsed }) {
  const Icon = item.icon;

  return (
    <Link
      to={item.href}
      title={collapsed ? item.name : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-3 rounded-xl py-2.5 text-[15px] font-medium transition-colors",
        collapsed ? "justify-center px-0" : "px-3",
        active
          ? "bg-accent font-semibold text-accent-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
      )}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary"
        />
      )}

      <Icon
        aria-hidden="true"
        className={cn("h-5 w-5 shrink-0", active && "text-primary")}
      />

      {collapsed ? (
        <span className="sr-only">{item.name}</span>
      ) : (
        <>
          <span className="flex-1 truncate">{item.name}</span>
          {item.badge && (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide",
                item.badge === "AI"
                  ? "bg-foreground text-background"
                  : "bg-primary text-primary-foreground"
              )}
            >
              {item.badge}
            </span>
          )}
        </>
      )}

      {collapsed && item.badge && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute right-2.5 top-2 h-2 w-2 rounded-full",
            item.badge === "AI" ? "bg-foreground" : "bg-primary"
          )}
        />
      )}
    </Link>
  );
}

function DashboardSidebar() {
  const { user, isAuthenticated, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const userName = isAuthenticated ? user?.name || "Account" : "Guest";
  const userRole = (user?.role || "user").replace(/_/g, " ");
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  const isActive = (href) =>
    href === "/dashboard"
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`);

  const visibleItems = navigationItems.filter(
    (item) => !item.adminOnly || isAdmin
  );

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  return (
    <aside
      className={cn(
        "sticky top-0 flex h-screen shrink-0 flex-col border-r border-border bg-background transition-[width] duration-300",
        isCollapsed ? "w-[72px]" : "w-[272px]"
      )}
    >
      {/* Wordmark and collapse */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center",
          isCollapsed ? "justify-center" : "justify-between px-5"
        )}
      >
        {!isCollapsed && (
          <Link
            to="/dashboard"
            aria-label="MyBiz dashboard"
            className="flex items-baseline text-2xl font-extrabold tracking-tight text-foreground"
          >
            My<span className="text-primary">Biz</span>
            <span
              aria-hidden="true"
              className="ml-0.5 h-1.5 w-1.5 rounded-full bg-primary"
            />
          </Link>
        )}
        <button
          type="button"
          onClick={() => setIsCollapsed((v) => !v)}
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!isCollapsed}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          {isCollapsed ? (
            <ChevronsRight className="h-5 w-5" aria-hidden="true" />
          ) : (
            <ChevronsLeft className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Navigation */}
      <nav
        aria-label="Dashboard"
        className="flex-1 space-y-6 overflow-y-auto px-3 pb-4 pt-2"
      >
        {sections.map((section) => {
          const items = visibleItems.filter((i) => i.section === section.id);
          if (items.length === 0) return null;

          return (
            <div key={section.id}>
              {isCollapsed ? (
                <div
                  aria-hidden="true"
                  className="mx-3 mb-2 border-t border-border first:hidden"
                />
              ) : (
                <p className="mb-2 px-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  {section.label}
                </p>
              )}
              <div className="space-y-0.5">
                {items.map((item) => (
                  <NavItem
                    key={item.href}
                    item={item}
                    active={isActive(item.href)}
                    collapsed={isCollapsed}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Account */}
      <div className="shrink-0 border-t border-border px-3 pb-3 pt-3">
        <div className="space-y-0.5">
          {accountItems.map((item) => (
            <NavItem
              key={item.href}
              item={item}
              active={isActive(item.href)}
              collapsed={isCollapsed}
            />
          ))}
        </div>

        <div
          className={cn(
            "mt-3 rounded-xl bg-secondary",
            isCollapsed
              ? "flex flex-col items-center gap-2 py-3"
              : "flex items-center gap-3 p-3"
          )}
        >
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
          >
            {getInitials(userName)}
          </div>

          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">
                {userName}
              </p>
              <p className="truncate text-xs capitalize text-muted-foreground">
                {userRole}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Log out"
            title="Log out"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}

export default DashboardSidebar;