import { useState, useEffect, useMemo, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ShoppingCart,
  Search,
  Plus,
  Minus,
  Trash2,
  User,
  Heart,
  MessageCircle,
  History,
  Calendar,
  Clock,
  MapPin,
  Phone,
  Mail,
  Pencil,
  LogOut,
} from "lucide-react";
import api, { customerAPI } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ProductDetailDialog from "@/components/storefront/ProductDetailDialog";
import CheckoutFlow from "@/components/storefront/CheckoutFlow";
import ServiceBookingFlow from "@/components/storefront/ServiceBookingFlow";
import OrderHistory from "@/components/storefront/OrderHistory";
import BookingHistory from "@/components/storefront/BookingHistory";
import LiveChatWidget from "@/components/storefront/LiveChatWidget";
import ChatInterface from "@/components/storefront/ChatInterface";
import NotificationBell from "@/components/storefront/NotificationBell";
import DiscountBanner from "@/components/storefront/DiscountBanner";
import { useCart } from "@/context/CartContext";
import { useSocket } from "@/context/SocketContext";
import { useCustomerAuth } from "@/context/CustomerAuthContext";
import { NotificationProvider } from "@/context/NotificationContext";

const TABS = [
  { id: "shop", label: "Shop", icon: ShoppingCart },
  { id: "services", label: "Services", icon: Calendar },
  { id: "chats", label: "Messages", icon: MessageCircle },
  { id: "orders", label: "Orders", icon: History },
  { id: "account", label: "Account", icon: User },
];

/* -------------------- Helpers -------------------- */

const idOf = (item) => item?._id || item?.id;

const formatMoney = (n) =>
  `KES ${(Number(n) || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;

const stockOf = (p) => Number(p.stockQuantity ?? p.stock) || 0;

// Discounts arrive with either {discountType, discountValue} or {type, value}
const discountParts = (d) => ({
  type: d.discountType || d.type,
  value: Number(d.discountValue ?? d.value) || 0,
});

const applyDiscount = (price, d) => {
  const base = Number(price) || 0;
  const { type, value } = discountParts(d);
  if (!value) return base;
  const result = type === "percentage" ? base - (base * value) / 100 : base - value;
  return Math.max(0, result);
};

const discountLabel = (d) => {
  const { type, value } = discountParts(d);
  return type === "percentage" ? `-${value}%` : `-KES ${value.toLocaleString("en-KE")}`;
};

// A wishlist entry may be a product or a {productId: product} record
const wishlistProduct = (item) => (item?.productId && typeof item.productId === "object" ? item.productId : item);
const wishlistProductId = (item) =>
  item?.productId?._id || item?.productId || item?._id || item?.id;

const getGuestId = () => {
  let id = localStorage.getItem("guestId");
  if (!id) {
    id = `guest_${Date.now()}`;
    localStorage.setItem("guestId", id);
  }
  return id;
};

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";

/* -------------------- Small components -------------------- */

// Photo, or the first letter of the name if there is none
function Picture({ item, className }) {
  const [failed, setFailed] = useState(false);

  if (!item.image || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "flex items-center justify-center border border-gray-200 bg-white text-6xl font-extrabold text-muted-foreground/50",
          className
        )}
      >
        {(item.name || "?").charAt(0).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={item.image}
      alt={item.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("object-cover", className)}
    />
  );
}

function HeartButton({ active, onClick, className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={active ? "Remove from wishlist" : "Save to wishlist"}
      className={cn(
        "flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white shadow-sm transition-colors hover:bg-gray-50",
        active ? "text-destructive" : "text-muted-foreground hover:text-foreground",
        className
      )}
    >
      <Heart className={cn("h-5 w-5", active && "fill-current")} aria-hidden="true" />
    </button>
  );
}

function Price({ price, discount, large = false }) {
  if (!discount) {
    return (
      <span className={cn("font-extrabold tabular-nums text-foreground", large ? "text-2xl" : "text-lg")}>
        {formatMoney(price)}
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className={cn("font-extrabold tabular-nums text-foreground", large ? "text-2xl" : "text-lg")}>
        {formatMoney(applyDiscount(price, discount))}
      </span>
      <span className="text-sm tabular-nums text-muted-foreground line-through">
        {formatMoney(price)}
      </span>
      <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-white">
        {discountLabel(discount)}
      </span>
    </span>
  );
}

function SignInPrompt({ title, text, onSignIn, onRegister }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-14 text-center">
      <p className="text-2xl font-bold tracking-tight text-foreground">{title}</p>
      <p className="mt-2 text-base text-muted-foreground">{text}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button className={primaryBtn} onClick={onSignIn}>
          Sign in
        </Button>
        {onRegister && (
          <Button variant="outline" className={cancelBtn} onClick={onRegister}>
            Create account
          </Button>
        )}
      </div>
    </div>
  );
}

/* -------------------- Page -------------------- */

const ClientStorefront = ({ inviteCode: inviteCodeOverride } = {}) => {
  const { inviteCode: inviteCodeParam } = useParams();
  const inviteCode = inviteCodeOverride || inviteCodeParam;
  const navigate = useNavigate();
  const { customer, logout, loading: authLoading } = useCustomerAuth();
  const { socket, connected } = useSocket();
  const {
    items: cart,
    add: addCartItem,
    update: updateCartQty,
    remove: removeCartItem,
    clear: clearCart,
    total: cartTotal,
    count: cartItemCount,
  } = useCart();

  const [activeTab, setActiveTab] = useState("shop");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [products, setProducts] = useState([]);
  const [services, setServices] = useState([]);
  const [locations, setLocations] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [activeDiscounts, setActiveDiscounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [wishlist, setWishlist] = useState([]);
  const [storeOwner, setStoreOwner] = useState({ businessName: "", ownerName: "" });

  const [cartOpen, setCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [serviceDetails, setServiceDetails] = useState(null);
  const [selectedService, setSelectedService] = useState(null);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showServiceBooking, setShowServiceBooking] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editFormData, setEditFormData] = useState({ name: "", phone: "" });

  const loginUrl = `/client/login/${inviteCode}`;
  const registerUrl = `/client/signup/${inviteCode}`;

  /* ---- Store details ---- */

  useEffect(() => {
    if (!inviteCode) return;
    let cancelled = false;

    api
      .get(`/public/store-owner/${inviteCode}`)
      .then((res) => {
        if (cancelled) return;
        setStoreOwner({
          businessName: res.data.businessName || res.data.name || "",
          ownerName: res.data.name || "",
          email: res.data.businessEmail,
          phone: res.data.businessPhone,
          address: res.data.businessAddress,
        });
      })
      .catch((error) => {
        console.error("Error fetching store owner:", error);
        toast.error("Could not load store information.");
      });

    return () => {
      cancelled = true;
    };
  }, [inviteCode]);

  /* ---- Store data (shows the spinner only the first time) ---- */

  const loadStore = useCallback(async () => {
    try {
      const [productsRes, locationsRes, teamRes, servicesRes, discountsRes] =
        await Promise.allSettled([
          api.get("/public/products", { params: { inviteCode } }),
          api.get("/public/locations", { params: { inviteCode } }),
          api.get("/public/team", { params: { inviteCode } }),
          api.get("/public/services", { params: { inviteCode } }),
          api.get("/public/discounts", { params: { inviteCode, active: true } }),
        ]);

      const list = (res) => (res.status === "fulfilled" && Array.isArray(res.value.data) ? res.value.data : null);

      const productList = list(productsRes);
      if (productList) setProducts(productList);

      const locationList = list(locationsRes);
      if (locationList) {
        setLocations(locationList);
        setSelectedLocation((prev) => prev || locationList[0] || null);
      }

      const teamList = list(teamRes);
      if (teamList) setTeamMembers(teamList);

      const serviceList = list(servicesRes);
      if (serviceList) {
        setServices(
          serviceList.map((s) => ({
            _id: s._id,
            id: s._id,
            name: s.name,
            description: s.description || "",
            price: s.price || 0,
            duration: s.duration || "60 min",
            category: s.category || "",
            bookings: s.bookings || 0,
            rating: s.rating,
            staff: s.availableTeamMembers?.length || 0,
            image: s.image,
          }))
        );
      }

      const discountList = list(discountsRes);
      if (discountList) setActiveDiscounts(discountList.filter((d) => d.active !== false));
    } catch (error) {
      console.error("Error fetching data:", error);
      toast.error("Could not load some information. Please refresh.");
    } finally {
      setLoading(false);
    }
  }, [inviteCode]);

  useEffect(() => {
    loadStore();
    const id = setInterval(loadStore, 30000);
    return () => clearInterval(id);
  }, [loadStore]);

  /* ---- Discounts ---- */

  const productDiscounts = useMemo(() => {
    const map = new Map();
    activeDiscounts.forEach((d) =>
      (d.applicableProducts || []).forEach((pid) => {
        if (!map.has(String(pid))) map.set(String(pid), d);
      })
    );
    return map;
  }, [activeDiscounts]);

  const serviceDiscounts = useMemo(() => {
    const map = new Map();
    activeDiscounts.forEach((d) =>
      (d.applicableServices || []).forEach((sid) => {
        if (!map.has(String(sid))) map.set(String(sid), d);
      })
    );
    return map;
  }, [activeDiscounts]);

  /* ---- Wishlist ---- */

  useEffect(() => {
    const loadWishlist = async () => {
      try {
        const token = localStorage.getItem("customerToken");
        const response = token
          ? await api.get("/wishlist", { headers: { Authorization: `Bearer ${token}` } })
          : await api.get(`/wishlist?guestId=${getGuestId()}`);
        setWishlist(Array.isArray(response.data) ? response.data : []);
      } catch (error) {
        console.error("Error loading wishlist:", error);
      }
    };

    loadWishlist();
  }, [inviteCode]);

  const isWishlisted = (productId) =>
    wishlist.some((item) => String(wishlistProductId(item)) === String(productId));

  const toggleWishlist = async (product) => {
    const productId = idOf(product);
    const wasSaved = isWishlisted(productId);
    const token = localStorage.getItem("customerToken");

    const removeLocal = () =>
      setWishlist((prev) => prev.filter((i) => String(wishlistProductId(i)) !== String(productId)));
    const addLocal = () => setWishlist((prev) => [...prev, product]);

    // Update the screen first, undo if the server says no
    if (wasSaved) removeLocal();
    else addLocal();

    try {
      if (wasSaved) {
        if (token) {
          await api.delete(`/wishlist/${productId}`, { headers: { Authorization: `Bearer ${token}` } });
        } else {
          await api.delete(`/wishlist/${productId}?guestId=${getGuestId()}`);
        }
        toast.info(`${product.name} removed from your wishlist`);
      } else {
        if (token) {
          await api.post("/wishlist", { productId }, { headers: { Authorization: `Bearer ${token}` } });
        } else {
          await api.post("/wishlist", { productId, guestId: getGuestId() });
        }
        toast.success(`${product.name} saved to your wishlist`);
      }
    } catch (error) {
      console.error("Error updating wishlist:", error);
      toast.error("Failed to update wishlist. Please try again.");
      if (wasSaved) addLocal();
      else removeLocal();
    }
  };

  /* ---- Live updates ---- */

  useEffect(() => {
    if (!socket || !connected || !inviteCode) return undefined;

    socket.emit("join_storefront", inviteCode);

    const upsert = (setter, key) => (data) => {
      const item = data[key];
      if (!item) return;
      if (data.type === "insert") {
        setter((prev) => (prev.some((x) => idOf(x) === idOf(item)) ? prev : [item, ...prev]));
      } else if (data.type === "update") {
        setter((prev) => prev.map((x) => (idOf(x) === idOf(item) ? item : x)));
      } else if (data.type === "delete") {
        setter((prev) => prev.filter((x) => idOf(x) !== idOf(item)));
      }
    };

    const handlers = {
      product_sync: upsert(setProducts, "product"),
      service_sync: upsert(setServices, "service"),
      location_sync: upsert(setLocations, "location"),
      team_sync: upsert(setTeamMembers, "team"),
      stock_alert: (data) => {
        if (data.alertType === "out_of_stock") {
          toast.error(`${data.product.name} just sold out.`);
        }
      },
      order_updated: (data) => {
        if (data.order.customer?.email === customer?.email) {
          toast.info(`Your order is now ${data.order.status}.`);
        }
      },
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => {
      socket.emit("leave_storefront", inviteCode);
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
    };
  }, [socket, connected, inviteCode, customer]);

  /* ---- Shop ---- */

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch =
        !q ||
        (p.name || "").toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q);
      const matchesCategory = categoryFilter === "all" || p.category === categoryFilter;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchQuery, categoryFilter]);

  const addToCart = (product) => {
    const productId = idOf(product);
    const available = stockOf(product);
    const existing = cart.find((item) => idOf(item) === productId);

    if (existing) {
      if (existing.quantity < available) {
        updateCartQty(productId, existing.quantity + 1);
        toast.success(`${product.name}: quantity increased`);
      } else {
        toast.error(`Only ${available} available.`);
      }
    } else {
      addCartItem(
        { ...product, _id: productId, id: productId, stock: available, stockQuantity: available },
        1
      );
      toast.success(`${product.name} added to your cart`);
    }
  };

  const removeFromCart = (productId) => {
    const item = cart.find((i) => idOf(i) === productId);
    removeCartItem(productId);
    if (item) toast.info(`${item.name} removed from your cart`);
  };

  const changeQuantity = (productId, change) => {
    const item = cart.find((i) => idOf(i) === productId);
    if (!item) return;

    const next = item.quantity + change;
    if (next <= 0) {
      removeFromCart(productId);
      return;
    }
    if (next > stockOf(item)) {
      toast.error(`Only ${stockOf(item)} available.`);
      return;
    }
    updateCartQty(productId, next);
  };

  /* ---- Account ---- */

  const handleLogout = () => {
    logout();
    clearCart();
    setWishlist([]);
    toast.success("You have been signed out.");
    navigate(loginUrl);
  };

  const openEditProfile = () => {
    setEditFormData({ name: customer?.name || "", phone: customer?.phone || "" });
    setShowEditProfile(true);
  };

  const handleProfileUpdate = async () => {
    if (!editFormData.name || !editFormData.phone) {
      toast.error("Please fill in your name and phone number.");
      return;
    }

    try {
      await customerAPI.updateProfile(editFormData);
      localStorage.setItem("customerData", JSON.stringify({ ...customer, ...editFormData }));
      toast.success("Profile updated.");
      setShowEditProfile(false);
      // The customer record lives in the auth context, so reload to pick up the change
      setTimeout(() => window.location.reload(), 500);
    } catch (error) {
      console.error("Profile update error:", error);
      toast.error(error.response?.data?.message || "Failed to update profile");
    }
  };

  const goToAccount = () => setActiveTab("account");

  /* ---- Guard ---- */

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p role="status" className="text-lg text-muted-foreground">
          Loading the store...
        </p>
      </div>
    );
  }

  const storeName = storeOwner.businessName || "Store";
  const hasContact = storeOwner.email || storeOwner.phone || storeOwner.address;

  return (
    <NotificationProvider>
      <div className="storefront-container min-h-screen bg-background text-foreground">
        {/* Top bar */}
        <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between rounded-full border border-gray-200 bg-white/95 pl-6 pr-2.5 shadow-[0_8px_30px_-12px_rgb(28_25_23/0.25)] backdrop-blur">
            <button
              type="button"
              onClick={() => setActiveTab("shop")}
              className="flex min-w-0 items-baseline gap-2 text-left"
              aria-label={`${storeName} home`}
            >
              <span className="truncate text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
                {storeName}
              </span>
              <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              {storeOwner.ownerName && storeOwner.ownerName !== storeName && (
                <span className="hidden text-sm text-muted-foreground md:inline">
                  by {storeOwner.ownerName}
                </span>
              )}
            </button>

            <div className="flex items-center gap-1 sm:gap-2">
              <NotificationBell />

              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={`Open cart, ${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}`}
                className="flex h-11 items-center gap-2 rounded-full bg-foreground px-4 text-base font-semibold text-white transition-colors hover:bg-foreground/90"
              >
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Cart</span>
                {cartItemCount > 0 && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold tabular-nums text-white">
                    {cartItemCount}
                  </span>
                )}
              </button>

              {customer ? (
                <button
                  type="button"
                  onClick={goToAccount}
                  aria-label="My account"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-base font-bold text-white"
                >
                  {(customer.name || "?").charAt(0).toUpperCase()}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(loginUrl)}
                  className="h-11 rounded-full px-4 text-base font-semibold text-foreground transition-colors hover:bg-gray-100"
                >
                  Sign in
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-10 px-5 py-8 sm:px-8">
          {/* Sections */}
          <nav aria-label="Store sections" className="-mx-1 overflow-x-auto px-1">
            <div className="flex w-fit rounded-full border border-gray-200 bg-white p-1">
              {TABS.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-base font-semibold transition-colors",
                      activeTab === tab.id
                        ? "bg-foreground text-white"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </nav>

          {(activeTab === "shop" || activeTab === "services") && activeDiscounts.length > 0 && (
            <DiscountBanner discounts={activeDiscounts} />
          )}

          {/* ---------------- Shop ---------------- */}
          {activeTab === "shop" && (
            <section aria-label="Shop" className="space-y-8">
              <div className="space-y-4">
                <div className="relative max-w-md">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    aria-label="Search products"
                    placeholder="Search products"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-12 rounded-full border-2 border-gray-200 bg-white pl-11 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                  />
                </div>

                {categories.length > 0 && (
                  <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
                    {["all", ...categories].map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={categoryFilter === c}
                        onClick={() => setCategoryFilter(c)}
                        className={cn(
                          "rounded-full border px-4 py-2 text-base font-semibold transition-colors",
                          categoryFilter === c
                            ? "border-foreground bg-foreground text-white"
                            : "border-gray-200 bg-white text-foreground hover:border-foreground hover:bg-gray-50"
                        )}
                      >
                        {c === "all" ? "Everything" : c}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {loading ? (
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="space-y-3">
                      <div className="aspect-[4/3] animate-pulse rounded-3xl border border-gray-200 bg-white" />
                      <div className="h-5 w-2/3 animate-pulse rounded-full bg-gray-100" />
                      <div className="h-5 w-1/3 animate-pulse rounded-full bg-gray-100" />
                    </div>
                  ))}
                </div>
              ) : products.length === 0 ? (
                <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
                  <p className="text-2xl font-bold tracking-tight">Nothing on the shelves yet.</p>
                  <p className="mt-2 max-w-sm text-base text-muted-foreground">
                    This store hasn&rsquo;t added any products. Check back soon.
                  </p>
                </div>
              ) : filteredProducts.length === 0 ? (
                <p className="rounded-3xl border border-gray-200 bg-white px-6 py-12 text-center text-base text-muted-foreground">
                  No products match your search.
                </p>
              ) : (
                <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {filteredProducts.map((product) => {
                    const id = idOf(product);
                    const stock = stockOf(product);
                    const discount = productDiscounts.get(String(id));

                    return (
                      <li key={id} className="group">
                        <div className="relative overflow-hidden rounded-3xl border border-gray-200 bg-white">
                          <button
                            type="button"
                            onClick={() => setSelectedProduct(product)}
                            aria-label={`View ${product.name}`}
                            className="block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <Picture
                              item={product}
                              className="aspect-[4/3] w-full transition-transform duration-300 group-hover:scale-105"
                            />
                          </button>

                          <HeartButton
                            active={isWishlisted(id)}
                            onClick={() => toggleWishlist(product)}
                            className="absolute right-3 top-3"
                          />

                          {stock === 0 && (
                            <span className="absolute left-3 top-3 rounded-full bg-foreground px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                              Sold out
                            </span>
                          )}
                          {stock > 0 && stock <= 5 && (
                            <span className="absolute left-3 top-3 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-900">
                              Only {stock} left
                            </span>
                          )}
                        </div>

                        <div className="mt-4">
                          <h3 className="truncate text-lg font-bold tracking-tight">{product.name}</h3>
                          {product.category && (
                            <p className="mt-0.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                              {product.category}
                            </p>
                          )}
                          <div className="mt-2">
                            <Price price={product.price} discount={discount} />
                          </div>
                        </div>

                        <Button
                          className="mt-4 h-11 w-full rounded-full text-base font-semibold text-white"
                          onClick={() => addToCart(product)}
                          disabled={stock === 0}
                        >
                          <ShoppingCart className="mr-2 h-4 w-4" aria-hidden="true" />
                          {stock === 0 ? "Sold out" : "Add to cart"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* ---------------- Services ---------------- */}
          {activeTab === "services" && (
            <section aria-label="Services" className="space-y-10">
              <div>
                <h2 className="text-3xl font-extrabold tracking-tight">Book a service</h2>
                <p className="mt-1 text-lg text-muted-foreground">
                  Pick what you need and choose a time that suits you.
                </p>
              </div>

              {locations.length > 0 && selectedLocation && (
                <div className="rounded-3xl border border-gray-200 bg-white p-6">
                  <div className="flex flex-wrap items-center gap-4">
                    <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
                    {locations.length > 1 ? (
                      <div className="flex-1">
                        <Label htmlFor="location" className="sr-only">
                          Location
                        </Label>
                        <select
                          id="location"
                          value={idOf(selectedLocation)}
                          onChange={(e) =>
                            setSelectedLocation(locations.find((l) => idOf(l) === e.target.value))
                          }
                          className="h-11 w-full max-w-sm rounded-full border-2 border-gray-200 bg-white px-4 text-base font-medium outline-none focus:border-foreground"
                        >
                          {locations.map((loc) => (
                            <option key={idOf(loc)} value={idOf(loc)}>
                              {loc.name}
                              {loc.city ? ` · ${loc.city}` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <p className="text-lg font-bold">{selectedLocation.name}</p>
                    )}
                  </div>
                  <p className="mt-3 text-base text-muted-foreground">
                    {[selectedLocation.address, selectedLocation.city].filter(Boolean).join(", ")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-base text-muted-foreground">
                    {selectedLocation.phone && (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="h-4 w-4" aria-hidden="true" />
                        {selectedLocation.phone}
                      </span>
                    )}
                    {selectedLocation.operatingHours && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        {selectedLocation.operatingHours}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {loading ? (
                <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-72 animate-pulse rounded-3xl border border-gray-200 bg-white" />
                  ))}
                </div>
              ) : services.length === 0 ? (
                <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
                  <p className="text-2xl font-bold tracking-tight">No services yet.</p>
                  <p className="mt-2 max-w-sm text-base text-muted-foreground">
                    Services will show up here as soon as the store adds them.
                  </p>
                </div>
              ) : (
                <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
                  {services.map((service) => {
                    const discount = serviceDiscounts.get(String(idOf(service)));
                    return (
                      <li key={idOf(service)} className="flex flex-col">
                        <div className="relative overflow-hidden rounded-3xl border border-gray-200 bg-white">
                          <Picture item={service} className="aspect-video w-full" />
                          {service.category && (
                            <span className="absolute left-3 top-3 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-bold uppercase tracking-wide">
                              {service.category}
                            </span>
                          )}
                        </div>

                        <div className="mt-4 flex-1">
                          <h3 className="text-xl font-bold tracking-tight">{service.name}</h3>
                          <p className="mt-1 flex items-center gap-1.5 text-base text-muted-foreground">
                            <Clock className="h-4 w-4" aria-hidden="true" />
                            {service.duration}
                            {service.staff > 0 && ` · ${service.staff} ${service.staff === 1 ? "specialist" : "specialists"}`}
                          </p>
                          {service.description && (
                            <p className="mt-2 line-clamp-2 text-base text-muted-foreground">
                              {service.description}
                            </p>
                          )}
                          <div className="mt-3">
                            <Price price={service.price} discount={discount} large />
                          </div>
                        </div>

                        <div className="mt-4 flex gap-2">
                          <Button
                            variant="outline"
                            className="h-11 flex-1 rounded-full border-gray-200 bg-white text-base font-semibold"
                            onClick={() => setServiceDetails(service)}
                          >
                            Details
                          </Button>
                          <Button
                            className="h-11 flex-1 rounded-full text-base font-semibold text-white"
                            onClick={() => {
                              setSelectedService(service);
                              setShowServiceBooking(true);
                            }}
                          >
                            Book now
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {teamMembers.length > 0 && (
                <div>
                  <h3 className="mb-4 text-2xl font-bold tracking-tight">Meet the team</h3>
                  <ul className="flex flex-wrap gap-3">
                    {teamMembers.slice(0, 8).map((member) => (
                      <li
                        key={idOf(member)}
                        className="flex items-center gap-3 rounded-full border border-gray-200 bg-white py-2 pl-2 pr-5"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-base font-bold text-white"
                        >
                          {(member.name || "?").charAt(0).toUpperCase()}
                        </span>
                        <span>
                          <span className="block text-base font-semibold leading-tight">{member.name}</span>
                          {member.role && (
                            <span className="block text-sm leading-tight text-muted-foreground">
                              {member.role}
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* ---------------- Messages ---------------- */}
          {activeTab === "chats" &&
            (!customer ? (
              <SignInPrompt
                title="Sign in to send a message."
                text={`Chat directly with ${storeName} once you're signed in.`}
                onSignIn={() => navigate(loginUrl)}
              />
            ) : (
              <section aria-label="Messages" className="mx-auto max-w-4xl">
                <h2 className="text-3xl font-extrabold tracking-tight">Messages</h2>
                <p className="mb-6 mt-1 text-lg text-muted-foreground">Chat with {storeName}.</p>
                <ChatInterface />
              </section>
            ))}

          {/* ---------------- Orders ---------------- */}
          {activeTab === "orders" && (
            <section aria-label="Orders">
              <OrderHistory />
            </section>
          )}

          {/* ---------------- Account ---------------- */}
          {activeTab === "account" &&
            (!customer ? (
              <SignInPrompt
                title="Sign in to see your account."
                text="Your orders, bookings and saved items live here."
                onSignIn={() => navigate(loginUrl)}
                onRegister={() => navigate(registerUrl)}
              />
            ) : (
              <section aria-label="Account" className="mx-auto max-w-3xl space-y-12">
                <div className="flex flex-col gap-5 rounded-3xl border border-gray-200 bg-white p-6 sm:flex-row sm:items-center sm:p-8">
                  <span
                    aria-hidden="true"
                    className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-primary text-3xl font-extrabold text-white"
                  >
                    {(customer.name || "?").charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-3xl font-extrabold tracking-tight">{customer.name}</h2>
                    <p className="truncate text-base text-muted-foreground">{customer.email}</p>
                    {customer.phone && (
                      <p className="text-base text-muted-foreground">{customer.phone}</p>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    className="h-11 rounded-full border-gray-200 bg-white px-5 text-base font-semibold"
                    onClick={openEditProfile}
                  >
                    <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                    Edit
                  </Button>
                </div>

                {wishlist.length > 0 && (
                  <div>
                    <h3 className="mb-4 text-2xl font-bold tracking-tight">
                      Saved for later{" "}
                      <span className="text-muted-foreground">{wishlist.length}</span>
                    </h3>
                    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                      {wishlist.slice(0, 8).map((entry) => {
                        const item = wishlistProduct(entry);
                        return (
                          <li key={wishlistProductId(entry)}>
                            <button
                              type="button"
                              onClick={() => setSelectedProduct(item)}
                              className="block w-full text-left"
                            >
                              <Picture item={item} className="aspect-square w-full rounded-2xl" />
                              <p className="mt-2 truncate text-base font-semibold">{item.name}</p>
                              <p className="text-sm tabular-nums text-muted-foreground">
                                {formatMoney(item.price)}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div>
                  <h3 className="mb-4 text-2xl font-bold tracking-tight">Your bookings</h3>
                  <BookingHistory />
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    className="h-11 rounded-full border-gray-200 bg-white px-6 text-base font-semibold"
                    onClick={() => setActiveTab("orders")}
                  >
                    <History className="mr-2 h-4 w-4" aria-hidden="true" />
                    My orders
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 rounded-full border-gray-200 bg-white px-6 text-base font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={handleLogout}
                  >
                    <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
                    Sign out
                  </Button>
                </div>
              </section>
            ))}
        </main>

        {/* Store details */}
        <footer className="mt-10 border-t border-gray-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-8">
            <p className="text-2xl font-extrabold tracking-tight">
              {storeName}
              <span aria-hidden="true" className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-primary" />
            </p>
            {hasContact && (
              <ul className="space-y-2 text-base text-muted-foreground">
                {storeOwner.address && (
                  <li className="flex items-center gap-2">
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {storeOwner.address}
                  </li>
                )}
                {storeOwner.phone && (
                  <li className="flex items-center gap-2">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    <a href={`tel:${storeOwner.phone}`} className="hover:text-foreground">
                      {storeOwner.phone}
                    </a>
                  </li>
                )}
                {storeOwner.email && (
                  <li className="flex items-center gap-2">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    <a href={`mailto:${storeOwner.email}`} className="hover:text-foreground">
                      {storeOwner.email}
                    </a>
                  </li>
                )}
              </ul>
            )}
          </div>
        </footer>

        {/* Cart */}
        <Sheet open={cartOpen} onOpenChange={setCartOpen}>
          <SheetContent className="flex w-full flex-col overflow-y-auto bg-white sm:max-w-md">
            <SheetHeader>
              <SheetTitle className="text-2xl font-extrabold tracking-tight">Your cart</SheetTitle>
              <SheetDescription className="text-base">
                {cartItemCount} {cartItemCount === 1 ? "item" : "items"}
              </SheetDescription>
            </SheetHeader>

            {cart.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                <p className="text-xl font-bold tracking-tight">Your cart is empty.</p>
                <Button
                  variant="outline"
                  className="mt-5 h-11 rounded-full border-gray-200 bg-white px-6 text-base font-semibold"
                  onClick={() => {
                    setCartOpen(false);
                    setActiveTab("shop");
                  }}
                >
                  Keep shopping
                </Button>
              </div>
            ) : (
              <>
                <ul className="mt-6 flex-1 divide-y divide-gray-200">
                  {cart.map((item) => {
                    const id = idOf(item);
                    return (
                      <li key={id} className="flex gap-4 py-4">
                        <Picture item={item} className="h-20 w-20 shrink-0 rounded-2xl text-3xl" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-bold">{item.name}</p>
                          <p className="text-sm tabular-nums text-muted-foreground">
                            {formatMoney(item.price)}
                          </p>
                          <div className="mt-2 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => changeQuantity(id, -1)}
                              aria-label={`Fewer ${item.name}`}
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 bg-white transition-colors hover:bg-gray-50"
                            >
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <span className="w-8 text-center text-base font-bold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => changeQuantity(id, 1)}
                              aria-label={`More ${item.name}`}
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 bg-white transition-colors hover:bg-gray-50"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeFromCart(id)}
                              aria-label={`Remove ${item.name}`}
                              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-4 border-t border-gray-200 pt-5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-lg text-muted-foreground">Total</span>
                    <span className="text-3xl font-extrabold tabular-nums tracking-tight">
                      {formatMoney(cartTotal)}
                    </span>
                  </div>
                  <Button
                    className="mt-5 h-12 w-full rounded-full text-lg font-semibold text-white"
                    onClick={() => {
                      setCartOpen(false);
                      setShowCheckout(true);
                    }}
                  >
                    Check out
                  </Button>
                </div>
              </>
            )}
          </SheetContent>
        </Sheet>

        {/* Product details */}
        <ProductDetailDialog
          product={selectedProduct}
          open={!!selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={addToCart}
        />

        {/* Service details */}
        <Dialog open={!!serviceDetails} onOpenChange={(open) => !open && setServiceDetails(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-7 sm:max-w-lg sm:p-8">
            {serviceDetails && (
              <>
                <DialogHeader>
                  <DialogTitle className={dialogTitleClass}>{serviceDetails.name}</DialogTitle>
                  <DialogDescription className="text-base">
                    {serviceDetails.category || "Service"}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-5">
                  {serviceDetails.image && (
                    <Picture item={serviceDetails} className="aspect-video w-full rounded-2xl" />
                  )}
                  <div className="flex items-center justify-between gap-4">
                    <Price
                      price={serviceDetails.price}
                      discount={serviceDiscounts.get(String(idOf(serviceDetails)))}
                      large
                    />
                    <span className="inline-flex items-center gap-1.5 text-base text-muted-foreground">
                      <Clock className="h-4 w-4" aria-hidden="true" />
                      {serviceDetails.duration}
                    </span>
                  </div>
                  {serviceDetails.description && (
                    <p className="text-base leading-relaxed text-muted-foreground">
                      {serviceDetails.description}
                    </p>
                  )}
                  {serviceDetails.bookings > 0 && (
                    <p className="text-sm text-muted-foreground">
                      {serviceDetails.bookings} bookings so far
                    </p>
                  )}
                </div>

                <DialogFooter className="gap-2 sm:gap-2">
                  <Button variant="ghost" className={cancelBtn} onClick={() => setServiceDetails(null)}>
                    Close
                  </Button>
                  <Button
                    className={primaryBtn}
                    onClick={() => {
                      setSelectedService(serviceDetails);
                      setServiceDetails(null);
                      setShowServiceBooking(true);
                    }}
                  >
                    Book now
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Edit profile */}
        <Dialog open={showEditProfile} onOpenChange={setShowEditProfile}>
          <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
            <DialogHeader>
              <DialogTitle className={dialogTitleClass}>Edit your details</DialogTitle>
              <DialogDescription className="text-base">
                Keep your name and phone number up to date.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-5 py-2">
              <div className="grid gap-2">
                <Label htmlFor="edit-name" className={labelClass}>
                  Full name
                </Label>
                <Input
                  id="edit-name"
                  className={inputClass}
                  autoComplete="name"
                  value={editFormData.name}
                  onChange={(e) => setEditFormData((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-phone" className={labelClass}>
                  Phone number
                </Label>
                <Input
                  id="edit-phone"
                  type="tel"
                  className={inputClass}
                  autoComplete="tel"
                  placeholder="+254 700 000 000"
                  value={editFormData.phone}
                  onChange={(e) => setEditFormData((prev) => ({ ...prev, phone: e.target.value }))}
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button variant="ghost" className={cancelBtn} onClick={() => setShowEditProfile(false)}>
                Cancel
              </Button>
              <Button className={primaryBtn} onClick={handleProfileUpdate}>
                Save changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Checkout and booking */}
        <CheckoutFlow
          open={showCheckout}
          onClose={() => setShowCheckout(false)}
          cartItems={cart}
          cartTotal={cartTotal}
          onClearCart={clearCart}
        />

        <ServiceBookingFlow
          open={showServiceBooking}
          onClose={() => {
            setShowServiceBooking(false);
            setSelectedService(null);
          }}
          service={selectedService}
        />

        <LiveChatWidget />
      </div>
    </NotificationProvider>
  );
};

export default ClientStorefront;