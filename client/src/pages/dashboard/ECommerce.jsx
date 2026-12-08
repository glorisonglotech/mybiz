import { useState, useEffect, useMemo, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { v4 as uuidv4 } from "uuid";
import {
  ShoppingCart,
  Package,
  CreditCard,
  Plus,
  Link2,
  Copy,
  Share2,
  RefreshCw,
  AlertCircle,
  Download,
} from "lucide-react";
import api from "@/lib/api";
import { tenantStorefrontUrl } from "@/lib/tenant";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { useFinancial } from "@/context/FinancialContext";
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

// Heavy pieces load only when needed
const ProductCatalog = lazy(() => import("@/components/ecommerce/ProductCatalog"));
const SalesAnalytics = lazy(() => import("@/components/ecommerce/SalesAnalytics"));
const OrderTimeline = lazy(() => import("@/components/ecommerce/OrderTimeline"));
const EnhancedProductForm = lazy(() => import("@/components/ecommerce/EnhancedProductForm"));
const EnhancedOrderForm = lazy(() => import("@/components/ecommerce/EnhancedOrderForm"));
const RealTimeSync = lazy(() => import("@/components/ecommerce/RealTimeSync"));
const ModernOrderCard = lazy(() => import("@/components/ecommerce/ModernOrderCard"));

const ORDER_STATUSES = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled"];
const TIME_FRAMES = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "year", label: "This year" },
];
const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "orders", label: "Orders" },
  { id: "products", label: "Products" },
  { id: "analytics", label: "Analytics" },
];

/* -------------------- Helpers -------------------- */

const idOf = (item) => item?._id || item?.id;
const formatMoney = (n) => `KES ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;
const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });

const pad = (n) => String(n).padStart(2, "0");
const toDateInput = (value) => {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const orderTime = (o) => {
  const t = new Date(o.date || o.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
};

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
    Pending: "bg-amber-100 text-amber-900",
    Processing: "bg-gray-100 text-foreground",
    Shipped: "bg-foreground text-white",
    Delivered: "bg-accent text-accent-foreground",
    Paid: "bg-accent text-accent-foreground",
    Cancelled: "bg-destructive/10 text-destructive",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold",
        styles[status] || "bg-gray-100 text-foreground"
      )}
    >
      {status || "Unknown"}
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

function Block({ height = 120 }) {
  return (
    <div
      aria-hidden="true"
      className="animate-pulse rounded-3xl border border-gray-200 bg-white"
      style={{ height }}
    />
  );
}

function SectionTitle({ title, note, action }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">{title}</h2>
        {note && <p className="mt-1 text-base text-muted-foreground">{note}</p>}
      </div>
      {action}
    </div>
  );
}

function ErrorBanner({ message, onRetry }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 px-5 py-4 text-base font-medium text-destructive"
    >
      <AlertCircle className="h-5 w-5" aria-hidden="true" />
      <span className="flex-1">{message}</span>
      <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-4">
        Try again
      </button>
    </div>
  );
}

/* -------------------- Page -------------------- */

const ECommerce = () => {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const { refreshFinancialData } = useFinancial();

  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(true);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [ordersError, setOrdersError] = useState(null);
  const [productsError, setProductsError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [activeView, setActiveView] = useState("overview");
  const [timeFrame, setTimeFrame] = useState("month");
  const [visibleOrders, setVisibleOrders] = useState(10);

  // Order dialogs
  const [isAddOrderOpen, setIsAddOrderOpen] = useState(false);
  const [viewOrder, setViewOrder] = useState(null);
  const [editOrder, setEditOrder] = useState(null);
  const [deleteOrder, setDeleteOrder] = useState(null);

  // Product dialogs
  const [isProductFormOpen, setIsProductFormOpen] = useState(false);
  const [editProduct, setEditProduct] = useState(null);
  const [deleteProduct, setDeleteProduct] = useState(null);

  // Invite link
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [storefrontUrl, setStorefrontUrl] = useState(null);

  /* ---- Data ---- */

  const fetchOrdersData = async () => {
    if (!isAuthenticated) return false;
    setIsLoadingOrders(true);
    setOrdersError(null);

    try {
      const response = await api.get("/client/orders", { headers: authHeaders() });
      const data = response.data;
      setOrders(Array.isArray(data) ? data : data?.orders || []);
      return true;
    } catch (error) {
      console.error("Error fetching orders:", error);
      setOrdersError(error.response?.data?.message || error.message || "Failed to load orders");
      return false;
    } finally {
      setIsLoadingOrders(false);
    }
  };

  const fetchProductsData = async () => {
    if (!isAuthenticated) return false;
    setIsLoadingProducts(true);
    setProductsError(null);

    try {
      const response = await api.get("/products", { headers: authHeaders() });
      setProducts(Array.isArray(response.data) ? response.data : []);
      return true;
    } catch (error) {
      console.error("Error fetching products:", error);
      setProductsError(error.response?.data?.message || error.message || "Failed to load products");
      return false;
    } finally {
      setIsLoadingProducts(false);
    }
  };

  useEffect(() => {
    fetchOrdersData();
    fetchProductsData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  const handleManualRefresh = async () => {
    const results = await Promise.all([fetchProductsData(), fetchOrdersData()]);
    if (results.every(Boolean)) toast.success("Data refreshed");
    else toast.error("Some data could not be refreshed");
  };

  /* ---- Derived numbers ---- */

  const sortedOrders = useMemo(
    () => [...orders].sort((a, b) => orderTime(b) - orderTime(a)),
    [orders]
  );

  const revenue = useMemo(
    () => orders.reduce((sum, o) => sum + (Number(o.total) || 0), 0),
    [orders]
  );
  const avgOrder = orders.length > 0 ? revenue / orders.length : 0;

  const statusCounts = useMemo(() => {
    const counts = {};
    orders.forEach((o) => {
      const s = o.status || "Pending";
      counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [orders]);

  const topProducts = useMemo(() => {
    const sales = {};
    orders.forEach((order) => {
      order.items?.forEach((item) => {
        const key = item.product || item.name;
        if (!sales[key]) sales[key] = { name: item.name || "Unknown product", sales: 0, revenue: 0 };
        sales[key].sales += item.quantity || 1;
        sales[key].revenue += (item.price || 0) * (item.quantity || 1);
      });
    });
    return Object.values(sales)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 4);
  }, [orders]);

  const maxTopRevenue = topProducts[0]?.revenue || 0;

  const ordersValue = (v) => (ordersError ? "—" : v);

  /* ---- Order actions ---- */

  const handleEditOrderChange = (field, value) => {
    if (field === "customerName" || field === "customerEmail") {
      setEditOrder((prev) => ({
        ...prev,
        customer: {
          ...(prev?.customer || {}),
          [field === "customerName" ? "name" : "email"]: value,
        },
      }));
    } else {
      setEditOrder((prev) => ({ ...prev, [field]: value }));
    }
  };

  const handleUpdateOrder = async () => {
    if (!editOrder) return;
    setSaving(true);
    try {
      const response = await api.put(
        `/orders/${idOf(editOrder)}`,
        { ...editOrder, total: Number(editOrder.total) || 0 },
        { headers: authHeaders() }
      );
      setOrders((prev) => prev.map((o) => (idOf(o) === idOf(response.data) ? response.data : o)));
      setEditOrder(null);
      toast.success("Order updated.");

      if (response.data.status === "Paid" || response.data.paymentStatus === "Paid") {
        refreshFinancialData?.();
      }
    } catch (error) {
      toast.error("We couldn't update this order.");
      console.error("Error updating order:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deleteOrder) return;
    setSaving(true);
    try {
      const id = idOf(deleteOrder);
      await api.delete(`/client/orders/${id}`, { headers: authHeaders() });
      setOrders((prev) => prev.filter((o) => idOf(o) !== id));
      if (deleteOrder.paymentStatus === "Paid") refreshFinancialData?.();
      setDeleteOrder(null);
      toast.success("Order deleted.");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to delete order");
      console.error("Error deleting order:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleOrderSubmit = async (orderData) => {
    try {
      const response = await api.post("/client/orders", orderData, {
        headers: { ...authHeaders(), "Content-Type": "application/json" },
      });
      setOrders((prev) => [...prev, response.data]);
      setIsAddOrderOpen(false);
      toast.success("Order created.");

      if (response.data.status === "Paid" || response.data.paymentStatus === "Paid") {
        refreshFinancialData?.();
      }
    } catch (error) {
      toast.error(error.response?.data?.error || "Failed to create order");
    }
  };

  /* ---- Product actions ---- */

  const openAddProduct = () => {
    setEditProduct(null);
    setIsProductFormOpen(true);
  };

  const openEditProduct = (product) => {
    setEditProduct(product);
    setIsProductFormOpen(true);
  };

  const closeProductForm = () => {
    setIsProductFormOpen(false);
    setEditProduct(null);
  };

  const handleProductSubmit = async (productData) => {
    try {
      const config = { headers: { ...authHeaders(), "Content-Type": "application/json" } };

      if (editProduct) {
        const response = await api.put(`/products/${idOf(editProduct)}`, productData, config);
        setProducts((prev) => prev.map((p) => (idOf(p) === idOf(response.data) ? response.data : p)));
        toast.success("Product updated.");
      } else {
        const response = await api.post("/products", productData, config);
        setProducts((prev) => [...prev, response.data]);
        toast.success("Product added.");
      }
      closeProductForm();
    } catch (error) {
      toast.error(error.response?.data?.error || "Failed to save product");
    }
  };

  const handleDeleteProduct = async () => {
    if (!deleteProduct) return;
    setSaving(true);
    try {
      const id = idOf(deleteProduct);
      await api.delete(`/products/${id}`, { headers: authHeaders() });
      setProducts((prev) => prev.filter((p) => idOf(p) !== id));
      setDeleteProduct(null);
      toast.success("Product deleted.");
    } catch (error) {
      toast.error("Failed to delete product");
    } finally {
      setSaving(false);
    }
  };

  /* ---- Realtime updates ---- */

  const upsert = (setter) => (data) =>
    setter((prev) => {
      const index = prev.findIndex((item) => idOf(item) === idOf(data));
      if (index === -1) return [...prev, data];
      const next = [...prev];
      next[index] = data;
      return next;
    });

  const handleProductRealTimeUpdate = upsert(setProducts);

  const handleOrderRealTimeUpdate = (data) => {
    upsert(setOrders)(data);
    if (data.status === "Paid" || data.paymentStatus === "Paid") refreshFinancialData?.();
  };

  const handleStockRealTimeUpdate = (data) => {
    setProducts((prev) =>
      prev.map((p) =>
        idOf(p) === data.productId ? { ...p, stockQuantity: data.stockQuantity } : p
      )
    );
  };

  /* ---- Export ---- */

  const handleExportData = () => {
    try {
      const blob = new Blob([JSON.stringify({ products, orders }, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `store-data-${toDateInput(new Date())}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Data exported.");
    } catch (error) {
      toast.error("Failed to export data");
    }
  };

  /* ---- Invite link ---- */

  // The tenant's public storefront address (acme.mybiz.com). Falls back to
  // the platform origin when the tenant address cannot be resolved.
  const resolveStorefrontBase = async () => {
    if (storefrontUrl) return storefrontUrl;
    try {
      const { data } = await api.get("/tenant/addresses", { headers: authHeaders() });
      // Prefer the client-side builder so localhost dev keeps protocol+port.
      const url = tenantStorefrontUrl(data?.subdomain) || data?.url;
      if (url) {
        setStorefrontUrl(url);
        return url;
      }
    } catch {
      // Tenant addresses are best-effort; the platform link still works.
    }
    return window.location.origin;
  };

  const generateInviteLink = async () => {
    setIsGenerating(true);
    try {
      const token = localStorage.getItem("token");
      if (!token) throw new Error("No authentication token found. Please log in again.");

      const code = uuidv4().replace(/-/g, "").substring(0, 12);
      await api.post("/user/invite-code", { inviteCode: code }, { headers: authHeaders() });
      const base = await resolveStorefrontBase();
      setInviteLink(`${base}/client/signup/${code}`);
      toast.success("Invite link ready. Share it with your clients.");
    } catch (error) {
      const message = error.response?.data?.error || error.message;
      toast.error(`Failed to generate invite link: ${message}`);
      console.error("Error generating invite code:", error.response?.data || error.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const copyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      toast.success("Invite link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it by hand.");
    }
  };

  const shareInviteLink = () => {
    if (navigator.share) {
      navigator
        .share({
          title: "Join my store",
          text: "You've been invited to my online store.",
          url: inviteLink,
        })
        .catch(() => {});
    } else {
      copyInviteLink();
    }
  };

  const openStore = async () => {
    const base = await resolveStorefrontBase();
    const code = user?.inviteCode;
    window.open(code ? `${base}/client/store/${code}` : `${base}/store`, "_blank");
  };

  const renderOrderCards = (list) => (
    <Suspense fallback={<Block height={160} />}>
      <div className="space-y-4">
        {list.map((order) => (
          <ModernOrderCard
            key={idOf(order)}
            order={order}
            onView={setViewOrder}
            onEdit={(o) => setEditOrder({ ...o })}
            onDelete={setDeleteOrder}
          />
        ))}
      </div>
    </Suspense>
  );

  const ordersEmpty = (
    <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-14 text-center">
      <p className="text-2xl font-bold tracking-tight text-foreground">No orders yet.</p>
      <p className="mt-2 max-w-sm text-base text-muted-foreground">
        Create your first order, or share your store link and let customers order for themselves.
      </p>
      <Button className={cn(primaryBtn, "mt-6")} onClick={() => setIsAddOrderOpen(true)}>
        <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
        Create order
      </Button>
    </div>
  );

  return (
    <div className="space-y-12 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 xl:flex-row xl:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            Your online store, <span className="text-muted-foreground">in one view.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Orders, products and customers, kept in step.
          </p>
          <div className="mt-3">
            <Suspense fallback={null}>
              <RealTimeSync
                onProductUpdate={handleProductRealTimeUpdate}
                onOrderUpdate={handleOrderRealTimeUpdate}
                onStockUpdate={handleStockRealTimeUpdate}
                onManualRefresh={handleManualRefresh}
              />
            </Suspense>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button
            type="button"
            onClick={openStore}
            className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
          >
            View store
          </button>
          <button
            type="button"
            onClick={() => setIsInviteOpen(true)}
            className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
          >
            Invite clients
          </button>
          <Button
            variant="outline"
            className="h-11 rounded-full px-5 text-base font-semibold"
            onClick={openAddProduct}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add product
          </Button>
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={() => setIsAddOrderOpen(true)}
          >
            <ShoppingCart className="mr-2 h-4 w-4" aria-hidden="true" />
            Create order
          </Button>
        </div>
      </div>

      {/* View switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="View" className="flex flex-wrap rounded-full border border-gray-200 bg-white p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={activeView === v.id}
              onClick={() => setActiveView(v.id)}
              className={cn(
                "rounded-full px-5 py-2 text-base font-semibold transition-colors",
                activeView === v.id
                  ? "bg-foreground text-white"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {v.label}
              {v.id === "products" && !isLoadingProducts && (
                <span className="ml-2 tabular-nums opacity-70">{products.length}</span>
              )}
              {v.id === "orders" && !isLoadingOrders && (
                <span className="ml-2 tabular-nums opacity-70">{orders.length}</span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleExportData}
          className="inline-flex items-center gap-2 text-base font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export data
        </button>
      </div>

      {/* ---------------- Overview ---------------- */}
      {activeView === "overview" && (
        <>
          {ordersError && <ErrorBanner message={ordersError} onRetry={fetchOrdersData} />}
          {productsError && <ErrorBanner message={productsError} onRetry={fetchProductsData} />}

          {/* Numbers */}
          <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {isLoadingOrders && isLoadingProducts ? (
              <>
                <div className="sm:col-span-2 xl:row-span-2">
                  <Block height={300} />
                </div>
                <Block height={142} />
                <Block height={142} />
                <div className="sm:col-span-2">
                  <Block height={142} />
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2 xl:row-span-2 xl:p-8">
                  <div className="flex items-center justify-between">
                    <p className="text-base font-medium text-white/70">Revenue</p>
                    <CreditCard className="h-5 w-5 text-primary" aria-hidden="true" />
                  </div>
                  <div className="mt-16 xl:mt-24">
                    <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
                      {ordersValue(formatMoney(revenue))}
                    </p>
                    <p className="mt-5 text-base text-white/70">
                      From {ordersValue(orders.length.toLocaleString())} orders in total
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-base font-medium text-muted-foreground">Orders</p>
                    <ShoppingCart className="h-5 w-5 text-primary" aria-hidden="true" />
                  </div>
                  <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
                    {ordersValue(orders.length.toLocaleString())}
                  </p>
                </div>

                <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-base font-medium text-muted-foreground">Products</p>
                    <Package className="h-5 w-5 text-primary" aria-hidden="true" />
                  </div>
                  <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
                    {productsError ? "—" : products.length.toLocaleString()}
                  </p>
                </div>

                <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6 sm:col-span-2">
                  <p className="text-base font-medium text-muted-foreground">Average order</p>
                  <div className="mt-8">
                    <p className="truncate text-4xl font-extrabold tracking-tight text-foreground">
                      {ordersValue(formatMoney(avgOrder))}
                    </p>
                    <p className="mt-3 text-sm text-muted-foreground">Revenue divided by orders</p>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Recent orders and top products */}
          <div className="grid gap-10 lg:grid-cols-3">
            <section className="lg:col-span-2">
              <SectionTitle
                title="Recent orders"
                note="The latest five, newest first."
                action={
                  <Button
                    variant="ghost"
                    className="h-10 rounded-full px-4 text-base"
                    onClick={fetchOrdersData}
                    disabled={isLoadingOrders}
                  >
                    <RefreshCw
                      className={cn("mr-2 h-4 w-4", isLoadingOrders && "animate-spin")}
                    />
                    Refresh
                  </Button>
                }
              />

              {isLoadingOrders ? (
                <div className="space-y-4">
                  <Block height={150} />
                  <Block height={150} />
                  <Block height={150} />
                </div>
              ) : ordersError ? null : orders.length === 0 ? (
                ordersEmpty
              ) : (
                <>
                  {renderOrderCards(sortedOrders.slice(0, 5))}
                  {orders.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setActiveView("orders")}
                      className="mt-6 text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
                    >
                      See all {orders.length} orders
                    </button>
                  )}
                </>
              )}
            </section>

            <section>
              <SectionTitle title="Best sellers" note="Top products by revenue." />
              {isLoadingOrders ? (
                <Block height={260} />
              ) : topProducts.length === 0 ? (
                <p className="rounded-3xl border border-gray-200 bg-white p-6 text-base text-muted-foreground">
                  No product sales yet. Top sellers will appear here.
                </p>
              ) : (
                <ol className="space-y-5">
                  {topProducts.map((product, index) => (
                    <li key={`${product.name}-${index}`}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="flex items-baseline gap-3 text-base font-semibold text-foreground">
                          <span className="font-mono text-sm tabular-nums text-muted-foreground">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          {product.name}
                        </p>
                        <p className="text-base font-bold tabular-nums text-foreground">
                          {formatMoney(product.revenue)}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{
                              width: `${maxTopRevenue ? (product.revenue / maxTopRevenue) * 100 : 0}%`,
                            }}
                          />
                        </div>
                        <span className="text-sm text-muted-foreground">{product.sales} sold</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          {/* Order status */}
          {!isLoadingOrders && !ordersError && orders.length > 0 && (
            <section aria-label="Orders by status">
              <SectionTitle title="Where orders stand" />
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {ORDER_STATUSES.map((status) => (
                  <div key={status} className="rounded-3xl border border-gray-200 bg-white p-5">
                    <dt className="text-base text-muted-foreground">{status}</dt>
                    <dd
                      className={cn(
                        "mt-2 text-4xl font-extrabold tabular-nums tracking-tight",
                        (statusCounts[status] || 0) === 0 ? "text-muted-foreground" : "text-foreground"
                      )}
                    >
                      {statusCounts[status] || 0}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {/* Timeline */}
          <Suspense fallback={<Block height={200} />}>
            <OrderTimeline orders={orders} limit={15} />
          </Suspense>
        </>
      )}

      {/* ---------------- Orders ---------------- */}
      {activeView === "orders" && (
        <section>
          <SectionTitle
            title="All orders"
            note={`${orders.length} in total, newest first.`}
            action={
              <Button
                variant="ghost"
                className="h-10 rounded-full px-4 text-base"
                onClick={fetchOrdersData}
                disabled={isLoadingOrders}
              >
                <RefreshCw className={cn("mr-2 h-4 w-4", isLoadingOrders && "animate-spin")} />
                Refresh
              </Button>
            }
          />
          {ordersError && <ErrorBanner message={ordersError} onRetry={fetchOrdersData} />}
          {isLoadingOrders ? (
            <div className="space-y-4">
              <Block height={150} />
              <Block height={150} />
            </div>
          ) : orders.length === 0 && !ordersError ? (
            ordersEmpty
          ) : (
            <>
              {renderOrderCards(sortedOrders.slice(0, visibleOrders))}
              {orders.length > visibleOrders && (
                <Button
                  variant="outline"
                  className="mt-6 h-11 rounded-full px-6 text-base font-semibold"
                  onClick={() => setVisibleOrders((n) => n + 10)}
                >
                  Show more
                </Button>
              )}
            </>
          )}
        </section>
      )}

      {/* ---------------- Products ---------------- */}
      {activeView === "products" && (
        <section>
          {productsError && <ErrorBanner message={productsError} onRetry={fetchProductsData} />}
          <Suspense fallback={<Block height={300} />}>
            <ProductCatalog
              products={products}
              onEdit={openEditProduct}
              onDelete={setDeleteProduct}
              onView={openEditProduct}
            />
          </Suspense>
        </section>
      )}

      {/* ---------------- Analytics ---------------- */}
      {activeView === "analytics" && (
        <section id="analytics-section" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-foreground">Sales analytics</h2>
              <p className="mt-1 text-base text-muted-foreground">How your sales are trending.</p>
            </div>
            <div role="group" aria-label="Time period" className="flex rounded-full border border-gray-200 bg-white p-1">
              {TIME_FRAMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={timeFrame === t.id}
                  onClick={() => setTimeFrame(t.id)}
                  className={cn(
                    "rounded-full px-4 py-2 text-base font-semibold transition-colors",
                    timeFrame === t.id
                      ? "bg-foreground text-white"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <Suspense fallback={<Block height={300} />}>
            <SalesAnalytics orders={orders} timeFrame={timeFrame} />
          </Suspense>
        </section>
      )}

      {/* ---------------- Dialogs ---------------- */}

      {/* View order */}
      <Dialog open={!!viewOrder} onOpenChange={(open) => !open && setViewOrder(null)}>
        <DialogContent className={dialogClass}>
          {viewOrder && (
            <>
              <DialogHeader>
                <DialogTitle className={dialogTitleClass}>
                  Order {viewOrder.orderId || idOf(viewOrder)}
                </DialogTitle>
                <DialogDescription className="text-base">
                  {viewOrder.date ? new Date(viewOrder.date).toLocaleString() : "No date recorded"}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <StatusPill status={viewOrder.status} />
                  <p className="text-3xl font-extrabold tabular-nums tracking-tight text-foreground">
                    {formatMoney(viewOrder.total)}
                  </p>
                </div>

                <dl className="divide-y divide-border rounded-2xl border border-gray-200 bg-white px-5">
                  <div className="py-3">
                    <dt className="text-sm text-muted-foreground">Customer</dt>
                    <dd className="text-base font-semibold text-foreground">
                      {viewOrder.customer?.name || "Not recorded"}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-sm text-muted-foreground">Email</dt>
                    <dd className="text-base font-semibold text-foreground">
                      {viewOrder.customer?.email || "Not recorded"}
                    </dd>
                  </div>
                  {viewOrder.notes && (
                    <div className="py-3">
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
                    <ul className="divide-y divide-border">
                      {viewOrder.items.map((item, i) => (
                        <li key={i} className="flex items-baseline justify-between gap-4 py-2.5">
                          <span className="text-base text-foreground">
                            {item.name || "Item"}
                            <span className="ml-2 font-mono text-sm text-muted-foreground">
                              × {item.quantity || 1}
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums text-foreground">
                            {formatMoney((item.price || 0) * (item.quantity || 1))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <DialogFooter className="gap-2 sm:gap-2">
                <Button variant="ghost" className={cancelBtn} onClick={() => setViewOrder(null)}>
                  Close
                </Button>
                <Button
                  className={primaryBtn}
                  onClick={() => {
                    setEditOrder({ ...viewOrder });
                    setViewOrder(null);
                  }}
                >
                  Edit order
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit order */}
      <Dialog open={!!editOrder} onOpenChange={(open) => !open && setEditOrder(null)}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Edit order</DialogTitle>
            <DialogDescription className="text-base">Update the order details.</DialogDescription>
          </DialogHeader>
          {editOrder && (
            <div className="grid gap-5 py-2">
              <Field id="edit-customer" label="Customer name">
                <Input
                  id="edit-customer"
                  className={inputClass}
                  value={editOrder.customer?.name || ""}
                  onChange={(e) => handleEditOrderChange("customerName", e.target.value)}
                />
              </Field>
              <Field id="edit-email" label="Customer email">
                <Input
                  id="edit-email"
                  type="email"
                  className={inputClass}
                  value={editOrder.customer?.email || ""}
                  onChange={(e) => handleEditOrderChange("customerEmail", e.target.value)}
                />
              </Field>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field id="edit-date" label="Order date">
                  <Input
                    id="edit-date"
                    type="date"
                    className={inputClass}
                    value={toDateInput(editOrder.date)}
                    onChange={(e) => handleEditOrderChange("date", e.target.value)}
                  />
                </Field>
                <Field id="edit-total" label="Total (KES)">
                  <Input
                    id="edit-total"
                    type="number"
                    min="0"
                    step="0.01"
                    className={inputClass}
                    value={editOrder.total ?? ""}
                    onChange={(e) => handleEditOrderChange("total", e.target.value)}
                  />
                </Field>
              </div>
              <Field id="edit-status" label="Status">
                <select
                  id="edit-status"
                  value={editOrder.status || "Pending"}
                  onChange={(e) => handleEditOrderChange("status", e.target.value)}
                  className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground"
                >
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="edit-notes" label="Notes (optional)">
                <Textarea
                  id="edit-notes"
                  className="min-h-[88px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                  value={editOrder.notes || ""}
                  onChange={(e) => handleEditOrderChange("notes", e.target.value)}
                />
              </Field>
              {Array.isArray(editOrder.items) && (
                <p className="text-sm text-muted-foreground">
                  This order has {editOrder.items.length}{" "}
                  {editOrder.items.length === 1 ? "item" : "items"}. Items can&rsquo;t be changed
                  here.
                </p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setEditOrder(null)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleUpdateOrder} disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete order */}
      <Dialog open={!!deleteOrder} onOpenChange={(open) => !open && setDeleteOrder(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Delete this order?</DialogTitle>
            <DialogDescription className="text-base">
              {deleteOrder
                ? `Order ${deleteOrder.orderId || idOf(deleteOrder)} will be removed. This can't be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setDeleteOrder(null)}>
              Keep it
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleDeleteOrder}
              disabled={saving}
            >
              {saving ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete product */}
      <Dialog open={!!deleteProduct} onOpenChange={(open) => !open && setDeleteProduct(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Delete this product?</DialogTitle>
            <DialogDescription className="text-base">
              {deleteProduct
                ? `${deleteProduct.name} will be removed from your store. This can't be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setDeleteProduct(null)}>
              Keep it
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleDeleteProduct}
              disabled={saving}
            >
              {saving ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invite clients */}
      <Dialog open={isInviteOpen} onOpenChange={setIsInviteOpen}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Invite clients</DialogTitle>
            <DialogDescription className="text-base">
              Make a link that is yours alone. Clients who sign up with it will only see your
              products.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {!inviteLink ? (
              <Button
                onClick={generateInviteLink}
                disabled={isGenerating}
                className={cn(primaryBtn, "w-full")}
              >
                <Link2 className="mr-2 h-4 w-4" aria-hidden="true" />
                {isGenerating ? "Making your link..." : "Make invite link"}
              </Button>
            ) : (
              <>
                <Input
                  readOnly
                  aria-label="Invite link"
                  value={inviteLink}
                  onFocus={(e) => e.target.select()}
                  className={cn(inputClass, "font-mono text-sm")}
                />
                <div className="flex gap-2">
                  <Button
                    onClick={copyInviteLink}
                    variant="outline"
                    className="h-11 flex-1 rounded-full text-base font-semibold"
                  >
                    <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
                    Copy link
                  </Button>
                  <Button onClick={shareInviteLink} className={cn(primaryBtn, "flex-1")}>
                    <Share2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    Share
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Product form (add and edit) */}
      <Suspense fallback={null}>
        <EnhancedProductForm
          isOpen={isProductFormOpen}
          onClose={closeProductForm}
          onSubmit={handleProductSubmit}
          initialData={editProduct}
          mode={editProduct ? "edit" : "add"}
        />
      </Suspense>

      {/* Order form */}
      <Suspense fallback={null}>
        <EnhancedOrderForm
          isOpen={isAddOrderOpen}
          onClose={() => setIsAddOrderOpen(false)}
          onSubmit={handleOrderSubmit}
          products={products}
          mode="add"
        />
      </Suspense>
    </div>
  );
};

export default ECommerce;