import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Camera,
  Pencil,
  Save,
  RefreshCw,
  UserPlus,
  Trash2,
  AlertCircle,
  Download,
  Check,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import api from "@/lib/api";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "details", label: "Details" },
  { id: "connections", label: "Connections" },
  { id: "account", label: "Account" },
];

const emptyProfile = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  address: "",
  city: "",
  country: "",
  dateOfBirth: "",
  gender: "",
  jobTitle: "",
  department: "",
  bio: "",
  avatar: "",
};

/* -------------------- Helpers -------------------- */

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });

const formatMoney = (n) => `KES ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;

const initialsOf = (p) =>
  `${p.firstName?.[0] || ""}${p.lastName?.[0] || ""}`.toUpperCase() || "?";

const locationOf = (p) => [p.city, p.country].filter(Boolean).join(", ");

function timeAgo(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Recently";
  const mins = Math.floor((Date.now() - date.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} minute${mins !== 1 ? "s" : ""} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours !== 1 ? "s" : ""} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days !== 1 ? "s" : ""} ago`;
  return date.toLocaleDateString("en-GB");
}

// Centre-crop to a square and shrink, so the saved photo is small (about 20 KB)
async function resizeImage(file, size = 256) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    const side = Math.min(img.width, img.height);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas
      .getContext("2d")
      .drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";

/* -------------------- Small components -------------------- */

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

/* -------------------- Page -------------------- */

const Profile = () => {
  const { isAuthenticated, loading } = useAuth();
  const avatarInputRef = useRef(null);

  const [section, setSection] = useState("overview");
  const [profile, setProfile] = useState(emptyProfile);
  const [snapshot, setSnapshot] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [stats, setStats] = useState({
    orders: 0,
    revenue: 0,
    products: 0,
    team: 0,
    activeProducts: 0,
    milestones: [],
  });
  const [activity, setActivity] = useState([]);
  const [statsLoading, setStatsLoading] = useState(true);

  const [connections, setConnections] = useState([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState(null);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [invite, setInvite] = useState({ email: "", message: "" });

  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  /* ---- Load profile ---- */

  useEffect(() => {
    if (!isAuthenticated) return;

    const load = async () => {
      try {
        const { data } = await api.get("/user/profile", { headers: authHeaders() });
        const parts = (data.name || "").split(" ").filter(Boolean);
        setProfile({
          firstName: data.firstName || parts[0] || "",
          lastName: data.lastName || parts.slice(1).join(" ") || "",
          email: data.email || "",
          phone: data.phone || "",
          address: data.address || "",
          city: data.city || "",
          country: data.country || "",
          dateOfBirth: data.dateOfBirth ? data.dateOfBirth.split("T")[0] : "",
          gender: data.gender || "",
          jobTitle: data.jobTitle || data.role || "",
          department: data.department || "",
          bio: data.bio || "",
          avatar: data.avatar || "",
        });
      } catch (error) {
        console.error("Error fetching profile data:", error);
        toast.error("Error fetching profile data.");
      }
    };

    load();
  }, [isAuthenticated]);

  /* ---- Load business numbers and activity ---- */

  useEffect(() => {
    if (!isAuthenticated) return;

    const load = async () => {
      try {
        const headers = authHeaders();
        const [ordersRes, invoicesRes, teamRes, productsRes] = await Promise.allSettled([
          api.get("/orders", { headers }),
          api.get("/invoices", { headers }),
          api.get("/team", { headers }),
          api.get("/products", { headers }),
        ]);

        const list = (res) =>
          res.status === "fulfilled" && Array.isArray(res.value?.data) ? res.value.data : [];

        const orders = list(ordersRes);
        const invoices = list(invoicesRes);
        const team = list(teamRes);
        const products = list(productsRes);

        const revenue = orders.reduce(
          (sum, o) => sum + (parseFloat(o.total || o.amount || 0) || 0),
          0
        );

        const milestones = [
          { id: "first", label: "First order", earned: orders.length >= 1 },
          { id: "o10", label: "10 orders", earned: orders.length >= 10 },
          { id: "o50", label: "50 orders", earned: orders.length >= 50 },
          { id: "o100", label: "100 orders", earned: orders.length >= 100 },
          { id: "p5", label: "5 products", earned: products.length >= 5 },
          { id: "t10", label: "Team of 10", earned: team.length >= 10 },
        ];

        const events = [
          ...orders.map((o) => ({
            id: `order-${o._id || o.id}`,
            text: `Order ${o.orderNumber || o.orderId || ""} ${o.customer?.name || o.customerName ? `for ${o.customer?.name || o.customerName}` : ""}`.trim(),
            when: o.createdAt || o.date,
            kind: "Order",
          })),
          ...invoices.map((inv) => ({
            id: `invoice-${inv._id || inv.id}`,
            text: `Invoice ${inv.invoiceNumber || ""} for ${formatMoney(inv.total)}`.trim(),
            when: inv.createdAt,
            kind: "Invoice",
          })),
          ...team.map((m) => ({
            id: `team-${m._id || m.id}`,
            text: `Added ${m.name || m.email} to the team`,
            when: m.createdAt,
            kind: "Team",
          })),
          ...products.map((p) => ({
            id: `product-${p._id || p.id}`,
            text: `Added product ${p.name}`,
            when: p.createdAt,
            kind: "Product",
          })),
        ]
          .filter((e) => e.when && !Number.isNaN(new Date(e.when).getTime()))
          .sort((a, b) => new Date(b.when) - new Date(a.when))
          .slice(0, 10);

        setActivity(events);
        setStats({
          orders: orders.length,
          revenue,
          products: products.length,
          team: team.length,
          activeProducts: products.filter((p) => p.status === "active").length,
          milestones,
        });
      } catch (error) {
        console.error("Error fetching performance data:", error);
      } finally {
        setStatsLoading(false);
      }
    };

    load();
  }, [isAuthenticated]);

  /* ---- Connections ---- */

  const fetchConnections = useCallback(async () => {
    setConnectionsLoading(true);
    setConnectionsError(null);
    try {
      const response = await api.get("/connections");
      setConnections(response.data?.connections || []);
    } catch (error) {
      console.error("Error fetching connections:", error);
      setConnectionsError("Couldn't load your connections.");
    } finally {
      setConnectionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === "connections" && isAuthenticated) fetchConnections();
  }, [section, isAuthenticated, fetchConnections]);

  const handleConnect = async (id) => {
    try {
      await api.post(`/connections/${id}/connect`);
      setConnections((prev) => prev.map((c) => (c.id === id ? { ...c, connected: true } : c)));
      toast.success("Connection request sent.");
    } catch (error) {
      console.error("Error connecting:", error);
      toast.error("Failed to send connection request");
    }
  };

  const handleDisconnect = async (id) => {
    try {
      await api.delete(`/connections/${id}`);
      setConnections((prev) => prev.map((c) => (c.id === id ? { ...c, connected: false } : c)));
      toast.success("Connection removed.");
    } catch (error) {
      console.error("Error disconnecting:", error);
      toast.error("Failed to remove connection");
    }
  };

  const handleInvite = async () => {
    if (!invite.email) {
      toast.error("Please enter an email address.");
      return;
    }
    try {
      await api.post("/connections/invite", invite);
      toast.success("Invitation sent.");
      setIsInviteOpen(false);
      setInvite({ email: "", message: "" });
      fetchConnections();
    } catch (error) {
      console.error("Error inviting:", error);
      toast.error(error.response?.data?.message || "Failed to send invitation");
    }
  };

  /* ---- Edit and save ---- */

  const setField = (field) => (e) => setProfile((prev) => ({ ...prev, [field]: e.target.value }));

  const startEditing = () => {
    setSnapshot(profile);
    setIsEditing(true);
    setSection("details");
  };

  const cancelEditing = () => {
    if (snapshot) setProfile(snapshot);
    setIsEditing(false);
  };

  const handleSave = async () => {
    const payload = {
      firstName: profile.firstName,
      lastName: profile.lastName,
      email: profile.email,
      phone: profile.phone,
      address: profile.address,
      city: profile.city,
      country: profile.country,
      dateOfBirth: profile.dateOfBirth,
      gender: profile.gender,
      jobTitle: profile.jobTitle,
      department: profile.department,
      bio: profile.bio,
      avatar: profile.avatar,
    };

    // These fail validation when empty. Everything else can be cleared on purpose.
    ["gender", "dateOfBirth", "phone", "email"].forEach((key) => {
      if (!payload[key]) delete payload[key];
    });

    setSaving(true);
    try {
      await api.put("/user/profile", payload, { headers: authHeaders() });
      toast.success("Profile updated.");
      setIsEditing(false);
    } catch (error) {
      toast.error("Error updating profile.");
      console.error("Error updating profile:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("The photo must be under 5MB.");
      return;
    }

    try {
      const avatar = await resizeImage(file);
      setProfile((prev) => ({ ...prev, avatar }));
      toast.success("Photo ready. Save your changes to keep it.");
    } catch (error) {
      console.error("Error processing image:", error);
      toast.error("Couldn't read that image.");
    }
  };

  const exportData = () => {
    const blob = new Blob(
      [JSON.stringify({ profile: { ...profile, avatar: undefined }, stats, exportedAt: new Date().toISOString() }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${profile.firstName || "my"}-profile.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Profile exported.");
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm !== "DELETE") {
      toast.error("Please type DELETE to confirm.");
      return;
    }

    setIsDeleting(true);
    try {
      await api.delete("/user/account", { headers: authHeaders() });
      localStorage.clear();
      sessionStorage.clear();
      toast.success("Account deleted. Redirecting...");
      setTimeout(() => {
        window.location.href = "/";
      }, 1500);
    } catch (error) {
      console.error("Error deleting account:", error);
      toast.error(error.response?.data?.message || "Failed to delete account");
      setIsDeleting(false);
    }
  };

  /* ---- Completion ---- */

  const checklist = useMemo(
    () => [
      { id: "avatar", label: "Add a photo", done: !!profile.avatar },
      { id: "name", label: "Add your name", done: !!(profile.firstName && profile.lastName) },
      { id: "phone", label: "Add a phone number", done: !!profile.phone },
      { id: "jobTitle", label: "Add your job title", done: !!profile.jobTitle },
      { id: "location", label: "Add your location", done: !!locationOf(profile) },
      { id: "bio", label: "Write a short bio", done: !!profile.bio },
    ],
    [profile]
  );
  const completion = Math.round(
    (checklist.filter((c) => c.done).length / checklist.length) * 100
  );
  const missing = checklist.filter((c) => !c.done);

  /* ---- Guards ---- */

  if (loading) {
    return (
      <div role="status" className="py-24 text-center text-base text-muted-foreground">
        Loading your profile...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="py-24 text-center">
        <p className="text-2xl font-bold tracking-tight text-foreground">Please log in.</p>
        <p className="mt-2 text-base text-muted-foreground">
          You need to be signed in to see your profile.
        </p>
      </div>
    );
  }

  const fullName = `${profile.firstName} ${profile.lastName}`.trim() || "Your profile";
  const subtitle = [profile.jobTitle, locationOf(profile)].filter(Boolean).join(" · ");

  const detailRows = [
    ["Email", profile.email],
    ["Phone", profile.phone],
    ["Job title", profile.jobTitle],
    ["Department", profile.department],
    ["Address", profile.address],
    ["City", profile.city],
    ["Country", profile.country],
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-12 pb-12">
      {/* Header */}
      <header className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="relative w-fit">
            <Avatar className="h-28 w-28 border-4 border-white">
              <AvatarImage src={profile.avatar} alt={fullName} />
              <AvatarFallback className="bg-primary text-3xl font-extrabold text-white">
                {initialsOf(profile)}
              </AvatarFallback>
            </Avatar>

            {isEditing && (
              <>
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  aria-label="Change photo"
                  className="absolute -bottom-1 -right-1 flex h-10 w-10 items-center justify-center rounded-full bg-foreground text-white shadow-md transition-transform hover:scale-105"
                >
                  <Camera className="h-5 w-5" aria-hidden="true" />
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarChange}
                />
              </>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
              {fullName}
            </h1>
            {subtitle && <p className="mt-2 text-lg text-muted-foreground">{subtitle}</p>}
            {profile.email && (
              <p className="mt-1 truncate text-base text-muted-foreground">{profile.email}</p>
            )}
            {isEditing && profile.avatar && (
              <button
                type="button"
                onClick={() => setProfile((prev) => ({ ...prev, avatar: "" }))}
                className="mt-3 text-base font-semibold text-destructive underline underline-offset-4"
              >
                Remove photo
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isEditing ? (
              <>
                <Button variant="ghost" className={cancelBtn} onClick={cancelEditing}>
                  Cancel
                </Button>
                <Button className={primaryBtn} onClick={handleSave} disabled={saving}>
                  <Save className="mr-2 h-4 w-4" aria-hidden="true" />
                  {saving ? "Saving..." : "Save changes"}
                </Button>
              </>
            ) : (
              <Button
                className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
                onClick={startEditing}
              >
                <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                Edit profile
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Section switcher */}
      <div role="group" aria-label="Profile sections" className="flex w-fit flex-wrap rounded-full border border-gray-200 bg-white p-1">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={section === s.id}
            onClick={() => setSection(s.id)}
            className={cn(
              "rounded-full px-5 py-2 text-base font-semibold transition-colors",
              section === s.id
                ? "bg-foreground text-white"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* ---------------- Overview ---------------- */}
      {section === "overview" && (
        <div className="space-y-12">
          {/* Numbers */}
          <section aria-label="Your business in numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {statsLoading ? (
              [0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className={cn(
                    "h-40 animate-pulse rounded-3xl border border-gray-200 bg-white",
                    i === 0 && "sm:col-span-2"
                  )}
                />
              ))
            ) : (
              <>
                <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2">
                  <p className="text-base font-medium text-white/70">Revenue from orders</p>
                  <div className="mt-10">
                    <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
                      {formatMoney(stats.revenue)}
                    </p>
                    <p className="mt-4 text-base text-white/70">
                      From {stats.orders.toLocaleString()} {stats.orders === 1 ? "order" : "orders"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
                  <p className="text-base font-medium text-muted-foreground">Products</p>
                  <div className="mt-8">
                    <p className="text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
                      {stats.products.toLocaleString()}
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {stats.activeProducts} active
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
                  <p className="text-base font-medium text-muted-foreground">Team</p>
                  <div className="mt-8">
                    <p className="text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
                      {stats.team.toLocaleString()}
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {stats.team === 1 ? "member" : "members"}
                    </p>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Finish profile */}
          {completion < 100 && (
            <section aria-label="Finish your profile" className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-2xl font-bold tracking-tight text-foreground">
                  Finish your profile
                </h2>
                <span className="font-mono text-lg font-bold tabular-nums text-foreground">
                  {completion}%
                </span>
              </div>
              <div
                className="mt-4 h-2.5 overflow-hidden rounded-full bg-gray-100"
                role="progressbar"
                aria-label="Profile completion"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completion}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-500"
                  style={{ width: `${completion}%` }}
                />
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                {missing.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={startEditing}
                    className="rounded-full border border-gray-200 bg-white px-4 py-2 text-base font-semibold text-foreground transition-colors hover:border-foreground"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="grid gap-12 lg:grid-cols-5">
            {/* Activity */}
            <section className="lg:col-span-3" aria-label="Recent activity">
              <SectionTitle title="Recent activity" note="The latest things that happened in your business." />
              {statsLoading ? (
                <div className="space-y-3" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-14 animate-pulse rounded-2xl border border-gray-200 bg-white" />
                  ))}
                </div>
              ) : activity.length === 0 ? (
                <p className="rounded-3xl border border-gray-200 bg-white p-6 text-base text-muted-foreground">
                  Nothing yet. Orders, invoices, products and team changes will show up here.
                </p>
              ) : (
                <ol className="divide-y divide-border">
                  {activity.map((event) => (
                    <li key={event.id} className="flex items-baseline justify-between gap-4 py-3.5">
                      <p className="min-w-0 text-base text-foreground">
                        <span className="mr-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                          {event.kind}
                        </span>
                        {event.text}
                      </p>
                      <span className="shrink-0 text-sm text-muted-foreground">
                        {timeAgo(event.when)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* Milestones */}
            <section className="lg:col-span-2" aria-label="Milestones">
              <SectionTitle title="Milestones" note="Based on your real numbers." />
              <ul className="space-y-3">
                {stats.milestones.map((m) => (
                  <li key={m.id} className="flex items-center gap-3">
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                        m.earned ? "bg-primary text-white" : "border border-gray-200 bg-white text-transparent"
                      )}
                      aria-hidden="true"
                    >
                      <Check className="h-4 w-4" />
                    </span>
                    <span
                      className={cn(
                        "text-base font-semibold",
                        m.earned ? "text-foreground" : "text-muted-foreground"
                      )}
                    >
                      {m.label}
                      <span className="sr-only">{m.earned ? " (reached)" : " (not yet)"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}

      {/* ---------------- Details ---------------- */}
      {section === "details" && (
        <section aria-label="Details">
          <SectionTitle
            title="Details"
            note={isEditing ? "Change what you like, then save." : "How people can reach you."}
          />

          {isEditing ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="firstName" label="First name">
                <Input id="firstName" className={inputClass} value={profile.firstName} onChange={setField("firstName")} />
              </Field>
              <Field id="lastName" label="Last name">
                <Input id="lastName" className={inputClass} value={profile.lastName} onChange={setField("lastName")} />
              </Field>
              <Field id="email" label="Email">
                <Input id="email" type="email" className={inputClass} value={profile.email} onChange={setField("email")} />
              </Field>
              <Field id="phone" label="Phone">
                <Input id="phone" type="tel" className={inputClass} placeholder="+254 700 000 000" value={profile.phone} onChange={setField("phone")} />
              </Field>
              <Field id="jobTitle" label="Job title">
                <Input id="jobTitle" className={inputClass} value={profile.jobTitle} onChange={setField("jobTitle")} />
              </Field>
              <Field id="department" label="Department">
                <Input id="department" className={inputClass} value={profile.department} onChange={setField("department")} />
              </Field>
              <div className="sm:col-span-2">
                <Field id="address" label="Address">
                  <Input id="address" className={inputClass} value={profile.address} onChange={setField("address")} />
                </Field>
              </div>
              <Field id="city" label="City">
                <Input id="city" className={inputClass} value={profile.city} onChange={setField("city")} />
              </Field>
              <Field id="country" label="Country">
                <Input id="country" className={inputClass} value={profile.country} onChange={setField("country")} />
              </Field>
              <div className="sm:col-span-2">
                <Field id="bio" label="Bio">
                  <Textarea
                    id="bio"
                    rows={4}
                    placeholder="A few lines about you and your business"
                    className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                    value={profile.bio}
                    onChange={setField("bio")}
                  />
                </Field>
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              {profile.bio && (
                <p className="max-w-2xl text-lg leading-relaxed text-foreground">{profile.bio}</p>
              )}
              <dl className="grid gap-x-10 sm:grid-cols-2">
                {detailRows.map(([label, value]) => (
                  <div key={label} className="border-t border-border py-4">
                    <dt className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                      {label}
                    </dt>
                    <dd
                      className={cn(
                        "mt-1 text-lg",
                        value ? "font-semibold text-foreground" : "text-muted-foreground"
                      )}
                    >
                      {value || "Not added"}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </section>
      )}

      {/* ---------------- Connections ---------------- */}
      {section === "connections" && (
        <section aria-label="Connections">
          <SectionTitle
            title="Connections"
            note={
              connectionsLoading
                ? "Loading..."
                : `${connections.filter((c) => c.connected).length} connected`
            }
            action={
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  className="h-10 rounded-full px-4 text-base"
                  onClick={fetchConnections}
                  disabled={connectionsLoading}
                >
                  <RefreshCw className={cn("mr-2 h-4 w-4", connectionsLoading && "animate-spin")} />
                  Refresh
                </Button>
                <Button className={primaryBtn} onClick={() => setIsInviteOpen(true)}>
                  <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
                  Invite
                </Button>
              </div>
            }
          />

          {connectionsError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-2xl bg-destructive/10 px-5 py-4 text-base font-medium text-destructive"
            >
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
              <span className="flex-1">{connectionsError}</span>
              <button type="button" onClick={fetchConnections} className="font-semibold underline underline-offset-4">
                Try again
              </button>
            </div>
          ) : connectionsLoading && connections.length === 0 ? (
            <div className="space-y-3" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-3xl border border-gray-200 bg-white" />
              ))}
            </div>
          ) : connections.length === 0 ? (
            <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-14 text-center">
              <p className="text-2xl font-bold tracking-tight text-foreground">No connections yet.</p>
              <p className="mt-2 max-w-sm text-base text-muted-foreground">
                Invite a colleague or partner by email to get started.
              </p>
              <Button className={cn(primaryBtn, "mt-6")} onClick={() => setIsInviteOpen(true)}>
                <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
                Invite someone
              </Button>
            </div>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {connections.map((c) => (
                <li key={c.id} className="flex items-center gap-4 rounded-3xl border border-gray-200 bg-white p-5">
                  <Avatar className="h-12 w-12">
                    <AvatarImage src={c.avatar} alt="" />
                    <AvatarFallback className="bg-gray-100 font-bold">
                      {(c.name || "?")
                        .split(" ")
                        .map((n) => n[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-bold text-foreground">{c.name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {[c.role, c.email].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <Button
                    variant={c.connected ? "outline" : "default"}
                    className={cn(
                      "h-10 rounded-full px-5 text-base font-semibold",
                      !c.connected && "text-white"
                    )}
                    onClick={() => (c.connected ? handleDisconnect(c.id) : handleConnect(c.id))}
                  >
                    {c.connected ? "Remove" : "Connect"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* ---------------- Account ---------------- */}
      {section === "account" && (
        <section aria-label="Account" className="space-y-12">
          <div>
            <SectionTitle title="Your data" note="Take a copy of your profile details and numbers." />
            <Button
              variant="outline"
              className="h-11 rounded-full px-6 text-base font-semibold"
              onClick={exportData}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              Export my profile
            </Button>
          </div>

          <div className="rounded-3xl border-2 border-destructive/30 bg-white p-6 sm:p-8">
            <h2 className="text-2xl font-bold tracking-tight text-destructive">Delete account</h2>
            <p className="mt-2 max-w-xl text-base text-muted-foreground">
              This permanently removes your account and everything in it: orders, products,
              inventory and team. It can&rsquo;t be undone.
            </p>
            <Button
              className="mt-6 h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={() => setIsDeleteOpen(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
              Delete my account
            </Button>
          </div>
        </section>
      )}

      {/* Invite */}
      <Dialog open={isInviteOpen} onOpenChange={setIsInviteOpen}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Invite someone</DialogTitle>
            <DialogDescription className="text-base">
              We&rsquo;ll email them an invitation to connect.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-5 py-2">
            <Field id="invite-email" label="Email address">
              <Input
                id="invite-email"
                type="email"
                className={inputClass}
                placeholder="colleague@example.com"
                value={invite.email}
                onChange={(e) => setInvite((prev) => ({ ...prev, email: e.target.value }))}
              />
            </Field>
            <Field id="invite-message" label="Personal message (optional)">
              <Textarea
                id="invite-message"
                rows={3}
                className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                value={invite.message}
                onChange={(e) => setInvite((prev) => ({ ...prev, message: e.target.value }))}
              />
            </Field>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="ghost"
              className={cancelBtn}
              onClick={() => {
                setIsInviteOpen(false);
                setInvite({ email: "", message: "" });
              }}
            >
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleInvite}>
              Send invitation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete account */}
      <Dialog
        open={isDeleteOpen}
        onOpenChange={(open) => {
          setIsDeleteOpen(open);
          if (!open) setDeleteConfirm("");
        }}
      >
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={cn(dialogTitleClass, "text-destructive")}>
              Delete your account?
            </DialogTitle>
            <DialogDescription className="text-base">
              Your profile, orders, products, inventory and team will be permanently deleted.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor="delete-confirm" className={labelClass}>
              Type DELETE to confirm
            </Label>
            <Input
              id="delete-confirm"
              className={inputClass}
              placeholder="DELETE"
              autoComplete="off"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="ghost"
              className={cancelBtn}
              onClick={() => setIsDeleteOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleDeleteAccount}
              disabled={isDeleting || deleteConfirm !== "DELETE"}
            >
              {isDeleting ? "Deleting..." : "Delete account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Profile;