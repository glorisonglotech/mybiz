import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Clock } from "lucide-react";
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
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

const DEFAULT_CATEGORIES = [
  "Hair & Beauty",
  "Wellness & Spa",
  "Fitness & Health",
  "Medical & Healthcare",
  "Professional Services",
  "Home Services",
  "General",
];

const emptyForm = {
  name: "",
  description: "",
  price: "",
  duration: "60",
  category: "General",
  image: "",
  availableTeamMembers: [],
  maxBookingsPerSlot: 1,
  isActive: true,
};

/* -------------------- Helpers -------------------- */

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });

const formatMoney = (n) => `KES ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;

// A team member can be stored as an id or as a full record
const memberId = (m) => (typeof m === "object" ? m?._id || m?.id : m);

const inputClass =
  "h-12 rounded-xl border-2 border-transparent bg-secondary px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-background focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";

function Field({ id, label, hint, children }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className={labelClass}>
        {label}
      </Label>
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

// Photo, or the first letter of the name if there is none
function ServiceImage({ service, className }) {
  const [failed, setFailed] = useState(false);

  if (!service.image || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "flex items-center justify-center bg-secondary text-6xl font-extrabold text-muted-foreground/50",
          className
        )}
      >
        {(service.name || "?").charAt(0).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={service.image}
      alt={service.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("object-cover", className)}
    />
  );
}

/* -------------------- Page -------------------- */

const Services = () => {
  const { user } = useAuth();
  const [services, setServices] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [showDialog, setShowDialog] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  /* ---- Data ---- */

  const fetchServices = async () => {
    try {
      const response = await api.get("/services", { headers: authHeaders() });
      setServices(
        Array.isArray(response.data) ? response.data : response.data?.services || []
      );
    } catch (error) {
      console.error("Error fetching services:", error);
      toast.error("Failed to load services");
    } finally {
      setLoading(false);
    }
  };

  const fetchTeamMembers = async () => {
    try {
      const response = await api.get("/team", { headers: authHeaders() });
      setTeamMembers(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Error fetching team members:", error);
    }
  };

  useEffect(() => {
    fetchServices();
    fetchTeamMembers();
  }, []);

  const categories = useMemo(
    () => [...new Set([...DEFAULT_CATEGORIES, ...services.map((s) => s.category).filter(Boolean)])],
    [services]
  );

  const stats = useMemo(() => {
    const visible = services.filter((s) => s.isActive !== false).length;
    const total = services.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
    return {
      visible,
      hidden: services.length - visible,
      categories: new Set(services.map((s) => s.category).filter(Boolean)).size,
      avgPrice: services.length > 0 ? total / services.length : 0,
    };
  }, [services]);

  /* ---- Form ---- */

  const setField = (field, value) => setFormData((prev) => ({ ...prev, [field]: value }));
  const onInput = (e) => setField(e.target.name, e.target.value);

  const toggleMember = (id) =>
    setFormData((prev) => ({
      ...prev,
      availableTeamMembers: prev.availableTeamMembers.includes(id)
        ? prev.availableTeamMembers.filter((m) => m !== id)
        : [...prev.availableTeamMembers, id],
    }));

  const openAdd = () => {
    setEditingService(null);
    setFormData(emptyForm);
    setPreviewFailed(false);
    setShowDialog(true);
  };

  const handleEdit = (service) => {
    setEditingService(service);
    setFormData({
      name: service.name || "",
      description: service.description || "",
      price: service.price?.toString() || "",
      duration: String(service.duration || "60").replace(" min", ""),
      category: service.category || "General",
      image: service.image || "",
      availableTeamMembers: (service.availableTeamMembers || []).map(memberId),
      maxBookingsPerSlot: service.maxBookingsPerSlot || 1,
      isActive: service.isActive !== false,
    });
    setPreviewFailed(false);
    setShowDialog(true);
  };

  const closeDialog = () => {
    setShowDialog(false);
    setEditingService(null);
    setFormData(emptyForm);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const serviceData = {
      ...formData,
      price: parseFloat(formData.price),
      duration: `${formData.duration} min`,
      maxBookingsPerSlot: Number(formData.maxBookingsPerSlot) || 1,
      isActive: formData.isActive !== false,
      ...(user?._id ? { owner: user._id } : {}),
    };

    setSaving(true);
    try {
      if (editingService) {
        await api.put(`/services/${editingService._id}`, serviceData, { headers: authHeaders() });
        toast.success("Service updated.");
      } else {
        await api.post("/services", serviceData, { headers: authHeaders() });
        toast.success("Service created.");
      }
      closeDialog();
      fetchServices();
    } catch (error) {
      console.error("Error saving service:", error);
      toast.error(error.response?.data?.message || "Failed to save service");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    setSaving(true);
    try {
      await api.delete(`/services/${deleteTarget._id}`, { headers: authHeaders() });
      toast.success("Service deleted.");
      setDeleteTarget(null);
      fetchServices();
    } catch (error) {
      console.error("Error deleting service:", error);
      toast.error("Failed to delete service");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-10 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            What you <span className="text-muted-foreground">offer.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            The services customers can book on your store.
          </p>
        </div>

        <Button
          className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
          onClick={openAdd}
        >
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Add service
        </Button>
      </div>

      {/* Numbers */}
      {!loading && services.length > 0 && (
        <section aria-label="Summary" className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-6 text-white">
            <p className="text-base font-medium text-white/70">Live on your store</p>
            <div className="mt-8">
              <p className="text-5xl font-extrabold tabular-nums leading-none tracking-tight text-white">
                {stats.visible}
              </p>
              <p className="mt-3 text-base text-white/70">
                {stats.hidden > 0 ? `${stats.hidden} hidden from customers` : "All of them are visible"}
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-3xl bg-secondary p-6">
            <p className="text-base font-medium text-muted-foreground">Categories</p>
            <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {stats.categories}
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-3xl bg-accent p-6">
            <p className="text-base font-medium text-muted-foreground">Average price</p>
            <p className="mt-8 truncate text-4xl font-extrabold tracking-tight text-foreground">
              {formatMoney(stats.avgPrice)}
            </p>
          </div>
        </section>
      )}

      {/* List */}
      {loading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-video animate-pulse rounded-3xl bg-secondary" />
              <div className="h-5 w-2/3 animate-pulse rounded-full bg-secondary" />
              <div className="h-5 w-1/3 animate-pulse rounded-full bg-secondary" />
            </div>
          ))}
        </div>
      ) : services.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-secondary px-6 py-16 text-center">
          <p className="text-2xl font-bold tracking-tight text-foreground">No services yet.</p>
          <p className="mt-2 max-w-sm text-base text-muted-foreground">
            Add your first service and customers can start booking it on your store.
          </p>
          <Button className="mt-6 h-11 rounded-full px-6 text-base font-semibold text-white" onClick={openAdd}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add service
          </Button>
        </div>
      ) : (
        <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => {
            const hidden = service.isActive === false;
            const staffCount = service.availableTeamMembers?.length || 0;

            return (
              <li key={service._id} className="group flex flex-col">
                <div className="relative overflow-hidden rounded-3xl bg-secondary">
                  <ServiceImage
                    service={service}
                    className={cn(
                      "aspect-video w-full transition-transform duration-300 group-hover:scale-105",
                      hidden && "opacity-50"
                    )}
                  />
                  {service.category && (
                    <span className="absolute left-3 top-3 rounded-full bg-background/90 px-3 py-1 text-xs font-bold uppercase tracking-wide backdrop-blur">
                      {service.category}
                    </span>
                  )}
                  {hidden && (
                    <span className="absolute right-3 top-3 rounded-full bg-foreground px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                      Hidden
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-start justify-between gap-3">
                  <h3 className="truncate text-xl font-bold tracking-tight text-foreground">
                    {service.name}
                  </h3>
                  <p className="shrink-0 text-xl font-extrabold tabular-nums text-foreground">
                    {formatMoney(service.price)}
                  </p>
                </div>

                <p className="mt-1 flex items-center gap-1.5 text-base text-muted-foreground">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  {service.duration}
                  <span aria-hidden="true">·</span>
                  {staffCount > 0
                    ? `${staffCount} ${staffCount === 1 ? "specialist" : "specialists"}`
                    : "No staff assigned"}
                </p>

                {service.description && (
                  <p className="mt-2 line-clamp-2 flex-1 text-base text-muted-foreground">
                    {service.description}
                  </p>
                )}

                <div className="mt-4 flex items-center gap-2">
                  <Button
                    variant="outline"
                    className="h-10 flex-1 rounded-full text-base font-semibold"
                    onClick={() => handleEdit(service)}
                  >
                    <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                    Edit
                  </Button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(service)}
                    aria-label={`Delete ${service.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Add / edit */}
      <Dialog open={showDialog} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-7 sm:max-w-xl sm:p-8">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold tracking-tight">
              {editingService ? "Edit service" : "Add a service"}
            </DialogTitle>
            <DialogDescription className="text-base">
              This is what customers see when they book.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="grid gap-5 py-2">
            <Field id="name" label="Service name">
              <Input
                id="name"
                name="name"
                className={inputClass}
                value={formData.name}
                onChange={onInput}
                placeholder="e.g. Professional haircut"
                required
              />
            </Field>

            <Field id="category" label="Category">
              <Input
                id="category"
                name="category"
                className={inputClass}
                list="service-categories"
                value={formData.category}
                onChange={onInput}
                placeholder="Pick one or type a new one"
                required
              />
              <datalist id="service-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>

            <Field id="description" label="Description">
              <Textarea
                id="description"
                name="description"
                rows={3}
                className="resize-none rounded-xl border-2 border-transparent bg-secondary px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-background focus-visible:ring-0"
                value={formData.description}
                onChange={onInput}
                placeholder="What does the customer get?"
                required
              />
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="price" label="Price (KES)">
                <Input
                  id="price"
                  name="price"
                  type="number"
                  min="0"
                  className={inputClass}
                  value={formData.price}
                  onChange={onInput}
                  placeholder="1500"
                  required
                />
              </Field>
              <Field id="duration" label="Duration (minutes)">
                <Input
                  id="duration"
                  name="duration"
                  type="number"
                  min="5"
                  step="5"
                  className={inputClass}
                  value={formData.duration}
                  onChange={onInput}
                  placeholder="60"
                  required
                />
              </Field>
            </div>

            <Field id="image" label="Image link (optional)" hint="A clear, bright photo helps people book.">
              <Input
                id="image"
                name="image"
                className={inputClass}
                value={formData.image}
                onChange={(e) => {
                  setPreviewFailed(false);
                  onInput(e);
                }}
                placeholder="https://example.com/photo.jpg"
              />
              {formData.image && !previewFailed && (
                <img
                  src={formData.image}
                  alt="Preview"
                  onError={() => setPreviewFailed(true)}
                  className="mt-1 h-36 w-full rounded-2xl object-cover"
                />
              )}
            </Field>

            <div>
              <p className={labelClass}>Who can do it</p>
              {teamMembers.length === 0 ? (
                <p className="mt-2 text-base text-muted-foreground">
                  Add team members first, then you can pick who offers this service.
                </p>
              ) : (
                <div role="group" aria-label="Team members" className="mt-3 flex flex-wrap gap-2">
                  {teamMembers.map((member) => {
                    const id = member._id || member.id;
                    const selected = formData.availableTeamMembers.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleMember(id)}
                        className={cn(
                          "rounded-full border px-4 py-2 text-base font-semibold transition-colors",
                          selected
                            ? "border-foreground bg-foreground text-white"
                            : "border-border bg-background text-foreground hover:border-primary hover:bg-accent"
                        )}
                      >
                        {member.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id="maxBookingsPerSlot"
                label="Bookings per time slot"
                hint="How many customers can book the same time."
              >
                <Input
                  id="maxBookingsPerSlot"
                  type="number"
                  min="1"
                  className={inputClass}
                  value={formData.maxBookingsPerSlot}
                  onChange={(e) => setField("maxBookingsPerSlot", e.target.value)}
                />
              </Field>

              <div>
                <p className={labelClass}>On your store</p>
                <div role="group" aria-label="Visibility" className="mt-2 flex w-fit rounded-full bg-secondary p-1">
                  {[
                    { value: true, label: "Visible" },
                    { value: false, label: "Hidden" },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={formData.isActive === opt.value}
                      onClick={() => setField("isActive", opt.value)}
                      className={cn(
                        "rounded-full px-5 py-2 text-base font-semibold transition-colors",
                        formData.isActive === opt.value
                          ? "bg-foreground text-white"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2 sm:gap-2">
              <Button
                type="button"
                variant="ghost"
                className="h-11 rounded-full px-6 text-base font-semibold"
                onClick={closeDialog}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="h-11 rounded-full px-6 text-base font-semibold text-white"
              >
                {saving ? "Saving..." : editingService ? "Save changes" : "Create service"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold tracking-tight">
              Delete this service?
            </DialogTitle>
            <DialogDescription className="text-base">
              {deleteTarget
                ? `${deleteTarget.name} will be removed from your store. This can't be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="ghost"
              className="h-11 rounded-full px-6 text-base font-semibold"
              onClick={() => setDeleteTarget(null)}
            >
              Keep it
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleDelete}
              disabled={saving}
            >
              {saving ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Services;