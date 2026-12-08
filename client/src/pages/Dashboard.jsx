import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  TrendingUp,
  TrendingDown,
  Package,
  ShoppingCart,
  Calendar,
  DollarSign,
  Users,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  BarChart3,
  FileText,
  Tag,
  Briefcase,
  Download,
  ArrowUpRight,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import api from "@/lib/api";
import CommunicationHub from "@/components/CommunicationHub";

const REFRESH_MS = 30000;

const quickActions = [
  { name: "Add product", icon: Package, path: "/dashboard/products" },
  { name: "Add service", icon: Briefcase, path: "/dashboard/services" },
  { name: "Appointments", icon: Calendar, path: "/dashboard/appointments" },
  { name: "Create discount", icon: Tag, path: "/dashboard/discounts" },
  { name: "View analytics", icon: BarChart3, path: "/dashboard/analytics" },
  { name: "View reports", icon: FileText, path: "/dashboard/reports" },
];

/* -------------------- Dashboard data -------------------- */

const emptyStats = () => [
  {
    title: "Total revenue",
    value: "KES 0",
    change: null,
    trend: "neutral",
    icon: DollarSign,
    description: "All transactions",
  },
  {
    title: "Total orders",
    value: "0",
    change: null,
    trend: "neutral",
    icon: ShoppingCart,
    description: "All orders",
  },
  {
    title: "Active customers",
    value: "0",
    change: null,
    trend: "neutral",
    icon: Users,
    description: "Total customers",
  },
  {
    title: "Appointments today",
    value: "0",
    change: null,
    trend: "neutral",
    icon: Calendar,
    description: "0 total",
  },
];

const monthIndex = (date) => date.getFullYear() * 12 + date.getMonth();

const pctChange = (current, previous) =>
  previous > 0
    ? Number((((current - previous) / previous) * 100).toFixed(1))
    : null;

const formatChange = (pct) =>
  pct === null ? null : `${pct > 0 ? "+" : ""}${pct}%`;

const trendOf = (pct) =>
  pct === null ? "neutral" : pct >= 0 ? "up" : "down";

async function fetchDashboardData() {
  try {
    const token = localStorage.getItem("token");
    if (!token) return null;

    const headers = {
      Authorization: `Bearer ${token}`,
    };

    const [ordersRes, transactionsRes, appointmentsRes, customersRes] =
      await Promise.allSettled([
        api.get("/orders", { headers }),
        api.get("/transactions", { headers }),
        api.get("/appointments", { headers }),
        api.get("/messages/customers", { headers }),
      ]);

    const list = (res) =>
      res.status === "fulfilled" && Array.isArray(res.value?.data)
        ? res.value.data
        : [];

    const orders = list(ordersRes);
    const transactions = list(transactionsRes);
    const appointments = list(appointmentsRes);

    const customers =
      customersRes.status === "fulfilled"
        ? customersRes.value?.data?.customers || []
        : [];

    const now = new Date();
    const thisMonth = monthIndex(now);
    const lastMonth = thisMonth - 1;

    const amountOf = (transaction) => Number(transaction.amount) || 0;

    const dateOf = (item) => new Date(item.createdAt || item.date);

    const totalRevenue = transactions.reduce(
      (sum, transaction) => sum + amountOf(transaction),
      0
    );

    const revenueThis = transactions
      .filter((transaction) => monthIndex(dateOf(transaction)) === thisMonth)
      .reduce((sum, transaction) => sum + amountOf(transaction), 0);

    const revenueLast = transactions
      .filter((transaction) => monthIndex(dateOf(transaction)) === lastMonth)
      .reduce((sum, transaction) => sum + amountOf(transaction), 0);

    const revenuePct = pctChange(revenueThis, revenueLast);

    const ordersThis = orders.filter(
      (order) => monthIndex(dateOf(order)) === thisMonth
    ).length;

    const ordersLast = orders.filter(
      (order) => monthIndex(dateOf(order)) === lastMonth
    ).length;

    const ordersPct = pctChange(ordersThis, ordersLast);

    const start = new Date(now);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    const appointmentsToday = appointments.filter((appointment) => {
      const when = new Date(appointment.time || appointment.date);
      return when >= start && when < end;
    }).length;

    return [
      {
        title: "Total revenue",
        value: `KES ${totalRevenue.toLocaleString()}`,
        change: formatChange(revenuePct),
        trend: trendOf(revenuePct),
        icon: DollarSign,
        description: revenuePct === null ? "All transactions" : "vs. last month",
      },
      {
        title: "Total orders",
        value: orders.length.toString(),
        change: formatChange(ordersPct),
        trend: trendOf(ordersPct),
        icon: ShoppingCart,
        description: ordersPct === null ? "All orders" : "vs. last month",
      },
      {
        title: "Active customers",
        value: customers.length.toString(),
        change: null,
        trend: "neutral",
        icon: Users,
        description: "Total customers",
      },
      {
        title: "Appointments today",
        value: appointmentsToday.toString(),
        change: null,
        trend: "neutral",
        icon: Calendar,
        description: `${appointments.length} total appointments`,
      },
    ];
  } catch (error) {
    console.error("Error fetching dashboard data:", error);
    return emptyStats();
  }
}

/* -------------------- Reusable pieces -------------------- */

// `onDark` is for pills that sit on a black card: always white text there.
function ChangePill({ change, trend, onDark = false }) {
  const isUp = trend === "up";
  const isNeutral = trend === "neutral";
  const Icon = isUp ? TrendingUp : TrendingDown;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold",
        onDark
          ? isNeutral
            ? "bg-white/10 text-white"
            : isUp
              ? "bg-primary text-white"
              : "bg-destructive text-white"
          : isNeutral
            ? "bg-secondary text-muted-foreground"
            : isUp
              ? "bg-accent text-accent-foreground"
              : "bg-destructive/10 text-destructive"
      )}
    >
      {!isNeutral && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
      {change}
    </span>
  );
}

// First stat (revenue) is the headline: big, black, white text.
function FeatureStat({ stat }) {
  const Icon = stat.icon;

  return (
    <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2 xl:row-span-2 xl:p-8">
      <div className="flex items-center justify-between">
        <p className="text-base font-medium text-white/70">{stat.title}</p>
        <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
      </div>

      <div className="mt-16 xl:mt-24">
        <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
          {stat.value}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {stat.change && (
            <ChangePill change={stat.change} trend={stat.trend} onDark />
          )}
          <span className="text-base text-white/70">{stat.description}</span>
        </div>
      </div>
    </div>
  );
}

function SmallStat({ stat, tone = "plain", wide = false }) {
  const Icon = stat.icon;

  return (
    <div
  className={cn(
    "flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6",
    wide && "sm:col-span-2"
  )}
>
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-medium text-muted-foreground">
          {stat.title}
        </p>
        <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
      </div>

      <div className="mt-8">
        <p className="truncate text-4xl font-extrabold tracking-tight text-foreground">
          {stat.value}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {stat.change && (
            <ChangePill change={stat.change} trend={stat.trend} />
          )}
          <span className="text-sm text-muted-foreground">
            {stat.description}
          </span>
        </div>
      </div>
    </div>
  );
}

function ActionPill({ action, onClick, block = false }) {
  const Icon = action.icon;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex items-center gap-3 rounded-full border border-border bg-background px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        block && "w-full"
      )}
    >
      <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
      <span className="flex-1 text-left">{action.name}</span>
      <ArrowUpRight
        className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </button>
  );
}

/* -------------------- Dashboard page -------------------- */

function Dashboard() {
  const { user, isAuthenticated, loading } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [showQuickAction, setShowQuickAction] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const data = await fetchDashboardData();
    setStats(data ?? emptyStats());
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;

    load();

    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [isAuthenticated, load]);

  const handleDownloadReport = async () => {
    try {
      const XLSX = await import("xlsx");

      const ws = XLSX.utils.json_to_sheet(
        stats.map((stat) => ({
          Title: stat.title,
          Value: stat.value,
          Change: stat.change ?? "-",
          Description: stat.description,
        }))
      );

      const wb = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(wb, ws, "Stats report");
      XLSX.writeFile(wb, "dashboard_report.xlsx");
    } catch (error) {
      console.error("Could not export dashboard report:", error);
    }
  };

  const go = (path) => {
    navigate(path);
    setShowQuickAction(false);
  };

  if (loading || (isAuthenticated && !stats)) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <div
          role="status"
          className="flex items-center gap-3 text-base text-muted-foreground"
        >
          <RefreshCw className="h-5 w-5 animate-spin text-primary" />
          Loading your dashboard...
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <p className="text-base text-muted-foreground">
        Log in to view your dashboard.
      </p>
    );
  }

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const firstName = (user?.name || "Guest").split(" ")[0];
  const [revenue, orders, customers, appointments] = stats;

  return (
    <div className="space-y-12 pb-10">
      {/* Greeting */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <p className="font-mono text-sm uppercase tracking-widest text-muted-foreground">
            {today}
          </p>
         <h2 className="mt-3 text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
  Welcome back, <span className="text-[#0be95cff]">{firstName}.</span>
</h2>
          <p className="mt-3 text-lg text-muted-foreground">
            Here is how the business is doing today.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            className="h-11 rounded-full px-5 text-base"
            onClick={refresh}
            disabled={refreshing}
          >
            <RefreshCw
              className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")}
            />
            {refreshing ? "Refreshing..." : "Refresh"}
          </Button>

          <Button
            variant="outline"
            className="h-11 rounded-full px-5 text-base"
            aria-expanded={showReport}
            onClick={() => setShowReport((value) => !value)}
          >
            {showReport ? (
              <EyeOff className="mr-2 h-4 w-4" />
            ) : (
              <Eye className="mr-2 h-4 w-4" />
            )}
            {showReport ? "Hide report" : "View report"}
          </Button>

          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={() => setShowQuickAction(true)}
          >
            <Plus className="mr-2 h-4 w-4" />
            Quick action
          </Button>
        </div>
      </div>

      {/* Numbers: revenue leads, the rest sit around it */}
      <section
        aria-label="Key numbers"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <FeatureStat stat={revenue} />
        <SmallStat stat={orders} />
        <SmallStat stat={customers} />
        <SmallStat stat={appointments} tone="green" wide />
      </section>

      {/* Report */}
      {showReport && (
        <section className="overflow-hidden rounded-3xl border border-border bg-background">
          <div className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div>
              <h3 className="text-xl font-bold tracking-tight text-foreground">
                Business statistics
              </h3>
              <p className="mt-1 text-base text-muted-foreground">
                Your current numbers in one table.
              </p>
            </div>

            <Button
              variant="outline"
              className="h-11 rounded-full px-5 text-base"
              onClick={handleDownloadReport}
            >
              <Download className="mr-2 h-4 w-4" />
              Download Excel
            </Button>
          </div>

          <div className="overflow-x-auto px-6 pb-4">
            <table className="w-full min-w-[520px] text-left text-base">
              <thead>
                <tr className="border-b border-border">
                  {["Metric", "Value", "Change", "Note"].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className="px-3 py-3 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {stats.map((stat) => (
                  <tr
                    key={stat.title}
                    className="border-b border-border last:border-0"
                  >
                    <td className="px-3 py-4 font-medium text-foreground">
                      {stat.title}
                    </td>
                    <td className="px-3 py-4 font-bold tabular-nums text-foreground">
                      {stat.value}
                    </td>
                    <td className="px-3 py-4">
                      {stat.change ? (
                        <ChangePill change={stat.change} trend={stat.trend} />
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="px-3 py-4 text-muted-foreground">
                      {stat.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Communication hub */}
      <CommunicationHub />

      {/* Quick actions */}
      <section>
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-2xl font-bold tracking-tight text-foreground">
            Jump to
          </h3>
          <button
            type="button"
            onClick={() => setShowQuickAction(true)}
            className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
          >
            See all
          </button>
        </div>

        <div className="flex flex-wrap gap-3">
          {quickActions.map((action) => (
            <ActionPill
              key={action.name}
              action={action}
              onClick={() => go(action.path)}
            />
          ))}
        </div>
      </section>

      {/* Quick action dialog */}
      <Dialog open={showQuickAction} onOpenChange={setShowQuickAction}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold tracking-tight">
              Quick actions
            </DialogTitle>
            <DialogDescription className="text-base">
              Pick a task to jump straight in.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 pt-2">
            {quickActions.map((action) => (
              <ActionPill
                key={action.name}
                action={action}
                block
                onClick={() => go(action.path)}
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default Dashboard;