import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Clock, Users } from "lucide-react";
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

const suggestedCategories = [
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

// Staff may come back as ids or as full records
const staffIds = (list = []) => list.map((m) => String(m?._id || m));

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";

/* -------------------- Small components -------------------- */

function Picture({ service, className }) {
  const [failed, setFailed] = useState(false);

  if (!service.image || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "flex items-center justify-center border border-gray-200 bg-white text-6xl font-extrabold text-muted-foreground/50",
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

/* -------------------- Page -------------------- */

const Services = () => {
  const { user } = useAuth();
  const [services, setServices] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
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
      setServices([]);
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
    () =>
      [
        ...new Set([
          ...services.map((s) => s.category).filter(Boolean),
          ...suggestedCategories,
        ]),
      ].sort(),
    [services]
  );

  const stats = useMemo(() => {
    const active = services.filter((s) => s.isActive !== false).length;
    const avg =
      services.length > 0
        ? services.reduce((sum, s) => sum + (Number(s.price) || 0), 0) / services.length
        : 0;
    return {
      total: services.length,
      active,
      categories: new Set(services.map((s) => s.category).filter(Boolean)).size,
      avg,
    };
  }, [services]);

  /* ---- Form ---- */

  const setField = (field) => (e) => setFormData((prev) => ({ ...prev, [field]: e.target.value }));

  const openAdd = () => {
    setEditingService(null);
    setFormData(emptyForm);
    setIsFormOpen(true);
  };

  const openEdit = (service) => {
    setEditingService(service);
    setFormData({
      name: service.name || "",
      description: service.description || "",
      price: service.price?.toString() || "",
      duration: String(service.duration || "60").replace(" min", ""),
      category: service.category || "General",
      image: service.image || "",
      availableTeamMembers: staffIds(service.availableTeamMembers),
      maxBookingsPerSlot: service.maxBookingsPerSlot || 1,
      isActive: service.isActive !== false,
    });
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingService(null);
    setFormData(emptyForm);
  };

  const toggleStaff = (id) =>
    setFormData((prev) => ({
      ...prev,
      availableTeamMembers: prev.availableTeamMembers.includes(id)
        ? prev.availableTeamMembers.filter((x) => x !== id)
        : [...prev.availableTeamMembers, id],
    }));

  const handleSubmit = async (e) => {
    e.preventDefault();

    const price = parseFloat(formData.price);
    if (!formData.name.trim() || !formData.description.trim() || Number.isNaN(price)) {
      toast.error("Please fill in the name, description and price.");
      return;
    }

    const payload = {
      ...formData,
      price,
      duration: `${formData.duration} min`,
      owner: user?._id,
      maxBookingsPerSlot: formData.maxBookingsPerSlot || 1,
      isActive: formData.isActive !== false,
    };

    setSaving(true);
    try {
      if (editingService) {
        await api.put(`/services/${editingService._id}`, payload, { headers: authHeaders() });
        toast.success("Service updated.");
      } else {
        await api.post("/services", payload, { headers: authHeaders() });
        toast.success("Service created.");
      }
      closeForm();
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
      setServices((prev) => prev.filter((s) => s._id !== deleteTarget._id));
      setDeleteTarget(null);
      toast.success("Service deleted.");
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
            What you offer, <span className="text-muted-foreground">ready to book.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            The services customers can book on your storefront.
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
            <p className="text-base font-medium text-white/70">Bookable now</p>
            <div className="mt-8">
              <p className="text-4xl font-extrabold tabular-nums tracking-tight text-white">
                {stats.active}
              </p>
              <p className="mt-2 text-sm text-white/70">
                of {stats.total} {stats.total === 1 ? "service" : "services"}
                {stats.total - stats.active > 0 && `, ${stats.total - stats.active} hidden`}
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
            <p className="text-base font-medium text-muted-foreground">Categories</p>
            <p className="mt-8 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {stats.categories}
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
            <p className="text-base font-medium text-muted-foreground">Average price</p>
            <p className="mt-8 truncate text-4xl font-extrabold tracking-tight text-foreground">
              {formatMoney(stats.avg)}
            </p>
          </div>
        </section>
      )}

      {/* Services */}
      {loading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-video animate-pulse rounded-3xl border border-gray-200 bg-white" />
              <div className="h-5 w-2/3 animate-pulse rounded-full bg-gray-100" />
              <div className="h-5 w-1/3 animate-pulse rounded-full bg-gray-100" />
            </div>
          ))}
        </div>
      ) : services.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
          <p className="text-2xl font-bold tracking-tight text-foreground">No services yet.</p>
          <p className="mt-2 max-w-sm text-base text-muted-foreground">
            Add your first service and customers can book it from your storefront.
          </p>
          <Button className="mt-6 h-11 rounded-full px-6 text-base font-semibold text-white" onClick={openAdd}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add service
          </Button>
        </div>
      ) : (
        <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => {
            const staff = service.availableTeamMembers?.length || 0;
            const hidden = service.isActive === false;

            return (
              <li key={service._id} className="flex flex-col">
                <div className="relative overflow-hidden rounded-3xl border border-gray-200 bg-white">
                  <Picture
                    service={service}
                    className={cn("aspect-video w-full", hidden && "opacity-50 grayscale")}
                  />
                  {service.category && (
                    <span className="absolute left-3 top-3 rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-bold uppercase tracking-wide">
                      {service.category}
                    </span>
                  )}
                  {hidden && (
                    <span className="absolute right-3 top-3 rounded-full bg-foreground px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                      Hidden
                    </span>
                  )}
                </div>

                <div className="mt-4 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-xl font-bold tracking-tight text-foreground">
                      {service.name}
                    </h3>
                    <p className="shrink-0 text-xl font-extrabold tabular-nums text-foreground">
                      {formatMoney(service.price)}
                    </p>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-4 w-4" aria-hidden="true" />
                      {service.duration}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-4 w-4" aria-hidden="true" />
                      {staff > 0 ? `${staff} ${staff === 1 ? "specialist" : "specialists"}` : "Anyone"}
                    </span>
                  </p>
                  {service.description && (
                    <p className="mt-2 line-clamp-2 text-base text-muted-foreground">
                      {service.description}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <Button
                    variant="outline"
                    className="h-10 flex-1 rounded-full border-gray-200 bg-white text-base font-semibold"
                    onClick={() => openEdit(service)}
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
      <Dialog open={isFormOpen} onOpenChange={(open) => !open && closeForm()}>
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
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="service-name" label="Service name">
                <Input
                  id="service-name"
                  className={inputClass}
                  placeholder="e.g. Professional haircut"
                  value={formData.name}
                  onChange={setField("name")}
                  required
                />
              </Field>
              <Field id="service-category" label="Category">
                <Input
                  id="service-category"
                  className={inputClass}
                  list="service-categories"
                  placeholder="Pick one or type a new one"
                  value={formData.category}
                  onChange={setField("category")}
                />
                <datalist id="service-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
            </div>

            <Field id="service-description" label="Description">
              <Textarea
                id="service-description"
                rows={3}
                className="resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
                placeholder="What the customer gets"
                value={formData.description}
                onChange={setField("description")}
                required
              />
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="service-price" label="Price (KES)">
                <Input
                  id="service-price"
                  type="number"
                  min="0"
                  className={inputClass}
                  placeholder="1500"
                  value={formData.price}
                  onChange={setField("price")}
                  required
                />
              </Field>
              <Field id="service-duration" label="Duration (minutes)">
                <Input
                  id="service-duration"
                  type="number"
                  min="5"
                  step="5"
                  className={inputClass}
                  placeholder="60"
                  value={formData.duration}
                  onChange={setField("duration")}
                  required
                />
              </Field>
            </div>

            <Field id="service-image" label="Image link (optional)" hint="A clear photo helps customers choose.">
              <Input
                id="service-image"
                className={inputClass}
                placeholder="https://example.com/photo.jpg"
                value={formData.image}
                onChange={setField("image")}
              />
              {formData.image && (
                <img
                  src={formData.image}
                  alt="Preview"
                  className="mt-1 h-32 w-full rounded-2xl object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              )}
            </Field>

            {teamMembers.length > 0 && (
              <div className="grid gap-2">
                <p className={labelClass}>Who can do it</p>
                <div role="group" aria-label="Team members" className="flex flex-wrap gap-2">
                  {teamMembers.map((member) => {
                    const id = String(member._id);
                    const selected = formData.availableTeamMembers.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleStaff(id)}
                        className={cn(
                          "rounded-full border px-4 py-2 text-base font-semibold transition-colors",
                          selected
                            ? "border-foreground bg-foreground text-white"
                            : "border-gray-200 bg-white text-foreground hover:border-foreground hover:bg-gray-50"
                        )}
                      >
                        {member.name}
                      </button>
                    );
                  })}
                </div>
                <p className="text-sm text-muted-foreground">
                  Leave empty if anyone on the team can do it.
                </p>
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id="service-max"
                label="Bookings per time slot"
                hint="How many customers can book the same time."
              >
                <Input
                  id="service-max"
                  type="number"
                  min="1"
                  className={inputClass}
                  value={formData.maxBookingsPerSlot || 1}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      maxBookingsPerSlot: parseInt(e.target.value) || 1,
                    }))
                  }
                />
              </Field>
              <Field id="service-status" label="Status" hint="Hidden services don't show on your storefront.">
                <select
                  id="service-status"
                  value={formData.isActive !== false ? "active" : "inactive"}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, isActive: e.target.value === "active" }))
                  }
                  className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Hidden</option>
                </select>
              </Field>
            </div>

            <DialogFooter className="gap-2 pt-2 sm:gap-2">
              <Button
                type="button"
                variant="ghost"
                className="h-11 rounded-full px-6 text-base font-semibold"
                onClick={closeForm}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-11 rounded-full px-6 text-base font-semibold text-white"
                disabled={saving}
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
                ? `${deleteTarget.name} will be removed from your storefront. This can't be undone. To keep it but stop new bookings, set it to Hidden instead.`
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