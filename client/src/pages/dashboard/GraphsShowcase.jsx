import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import ComprehensiveGraphs from "@/components/ComprehensiveGraphs";
import { useSocket } from "@/context/SocketContext";
import { useAuth } from "@/context/AuthContext";
import api from "@/lib/api";

const REFRESH_MS = 60000;

const PERIODS = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
];

const pad = (n) => String(n).padStart(2, "0");
// Local-time day key, so a late-evening order lands on the right day in Nairobi
const dayKey = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const formatMoney = (n) => `KES ${Math.round(n || 0).toLocaleString("en-KE")}`;

const countBy = (items, pick) => {
  const counts = {};
  items.forEach((item) => {
    const key = pick(item);
    counts[key] = (counts[key] || 0) + 1;
  });
  return Object.entries(counts).map(([name, value]) => ({ name, value }));
};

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

function ChartSkeleton({ height = 350 }) {
  return (
    <div
      className="animate-pulse rounded-3xl border border-gray-200 bg-white"
      style={{ height }}
      aria-hidden="true"
    />
  );
}

function EmptyChart({ title, message, height = 300 }) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-3xl border border-gray-200 bg-white px-6 text-center"
      style={{ minHeight: height }}
    >
      <p className="text-lg font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-xs text-base text-muted-foreground">{message}</p>
    </div>
  );
}

const GraphsShowcase = () => {
  const { connected } = useSocket();
  const { isAuthenticated } = useAuth();
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [periodId, setPeriodId] = useState("30d");

  const period = PERIODS.find((p) => p.id === periodId);

  const fetchData = useCallback(async () => {
    if (!isAuthenticated) return false;

    try {
      const token = localStorage.getItem("token");
      const headers = { Authorization: `Bearer ${token}` };

      const [ordersRes, productsRes] = await Promise.allSettled([
        api.get("/orders", { headers }),
        api.get("/products", { headers }),
      ]);

      if (ordersRes.status === "rejected") {
        throw ordersRes.reason;
      }

      const asList = (res) =>
        res.status === "fulfilled" && Array.isArray(res.value?.data)
          ? res.value.data
          : [];

      setOrders(asList(ordersRes));
      setProducts(asList(productsRes));
      setError(null);
      return true;
    } catch (err) {
      console.error("Error fetching graph data:", err);
      setError(err.message || "Could not load your data.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchData();
    const id = setInterval(fetchData, REFRESH_MS);
    return () => clearInterval(id);
  }, [fetchData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    const ok = await fetchData();
    setRefreshing(false);
    if (ok) toast.success("Graphs refreshed");
    else toast.error("Failed to refresh graphs");
  };

  const data = useMemo(() => {
    const now = new Date();
    const days = [];
    for (let i = period.days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      days.push({
        key: dayKey(d),
        name: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      });
    }

    const byDay = new Map(days.map((d) => [d.key, { revenue: 0, orders: 0 }]));
    const inPeriod = [];

    orders.forEach((o) => {
      const d = new Date(o.date || o.createdAt);
      if (Number.isNaN(d.getTime())) return;
      const bucket = byDay.get(dayKey(d));
      if (!bucket) return;
      bucket.revenue += Number(o.total) || 0;
      bucket.orders += 1;
      inPeriod.push(o);
    });

    const revenue = days.map((d) => ({
      name: d.name,
      date: d.key,
      value: byDay.get(d.key).revenue,
    }));
    const ordersPerDay = days.map((d) => ({
      name: d.name,
      date: d.key,
      value: byDay.get(d.key).orders,
    }));

    // Stock value per category (price x quantity in stock)
    const stock = {};
    products.forEach((p) => {
      const cat = p.category || "Other";
      stock[cat] = (stock[cat] || 0) + (Number(p.price) || 0) * (Number(p.stockQuantity) || 0);
    });
    const categories = Object.entries(stock)
      .map(([name, value]) => ({ name, value }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value);

    return {
      revenue,
      ordersPerDay,
      totalRevenue: revenue.reduce((s, d) => s + d.value, 0),
      totalOrders: inPeriod.length,
      categories,
      sources: countBy(inPeriod, (o) => o.source || "Not recorded"),
      statuses: countBy(inPeriod, (o) => o.status || "Pending"),
    };
  }, [orders, products, period]);

  const noOrders = !loading && data.totalOrders === 0;

  return (
    <div className="space-y-14 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            Your numbers, <span className="text-muted-foreground">as pictures.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Drawn from your own orders and products, refreshed every minute.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            role="status"
            className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-base font-semibold text-foreground"
          >
            <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
              {connected && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
              )}
              <span
                className={cn(
                  "relative h-2.5 w-2.5 rounded-full",
                  connected ? "bg-primary" : "bg-muted-foreground"
                )}
              />
            </span>
            {connected ? "Live" : "Offline"}
          </span>

          <div
            role="group"
            aria-label="Time period"
            className="flex rounded-full border border-gray-200 bg-white p-1"
          >
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === periodId}
                onClick={() => setPeriodId(p.id)}
                className={cn(
                  "rounded-full px-4 py-2 text-base font-semibold transition-colors",
                  p.id === periodId
                    ? "bg-foreground text-white"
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
            disabled={refreshing || loading}
          >
            <RefreshCw
              className={cn("mr-2 h-4 w-4", (refreshing || loading) && "animate-spin")}
            />
            {refreshing ? "Refreshing..." : "Refresh"}
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 px-5 py-4 text-base font-medium text-destructive"
        >
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={handleRefresh}
            className="font-semibold underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {/* Money in */}
      <section>
        <SectionTitle
          title="Money in"
          note={
            loading
              ? "Loading your sales..."
              : `${formatMoney(data.totalRevenue)} from ${data.totalOrders.toLocaleString()} orders in the last ${period.label}.`
          }
        />
        {loading ? (
          <ChartSkeleton height={350} />
        ) : noOrders ? (
          <EmptyChart
            title="No orders in this period"
            message="Charts fill in as soon as orders come in. Try a longer period."
            height={350}
          />
        ) : (
          <div className="space-y-6">
            <ComprehensiveGraphs
              title="Revenue"
              description={`Revenue per day, last ${period.label}`}
              type="area"
              defaultType="area"
              data={data.revenue}
              height={350}
            />
            <ComprehensiveGraphs
              title="Orders"
              description={`Orders per day, last ${period.label}`}
              type="bar"
              defaultType="bar"
              data={data.ordersPerDay}
              height={300}
            />
          </div>
        )}
      </section>

      {/* Breakdowns */}
      <section>
        <SectionTitle
          title="Where it comes from"
          note="How your orders and stock split up."
        />
        {loading ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <ChartSkeleton height={300} />
            <ChartSkeleton height={300} />
            <ChartSkeleton height={300} />
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            {data.sources.length > 0 ? (
              <ComprehensiveGraphs
                title="Order sources"
                description="Where orders were placed"
                type="pie"
                defaultType="pie"
                data={data.sources}
                height={300}
                showControls={false}
              />
            ) : (
              <EmptyChart
                title="Order sources"
                message="Shows up once there are orders in this period."
              />
            )}

            {data.statuses.length > 0 ? (
              <ComprehensiveGraphs
                title="Order status"
                description="Where your orders stand"
                type="pie"
                defaultType="pie"
                data={data.statuses}
                height={300}
                showControls={false}
              />
            ) : (
              <EmptyChart
                title="Order status"
                message="Shows up once there are orders in this period."
              />
            )}

            {data.categories.length > 0 ? (
              <ComprehensiveGraphs
                title="Stock value by category"
                description="Price times quantity in stock"
                type="pie"
                defaultType="pie"
                data={data.categories}
                height={300}
                showControls={false}
              />
            ) : (
              <EmptyChart
                title="Stock value by category"
                message="Add products with a price and stock to see this."
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
};

export default GraphsShowcase;