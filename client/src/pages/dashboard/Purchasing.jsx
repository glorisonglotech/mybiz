import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { Plus, Trash2, RefreshCw, Phone, Mail, AlertCircle } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSocket } from "@/context/SocketContext";
import { useAuth } from "@/context/AuthContext";

const VIEWS = [
  { id: "orders", label: "Purchase orders" },
  { id: "suppliers", label: "Suppliers" },
  { id: "activity", label: "Deliveries and payments" },
];

const STATUSES = ["pending", "approved", "delivered", "cancelled"];

const emptyItem = { product: "", quantity: 1, unitPrice: 0 };
const emptyOrder = {
  supplier: "",
  items: [{ ...emptyItem }],
  expectedDelivery: "",
  notes: "",
  priority: "medium",
};
const emptySupplier = { name: "", contact: "", email: "", address: "" };

/* -------------------- Helpers -------------------- */

const idOf = (item) => item?._id || item?.id;
const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });
const formatMoney = (n) => `KES ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;

const dateText = (value) => {
  const d = new Date(value);
  return !value || Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

const orderNumber = (o) => o.orderNumber || `PO-${String(idOf(o) || "").slice(-5).toUpperCase()}`;

const lineTotal = (item) => (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
const itemsTotal = (items) => items.reduce((sum, item) => sum + lineTotal(item), 0);

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";
const dialogClass = "max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-7 sm:max-w-lg sm:p-8";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";

/* -------------------- Small components -------------------- */

function StatusPill({ status }) {
  const styles = {
    pending: "bg-amber-100 text-amber-900",
    approved: "border border-gray-200 bg-white text-foreground",
    delivered: "bg-accent text-accent-foreground",
    cancelled: "bg-destructive/10 text-destructive",
    paid: "bg-accent text-accent-foreground",
  };
  const key = String(status || "pending").toLowerCase();
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold capitalize",
        styles[key] || "border border-gray-200 bg-white text-foreground"
      )}
    >
      {status || "pending"}
    </span>
  );
}

function Field({ id, label, children }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className={labelClass}>
        {label}
      </Label>
      {children}
    </div>
  );
}

/* -------------------- Page -------------------- */

const Purchasing = () => {
  const { socket, connected } = useSocket();
  const { user } = useAuth();

  const [orders, setOrders] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [activities, setActivities] = useState([]);

  const [view, setView] = useState("orders");
  const [statusFilter, setStatusFilter] = useState("all");

  const [isOrderOpen, setIsOrderOpen] = useState(false);
  const [newOrder, setNewOrder] = useState(emptyOrder);
  const [viewOrder, setViewOrder] = useState(null);
  const [isSupplierOpen, setIsSupplierOpen] = useState(false);
  const [newSupplier, setNewSupplier] = useState(emptySupplier);

  /* ---- Data ---- */

  const fetchData = async () => {
    try {
      const headers = authHeaders();
      const [ordersRes, suppliersRes] = await Promise.allSettled([
        api.get("/purchasing/orders", { headers }),
        api.get("/purchasing/suppliers", { headers }),
      ]);

      if (ordersRes.status === "fulfilled") {
        const data = ordersRes.value.data;
        setOrders(Array.isArray(data) ? data : data?.orders || []);
        setError(null);
      } else {
        setError("Couldn't load your purchase orders.");
      }

      if (suppliersRes.status === "fulfilled") {
        const data = suppliersRes.value.data;
        setSuppliers(Array.isArray(data) ? data : data?.suppliers || []);
      }
    } catch (err) {
      console.error("Error fetching purchase data:", err);
      setError("Couldn't load your purchase data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  // Live updates
  useEffect(() => {
    if (!socket || !connected) return undefined;

    socket.emit("join_purchasing", { userId: user?._id });

    const log = (type, message) =>
      setActivities((prev) => [{ id: Date.now() + Math.random(), type, message, at: new Date() }, ...prev].slice(0, 30));

    const handlers = {
      purchase_order_updated: (data) => {
        setOrders((prev) => prev.map((o) => (idOf(o) === idOf(data) ? { ...o, ...data } : o)));
        toast.info(`${orderNumber(data)} is now ${data.status}.`);
        log("order", `${orderNumber(data)} changed to ${data.status}`);
      },
      delivery_status_updated: (data) => {
        setOrders((prev) =>
          prev.map((o) => (idOf(o) === data.orderId ? { ...o, deliveryStatus: data.status } : o))
        );
        toast.success(`Delivery update: ${data.status}`);
        log("delivery", `Delivery ${data.status}`);
      },
      payment_processed: (data) => {
        setOrders((prev) =>
          prev.map((o) => (idOf(o) === data.orderId ? { ...o, paymentStatus: data.status } : o))
        );
        toast.success(`Payment ${data.status} for ${data.orderNumber}`);
        log("payment", `Payment ${data.status} for ${data.orderNumber}`);
      },
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => {
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
    };
  }, [socket, connected, user]);

  /* ---- Derived ---- */

  const counts = useMemo(() => {
    const c = { all: orders.length, pending: 0, approved: 0, delivered: 0, cancelled: 0 };
    orders.forEach((o) => {
      if (c[o.status] !== undefined) c[o.status] += 1;
    });
    return c;
  }, [orders]);

  const totalValue = useMemo(
    () =>
      orders
        .filter((o) => o.status !== "cancelled")
        .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0),
    [orders]
  );

  const visibleOrders = useMemo(
    () => (statusFilter === "all" ? orders : orders.filter((o) => o.status === statusFilter)),
    [orders, statusFilter]
  );

  const fulfilment = useMemo(
    () => orders.filter((o) => o.status === "approved" || o.status === "delivered"),
    [orders]
  );

  /* ---- Order form ---- */

  const updateItem = (index, field, value) =>
    setNewOrder((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    }));

  const addItem = () =>
    setNewOrder((prev) => ({ ...prev, items: [...prev.items, { ...emptyItem }] }));

  const removeItem = (index) =>
    setNewOrder((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }));

  const handleAddOrder = async () => {
    const items = newOrder.items.filter((i) => i.product.trim());
    if (!newOrder.supplier) {
      toast.error("Please choose a supplier.");
      return;
    }
    if (items.length === 0 || items.some((i) => !(Number(i.quantity) > 0))) {
      toast.error("Add at least one item with a name and a quantity.");
      return;
    }

    setSaving(true);
    try {
      const response = await api.post(
        "/purchasing/orders",
        {
          ...newOrder,
          items,
          totalAmount: itemsTotal(items),
          status: "pending",
          orderDate: new Date().toISOString().split("T")[0],
        },
        { headers: authHeaders() }
      );

      setOrders((prev) => [response.data, ...prev]);
      setIsOrderOpen(false);
      setNewOrder(emptyOrder);
      toast.success("Purchase order created.");
    } catch (err) {
      console.error("Error creating purchase order:", err);
      toast.error(err.response?.data?.error || "Couldn't save the purchase order.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (order, status) => {
    setSaving(true);
    try {
      const response = await api.put(
        `/purchasing/orders/${idOf(order)}`,
        { status },
        { headers: authHeaders() }
      );
      const updated = { ...order, ...(response.data || {}), status };
      setOrders((prev) => prev.map((o) => (idOf(o) === idOf(order) ? updated : o)));
      setViewOrder(updated);
      toast.success(`${orderNumber(order)} marked ${status}.`);
    } catch (err) {
      console.error("Error updating purchase order:", err);
      toast.error(err.response?.data?.error || "Couldn't update the purchase order.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddSupplier = async () => {
    if (!newSupplier.name || !newSupplier.contact || !newSupplier.email) {
      toast.error("Please fill in the name, phone number and email.");
      return;
    }

    setSaving(true);
    try {
      const response = await api.post("/purchasing/suppliers", newSupplier, {
        headers: authHeaders(),
      });
      setSuppliers((prev) => [...prev, response.data]);
      setIsSupplierOpen(false);
      setNewSupplier(emptySupplier);
      toast.success("Supplier added.");
    } catch (err) {
      console.error("Error adding supplier:", err);
      toast.error("Failed to add supplier.");
    } finally {
      setSaving(false);
    }
  };

  const statusTabs = [
    { id: "all", label: "All" },
    ...STATUSES.map((s) => ({ id: s, label: s.charAt(0).toUpperCase() + s.slice(1) })),
  ];

  return (
    <div className="space-y-10 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            What you&rsquo;re <span className="text-muted-foreground">buying.</span>
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 text-lg text-muted-foreground">
            Purchase orders and the suppliers behind them.
            <span
              className={cn(
                "inline-flex items-center gap-2 text-base font-semibold",
                connected ? "text-foreground" : "text-muted-foreground"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2.5 w-2.5 rounded-full",
                  connected ? "bg-primary" : "bg-muted-foreground"
                )}
              />
              {connected ? "Live" : "Offline"}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            className="h-11 rounded-full px-5 text-base"
            onClick={handleRefresh}
            disabled={refreshing || loading}
          >
            <RefreshCw className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")} />
            {refreshing ? "Refreshing..." : "Refresh"}
          </Button>
          <Button
            variant="outline"
            className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
            onClick={() => setIsSupplierOpen(true)}
          >
            Add supplier
          </Button>
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={() => setIsOrderOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            New purchase order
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
          <button type="button" onClick={handleRefresh} className="font-semibold underline underline-offset-4">
            Try again
          </button>
        </div>
      )}

      {/* Numbers */}
      {!loading && !error && (
        <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2">
            <p className="text-base font-medium text-white/70">Ordered from suppliers</p>
            <div className="mt-10">
              <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
                {formatMoney(totalValue)}
              </p>
              <p className="mt-4 text-base text-white/70">
                Across {counts.all} {counts.all === 1 ? "order" : "orders"}, not counting cancelled ones
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
            <p className="text-base font-medium text-muted-foreground">Waiting for approval</p>
            <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {counts.pending}
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
            <p className="text-base font-medium text-muted-foreground">Approved</p>
            <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {counts.approved}
            </p>
          </div>
        </section>
      )}

      {/* View switcher */}
      <div
        role="group"
        aria-label="View"
        className="flex w-fit flex-wrap rounded-full border border-gray-200 bg-white p-1"
      >
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={view === v.id}
            onClick={() => setView(v.id)}
            className={cn(
              "rounded-full px-5 py-2 text-base font-semibold transition-colors",
              view === v.id ? "bg-foreground text-white" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      {/* ---------------- Orders ---------------- */}
      {view === "orders" && (
        <section aria-label="Purchase orders" className="space-y-5">
          <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
            {statusTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "rounded-full border px-4 py-2 text-base font-semibold transition-colors",
                  statusFilter === tab.id
                    ? "border-foreground bg-foreground text-white"
                    : "border-gray-200 bg-white text-foreground hover:border-foreground hover:bg-gray-50"
                )}
              >
                {tab.label}
                <span className="ml-2 tabular-nums opacity-70">{counts[tab.id] ?? 0}</span>
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-3" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-2xl border border-gray-200 bg-white" />
              ))}
            </div>
          ) : orders.length === 0 && !error ? (
            <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
              <p className="text-2xl font-bold tracking-tight text-foreground">No purchase orders yet.</p>
              <p className="mt-2 max-w-sm text-base text-muted-foreground">
                Create one when you need to restock from a supplier.
              </p>
              <Button className={cn(primaryBtn, "mt-6")} onClick={() => setIsOrderOpen(true)}>
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                New purchase order
              </Button>
            </div>
          ) : visibleOrders.length === 0 ? (
            <p className="rounded-3xl border border-gray-200 bg-white px-6 py-10 text-center text-base text-muted-foreground">
              No orders with that status.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-3xl border border-gray-200 bg-white">
              <table className="w-full min-w-[680px] text-left text-base">
                <thead>
                  <tr className="border-b border-gray-200">
                    {["Order", "Supplier", "Ordered", "Expected", "Total", "Status", ""].map((h, i) => (
                      <th
                        key={i}
                        scope="col"
                        className="px-4 py-3.5 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground"
                      >
                        {h || <span className="sr-only">Actions</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleOrders.map((order) => (
                    <tr key={idOf(order)} className="border-b border-gray-200 last:border-0 hover:bg-gray-50">
                      <td className="px-4 py-4 font-mono text-sm font-semibold text-foreground">
                        {orderNumber(order)}
                      </td>
                      <td className="px-4 py-4 font-semibold text-foreground">{order.supplier}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                        {dateText(order.orderDate || order.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                        {dateText(order.expectedDelivery)}
                      </td>
                      <td className="px-4 py-4 font-bold tabular-nums text-foreground">
                        {formatMoney(order.totalAmount)}
                      </td>
                      <td className="px-4 py-4">
                        <StatusPill status={order.status} />
                      </td>
                      <td className="px-4 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => setViewOrder(order)}
                          className="h-10 rounded-full px-4 text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ---------------- Suppliers ---------------- */}
      {view === "suppliers" && (
        <section aria-label="Suppliers">
          {suppliers.length === 0 ? (
            <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
              <p className="text-2xl font-bold tracking-tight text-foreground">No suppliers yet.</p>
              <p className="mt-2 max-w-sm text-base text-muted-foreground">
                Add the people you buy from, then pick them when you raise an order.
              </p>
              <Button className={cn(primaryBtn, "mt-6")} onClick={() => setIsSupplierOpen(true)}>
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                Add supplier
              </Button>
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {suppliers.map((supplier) => (
                <li
                  key={idOf(supplier)}
                  className="flex flex-col rounded-3xl border border-gray-200 bg-white p-6"
                >
                  <p className="text-xl font-bold tracking-tight text-foreground">{supplier.name}</p>
                  {supplier.address && (
                    <p className="mt-1 text-base text-muted-foreground">{supplier.address}</p>
                  )}
                  <p className="mt-4 text-base tabular-nums text-foreground">{supplier.contact}</p>
                  <p className="truncate text-base text-muted-foreground">{supplier.email}</p>

                  <div className="mt-6 flex gap-2">
                    <a
                      href={`tel:${supplier.contact}`}
                      className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full border border-gray-200 bg-white text-base font-semibold text-foreground transition-colors hover:border-foreground hover:bg-gray-50"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      Call
                    </a>
                    <a
                      href={`mailto:${supplier.email}`}
                      className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full border border-gray-200 bg-white text-base font-semibold text-foreground transition-colors hover:border-foreground hover:bg-gray-50"
                    >
                      <Mail className="h-4 w-4" aria-hidden="true" />
                      Email
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ---------------- Deliveries and payments ---------------- */}
      {view === "activity" && (
        <section aria-label="Deliveries and payments" className="grid gap-12 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <h2 className="mb-5 text-2xl font-bold tracking-tight text-foreground">
              Deliveries and payments
            </h2>
            {fulfilment.length === 0 ? (
              <p className="rounded-3xl border border-gray-200 bg-white p-6 text-base text-muted-foreground">
                Approved and delivered orders show up here, with their delivery and payment status.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-3xl border border-gray-200 bg-white">
                <table className="w-full min-w-[520px] text-left text-base">
                  <thead>
                    <tr className="border-b border-gray-200">
                      {["Order", "Supplier", "Expected", "Delivery", "Payment"].map((h) => (
                        <th
                          key={h}
                          scope="col"
                          className="px-4 py-3.5 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {fulfilment.map((order) => (
                      <tr key={idOf(order)} className="border-b border-gray-200 last:border-0">
                        <td className="px-4 py-4 font-mono text-sm font-semibold">{orderNumber(order)}</td>
                        <td className="px-4 py-4 font-semibold">{order.supplier}</td>
                        <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                          {dateText(order.expectedDelivery)}
                        </td>
                        <td className="px-4 py-4">
                          <StatusPill status={order.deliveryStatus || order.status} />
                        </td>
                        <td className="px-4 py-4">
                          <StatusPill status={order.paymentStatus || "pending"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <h2 className="mb-1 text-2xl font-bold tracking-tight text-foreground">Live feed</h2>
            <p className="mb-5 text-base text-muted-foreground">Changes since you opened this page.</p>
            {activities.length === 0 ? (
              <p className="rounded-3xl border border-gray-200 bg-white p-6 text-base text-muted-foreground">
                Nothing yet. Updates appear here as they happen.
              </p>
            ) : (
              <ol className="divide-y divide-gray-200 rounded-3xl border border-gray-200 bg-white px-6">
                {activities.map((a) => (
                  <li key={a.id} className="py-3.5">
                    <p className="text-base text-foreground">{a.message}</p>
                    <p className="text-sm text-muted-foreground">
                      {a.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      )}

      {/* ---------------- New purchase order ---------------- */}
      <Dialog open={isOrderOpen} onOpenChange={setIsOrderOpen}>
        <DialogContent className={cn(dialogClass, "sm:max-w-2xl")}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>New purchase order</DialogTitle>
            <DialogDescription className="text-base">
              What you are ordering, and from whom.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5 py-2">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="po-supplier" label="Supplier">
                <select
                  id="po-supplier"
                  value={newOrder.supplier}
                  onChange={(e) => setNewOrder((p) => ({ ...p, supplier: e.target.value }))}
                  className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground"
                >
                  <option value="">Choose a supplier</option>
                  {suppliers.map((s) => (
                    <option key={idOf(s)} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {suppliers.length === 0 && (
                  <p className="text-sm text-muted-foreground">Add a supplier first.</p>
                )}
              </Field>
              <Field id="po-delivery" label="Expected delivery">
                <Input
                  id="po-delivery"
                  type="date"
                  className={inputClass}
                  value={newOrder.expectedDelivery}
                  onChange={(e) => setNewOrder((p) => ({ ...p, expectedDelivery: e.target.value }))}
                />
              </Field>
            </div>

            <Field id="po-priority" label="Priority">
              <select
                id="po-priority"
                value={newOrder.priority}
                onChange={(e) => setNewOrder((p) => ({ ...p, priority: e.target.value }))}
                className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground sm:max-w-xs"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </Field>

            <div>
              <div className="mb-3 flex items-center justify-between">
                <p className={labelClass}>Items</p>
                <button
                  type="button"
                  onClick={addItem}
                  className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
                >
                  Add another item
                </button>
              </div>

              <ul className="space-y-4">
                {newOrder.items.map((item, index) => (
                  <li key={index} className="rounded-2xl border border-gray-200 bg-white p-4">
                    <div className="grid gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <Label htmlFor={`item-name-${index}`} className="sr-only">
                          Product {index + 1}
                        </Label>
                        <Input
                          id={`item-name-${index}`}
                          className="h-11 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
                          placeholder="Product name"
                          value={item.product}
                          onChange={(e) => updateItem(index, "product", e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label htmlFor={`item-qty-${index}`} className="sr-only">
                          Quantity
                        </Label>
                        <Input
                          id={`item-qty-${index}`}
                          type="number"
                          min="1"
                          className="h-11 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
                          placeholder="Qty"
                          value={item.quantity}
                          onChange={(e) => updateItem(index, "quantity", parseInt(e.target.value) || 1)}
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <Label htmlFor={`item-price-${index}`} className="sr-only">
                          Unit price
                        </Label>
                        <Input
                          id={`item-price-${index}`}
                          type="number"
                          min="0"
                          className="h-11 rounded-xl border-2 border-gray-200 bg-white px-4 text-base focus-visible:border-foreground focus-visible:ring-0"
                          placeholder="Unit price"
                          value={item.unitPrice}
                          onChange={(e) => updateItem(index, "unitPrice", parseFloat(e.target.value) || 0)}
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-base font-bold tabular-nums text-foreground">
                        {formatMoney(lineTotal(item))}
                      </span>
                      {newOrder.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItem(index)}
                          aria-label={`Remove item ${index + 1}`}
                          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              <p className="mt-4 text-right text-2xl font-extrabold tabular-nums tracking-tight text-foreground">
                Total {formatMoney(itemsTotal(newOrder.items))}
              </p>
            </div>

            <Field id="po-notes" label="Notes (optional)">
              <Textarea
                id="po-notes"
                rows={3}
                className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                placeholder="Anything the supplier should know"
                value={newOrder.notes}
                onChange={(e) => setNewOrder((p) => ({ ...p, notes: e.target.value }))}
              />
            </Field>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsOrderOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleAddOrder} disabled={saving}>
              {saving ? "Saving..." : "Create purchase order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------------- View order ---------------- */}
      <Dialog open={!!viewOrder} onOpenChange={(open) => !open && setViewOrder(null)}>
        <DialogContent className={cn(dialogClass, "sm:max-w-xl")}>
          {viewOrder && (
            <>
              <DialogHeader>
                <DialogTitle className={dialogTitleClass}>{orderNumber(viewOrder)}</DialogTitle>
                <DialogDescription className="text-base">{viewOrder.supplier}</DialogDescription>
              </DialogHeader>

              <div className="space-y-6">
                <div className="flex items-center justify-between gap-3">
                  <StatusPill status={viewOrder.status} />
                  <p className="text-3xl font-extrabold tabular-nums tracking-tight text-foreground">
                    {formatMoney(viewOrder.totalAmount)}
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl border border-gray-200 bg-white p-5">
                  <div>
                    <dt className="text-sm text-muted-foreground">Ordered</dt>
                    <dd className="text-base font-semibold text-foreground">
                      {dateText(viewOrder.orderDate || viewOrder.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">Expected</dt>
                    <dd className="text-base font-semibold text-foreground">
                      {dateText(viewOrder.expectedDelivery)}
                    </dd>
                  </div>
                  {viewOrder.priority && (
                    <div>
                      <dt className="text-sm text-muted-foreground">Priority</dt>
                      <dd className="text-base font-semibold capitalize text-foreground">
                        {viewOrder.priority}
                      </dd>
                    </div>
                  )}
                  {viewOrder.notes && (
                    <div className="col-span-2">
                      <dt className="text-sm text-muted-foreground">Notes</dt>
                      <dd className="text-base text-foreground">{viewOrder.notes}</dd>
                    </div>
                  )}
                </dl>

                {Array.isArray(viewOrder.items) && viewOrder.items.length > 0 && (
                  <div>
                    <p className="mb-2 font-mono text-sm uppercase tracking-widest text-muted-foreground">
                      Items
                    </p>
                    <ul className="divide-y divide-gray-200">
                      {viewOrder.items.map((item, i) => (
                        <li key={i} className="flex items-baseline justify-between gap-4 py-2.5">
                          <span className="text-base text-foreground">
                            {item.product}
                            <span className="ml-2 font-mono text-sm text-muted-foreground">
                              {item.quantity} × {formatMoney(item.unitPrice)}
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums text-foreground">
                            {formatMoney(lineTotal(item))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <DialogFooter className="flex-wrap gap-2 sm:gap-2">
                <Button variant="ghost" className={cancelBtn} onClick={() => setViewOrder(null)}>
                  Close
                </Button>
                {viewOrder.status === "pending" && (
                  <>
                    <Button
                      variant="outline"
                      className="h-11 rounded-full border-gray-200 bg-white px-6 text-base font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => changeStatus(viewOrder, "cancelled")}
                      disabled={saving}
                    >
                      Cancel order
                    </Button>
                    <Button
                      className={primaryBtn}
                      onClick={() => changeStatus(viewOrder, "approved")}
                      disabled={saving}
                    >
                      Approve
                    </Button>
                  </>
                )}
                {viewOrder.status === "approved" && (
                  <Button
                    className={primaryBtn}
                    onClick={() => changeStatus(viewOrder, "delivered")}
                    disabled={saving}
                  >
                    Mark delivered
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ---------------- Add supplier ---------------- */}
      <Dialog open={isSupplierOpen} onOpenChange={setIsSupplierOpen}>
        <DialogContent className={cn(dialogClass, "sm:max-w-md")}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Add a supplier</DialogTitle>
            <DialogDescription className="text-base">Someone you buy from.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-5 py-2">
            <Field id="supplier-name" label="Supplier name">
              <Input
                id="supplier-name"
                className={inputClass}
                placeholder="e.g. ABC Suppliers Ltd"
                value={newSupplier.name}
                onChange={(e) => setNewSupplier((p) => ({ ...p, name: e.target.value }))}
              />
            </Field>
            <Field id="supplier-contact" label="Phone number">
              <Input
                id="supplier-contact"
                type="tel"
                className={inputClass}
                placeholder="+254 700 123 456"
                value={newSupplier.contact}
                onChange={(e) => setNewSupplier((p) => ({ ...p, contact: e.target.value }))}
              />
            </Field>
            <Field id="supplier-email" label="Email address">
              <Input
                id="supplier-email"
                type="email"
                className={inputClass}
                placeholder="info@supplier.com"
                value={newSupplier.email}
                onChange={(e) => setNewSupplier((p) => ({ ...p, email: e.target.value }))}
              />
            </Field>
            <Field id="supplier-address" label="Address (optional)">
              <Textarea
                id="supplier-address"
                rows={2}
                className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                value={newSupplier.address}
                onChange={(e) => setNewSupplier((p) => ({ ...p, address: e.target.value }))}
              />
            </Field>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="ghost"
              className={cancelBtn}
              onClick={() => {
                setIsSupplierOpen(false);
                setNewSupplier(emptySupplier);
              }}
            >
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleAddSupplier} disabled={saving}>
              {saving ? "Adding..." : "Add supplier"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Purchasing;