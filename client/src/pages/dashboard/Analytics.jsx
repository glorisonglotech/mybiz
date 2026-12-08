import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  TrendingUp,
  TrendingDown,
  ShoppingCart,
  Users,
  Target,
  DollarSign,
  RefreshCw,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import api from "@/lib/api";
import ComprehensiveGraphs from "@/components/ComprehensiveGraphs";

const DAY = 24 * 60 * 60 * 1000;

const PERIODS = [
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "1y", label: "1 year", days: 365 },
];

/* -------------------- Helpers -------------------- */

const orderDate = (order) => new Date(order.date || order.createdAt);
const orderTotal = (order) => Number(order.total) || 0;
const customerKey = (order) => order.customer?.email || null;

const startOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

const pctChange = (current, previous) =>
  previous > 0 ? ((current - previous) / previous) * 100 : null;

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0,
  }).format(amount);

const formatPct = (pct) =>
  `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;

// Revenue, orders and unique customers per day (or per week for a year view)
function buildSeries(orders, days) {
  const bucketDays = days > 90 ? 7 : 1;
  const points = Math.ceil(days / bucketDays);
  const start = startOfDay(Date.now() - (days - 1) * DAY);

  const series = Array.from({ length: points }, (_, i) => {
    const when = new Date(start.getTime() + i * bucketDays * DAY);
    return {
      date: when.toISOString().split("T")[0],
      name: when.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      revenue: 0,
      orders: 0,
      customerSet: new Set(),
    };
  });

  orders.forEach((order) => {
    const idx = Math.floor((orderDate(order) - start) / (bucketDays * DAY));
    if (idx < 0 || idx >= points) return;
    series[idx].revenue += orderTotal(order);
    series[idx].orders += 1;
    const key = customerKey(order);
    if (key) series[idx].customerSet.add(key);
  });

  return series.map(({ customerSet, ...rest }) => ({
    ...rest,
    customers: customerSet.size,
  }));
}

function topProducts(orders) {
  const sales = {};
  orders.forEach((order) => {
    order.items?.forEach((item) => {
      const id = item.product || item.name;
      if (!sales[id]) {
        sales[id] = { name: item.name || "Unknown", sold: 0, revenue: 0 };
      }
      const qty = item.quantity || 1;
      sales[id].sold += qty;
      sales[id].revenue += (item.price || 0) * qty;
    });
  });
  return Object.values(sales)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);
}

function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/* -------------------- Small components -------------------- */

function ChangePill({ pct, onDark = false }) {
  if (pct === null) return null;
  const up = pct >= 0;
  const Icon = up ? TrendingUp : TrendingDown;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold",
        onDark
          ? up
            ? "bg-primary text-white"
            : "bg-destructive text-white"
          : up
            ? "bg-accent text-accent-foreground"
            : "bg-destructive/10 text-destructive"
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {formatPct(pct)}
    </span>
  );
}

function SectionTitle({ title, note }) {
  return (
    <div className="mb-5">
      <h2 className="text-2xl font-bold tracking-tight text-foreground">
        {title}
      </h2>
      {note && <p className="mt-1 text-base text-muted-foreground">{note}</p>}
    </div>
  );
}

/* -------------------- Page -------------------- */

const Analytics = () => {
  const { isAuthenticated } = useAuth();
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [periodKey, setPeriodKey] = useState("30d");

  const period = PERIODS.find((p) => p.key === periodKey);

  const fetchOrders = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const token = localStorage.getItem("token");
      const res = await api.get("/orders", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setOrders(Array.isArray(res.data) ? res.data : []);
      setError(null);
    } catch (err) {
      console.error("Error fetching analytics:", err);
      setError(err.message || "Could not load orders");
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchOrders();
    const id = setInterval(fetchOrders, 120000);
    return () => clearInterval(id);
  }, [fetchOrders]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchOrders();
    setRefreshing(false);
    toast.success("Analytics refreshed");
  };

  // Everything below is calculated from the real orders for the chosen period,
  // and compared with the period of the same length just before it.
  const data = useMemo(() => {
    const start = startOfDay(Date.now() - (period.days - 1) * DAY);
    const prevStart = new Date(start.getTime() - period.days * DAY);

    const current = orders.filter((o) => orderDate(o) >= start);
    const previous = orders.filter(
      (o) => orderDate(o) >= prevStart && orderDate(o) < start
    );

    const revenue = current.reduce((s, o) => s + orderTotal(o), 0);
    const prevRevenue = previous.reduce((s, o) => s + orderTotal(o), 0);

    const customerCounts = {};
    current.forEach((o) => {
      const key = customerKey(o);
      if (key) customerCounts[key] = (customerCounts[key] || 0) + 1;
    });
    const prevCustomers = new Set(previous.map(customerKey).filter(Boolean)).size;
    const customers = Object.keys(customerCounts).length;
    const returning = Object.values(customerCounts).filter((n) => n > 1).length;

    return {
      revenue,
      revenuePct: pctChange(revenue, prevRevenue),
      orderCount: current.length,
      ordersPct: pctChange(current.length, previous.length),
      customers,
      customersPct: pctChange(customers, prevCustomers),
      returning,
      newCustomers: customers - returning,
      avgOrder: current.length ? revenue / current.length : 0,
      ordersPerCustomer: customers ? current.length / customers : 0,
      series: buildSeries(current, period.days),
      products: topProducts(current),
    };
  }, [orders, period]);

  const revenueChart = data.series.map((p) => ({ ...p, value: p.revenue }));
  const ordersChart = data.series.map((p) => ({ ...p, value: p.orders }));
  const customersChart = data.series.map((p) => ({ ...p, value: p.customers }));

  const downloadCsv = () => {
    const rows = [
      ["Date", "Revenue (KES)", "Orders", "Customers"],
      ...data.series.map((p) => [p.date, p.revenue, p.orders, p.customers]),
    ];
    download(
      `sales-${period.key}-${Date.now()}.csv`,
      rows.map((r) => r.join(",")).join("\n"),
      "text/csv"
    );
  };

  const downloadSummary = () => {
    const { series, products, ...summary } = data;
    download(
      `summary-${period.key}-${Date.now()}.json`,
      JSON.stringify(
        { period: period.label, generatedAt: new Date().toISOString(), ...summary, topProducts: products },
        null,
        2
      ),
      "application/json"
    );
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <div role="status" className="flex items-center gap-3 text-base text-muted-foreground">
          <RefreshCw className="h-5 w-5 animate-spin text-primary" />
          Crunching your numbers...
        </div>
      </div>
    );
  }

  if (error && orders.length === 0) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-gray-200 bg-white p-8 text-center">
        <h2 className="text-2xl font-bold tracking-tight text-foreground">
          Could not load analytics
        </h2>
        <p className="mt-2 text-base text-muted-foreground">{error}</p>
        <Button
          className="mt-6 h-11 rounded-full px-6 text-base font-semibold text-white"
          onClick={handleRefresh}
        >
          Try again
        </Button>
      </div>
    );
  }

  const maxRevenue = data.products[0]?.revenue || 1;
  const returningPct = data.customers
    ? Math.round((data.returning / data.customers) * 100)
    : 0;

  return (
    <div className="space-y-14 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            How the business is doing.
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Calculated from your orders, compared with the {period.label} before.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Time period"
            className="flex rounded-full border border-gray-200 bg-white p-1"
          >
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-pressed={p.key === periodKey}
                onClick={() => setPeriodKey(p.key)}
                className={cn(
                  "rounded-full px-4 py-2 text-base font-semibold transition-colors",
                  p.key === periodKey
                    ? "bg-stone-950 text-white"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          <Button
            variant="ghost"
            className="h-11 rounded-full px-5 text-base"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            <RefreshCw
              className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Numbers */}
      <section
        aria-label="Key numbers"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2 xl:row-span-2 xl:p-8">
          <div className="flex items-center justify-between">
            <p className="text-base font-medium text-white/70">Revenue</p>
            <DollarSign className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div className="mt-16 xl:mt-24">
            <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
              {formatCurrency(data.revenue)}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <ChangePill pct={data.revenuePct} onDark />
              <span className="text-base text-white/70">
                {data.revenuePct === null
                  ? `Last ${period.label}`
                  : `vs. the ${period.label} before`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <p className="text-base font-medium text-muted-foreground">Orders</p>
            <ShoppingCart className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div className="mt-8">
            <p className="text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {data.orderCount.toLocaleString()}
            </p>
            <div className="mt-3">
              <ChangePill pct={data.ordersPct} />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <p className="text-base font-medium text-muted-foreground">Customers</p>
            <Users className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div className="mt-8">
            <p className="text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {data.customers.toLocaleString()}
            </p>
            <div className="mt-3">
              <ChangePill pct={data.customersPct} />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6 sm:col-span-2">
          <div className="flex items-center justify-between">
            <p className="text-base font-medium text-muted-foreground">
              Average order
            </p>
            <Target className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div className="mt-8">
            <p className="truncate text-4xl font-extrabold tracking-tight text-foreground">
              {formatCurrency(data.avgOrder)}
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              {data.orderCount > 0
                ? `Across ${data.orderCount} orders`
                : "No orders in this period"}
            </p>
          </div>
        </div>
      </section>

      {/* Sales */}
      <section>
        <SectionTitle
          title="Sales"
          note={
            period.days > 90
              ? "Revenue and orders, one point per week."
              : "Revenue and orders, one point per day."
          }
        />
        <div className="space-y-4">
          <ComprehensiveGraphs
            title="Revenue"
            description={`KES, last ${period.label}`}
            type="area"
            data={revenueChart}
            height={340}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <ComprehensiveGraphs
              title="Orders"
              description={`Orders, last ${period.label}`}
              type="bar"
              data={ordersChart}
              height={300}
            />

            <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-7">
              <h3 className="text-xl font-bold tracking-tight text-foreground">
                Best sellers
              </h3>
              <p className="mt-1 text-base text-muted-foreground">
                By revenue, last {period.label}.
              </p>

              {data.products.length === 0 ? (
                <p className="mt-8 text-base text-muted-foreground">
                  No product sales in this period yet.
                </p>
              ) : (
                <ol className="mt-6 space-y-5">
                  {data.products.map((product, index) => (
                    <li key={product.name}>
                      <div className="flex items-baseline justify-between gap-4">
                        <p className="min-w-0 truncate text-base font-semibold text-foreground">
                          <span className="mr-2 font-mono text-sm text-muted-foreground">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          {product.name}
                        </p>
                        <p className="shrink-0 font-mono text-base tabular-nums text-foreground">
                          {formatCurrency(product.revenue)}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${(product.revenue / maxRevenue) * 100}%` }}
                          />
                        </div>
                        <span className="w-16 shrink-0 text-right text-sm text-muted-foreground">
                          {product.sold} sold
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Customers */}
      <section>
        <SectionTitle
          title="Customers"
          note="Counted by email address on each order."
        />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-7 lg:col-span-1">
            <p className="text-base font-medium text-muted-foreground">
              Coming back
            </p>
            <p className="mt-6 text-5xl font-extrabold tabular-nums tracking-tight text-foreground">
              {data.customers ? `${returningPct}%` : "-"}
            </p>
            <p className="mt-2 text-base text-muted-foreground">
              of customers ordered more than once
            </p>

            <div
              className="mt-6 flex h-3 overflow-hidden rounded-full bg-gray-100"
              role="img"
              aria-label={`${data.newCustomers} new, ${data.returning} returning`}
            >
              <div
                className="bg-stone-950"
                style={{ width: `${data.customers ? 100 - returningPct : 0}%` }}
              />
              <div
                className="bg-primary"
                style={{ width: `${data.customers ? returningPct : 0}%` }}
              />
            </div>
            <dl className="mt-4 space-y-1.5 text-base">
              <div className="flex justify-between">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-stone-950" aria-hidden="true" />
                  Ordered once
                </dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {data.newCustomers}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
                  Came back
                </dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {data.returning}
                </dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2">
                <dt className="text-muted-foreground">Orders per customer</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {data.ordersPerCustomer.toFixed(1)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-2">
            <ComprehensiveGraphs
              title="Customers per day"
              description={`Unique customers, last ${period.label}`}
              type="area"
              data={customersChart}
              height={340}
            />
          </div>
        </div>
      </section>

      {/* Downloads */}
      <section className="flex flex-col items-start justify-between gap-5 rounded-3xl border border-gray-200 bg-white p-6 sm:flex-row sm:items-center sm:p-7">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground">
            Take the numbers with you
          </h2>
          <p className="mt-1 text-base text-muted-foreground">
            Export what you see here for the last {period.label}.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white"
            onClick={downloadCsv}
          >
            <Download className="mr-2 h-4 w-4" aria-hidden="true" />
            Daily sales (CSV)
          </Button>
          <Button
            variant="outline"
            className="h-11 rounded-full px-6 text-base font-semibold"
            onClick={downloadSummary}
          >
            <Download className="mr-2 h-4 w-4" aria-hidden="true" />
            Summary (JSON)
          </Button>
        </div>
      </section>
    </div>
  );
};

export default Analytics;