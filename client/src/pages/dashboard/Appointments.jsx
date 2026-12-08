import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Plus,
  Search,
  Mail,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
} from "lucide-react";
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
import { useSocket } from "@/context/SocketContext";

const statusOptions = ["Pending", "Confirmed", "Completed", "Cancelled", "Rejected"];

const timeSlots = [
  "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
  "12:00", "12:30", "13:00", "13:30", "14:00", "14:30",
  "15:00", "15:30", "16:00", "16:30", "17:00", "17:30",
];

const emptyAppointment = {
  customerName: "",
  service: "",
  time: "",
  durationMinutes: "",
  status: "Pending",
  notes: "",
};

/* -------------------- Helpers -------------------- */

const pad = (n) => String(n).padStart(2, "0");

// Local-time date key, so "today" is right in Nairobi at any hour
const dateKey = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const toDatetimeLocal = (value) => {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return "";
  return `${dateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const minutesOfDay = (value) => {
  const d = new Date(value);
  return d.getHours() * 60 + d.getMinutes();
};

const authHeaders = () => ({
  Authorization: `Bearer ${localStorage.getItem("token")}`,
  "Content-Type": "application/json",
});

const norm = (s = "") => s.trim().toLowerCase();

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
    Confirmed: "bg-accent text-accent-foreground",
    Completed: "bg-foreground text-white",
    Cancelled: "bg-destructive/10 text-destructive",
    Rejected: "bg-destructive/10 text-destructive",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold",
        styles[status] || "bg-gray-100 text-foreground"
      )}
    >
      {status}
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

function AppointmentForm({ values, onChange, idPrefix }) {
  const set = (field) => (e) => onChange(field, e.target.value);

  return (
    <div className="grid gap-5 py-2">
      <Field id={`${idPrefix}-customer`} label="Customer name">
        <Input
          id={`${idPrefix}-customer`}
          className={inputClass}
          placeholder="Who is it for"
          value={values.customerName || ""}
          onChange={set("customerName")}
        />
      </Field>
      <Field id={`${idPrefix}-service`} label="Service">
        <Input
          id={`${idPrefix}-service`}
          className={inputClass}
          placeholder="e.g. Haircut"
          value={values.service || ""}
          onChange={set("service")}
        />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${idPrefix}-time`} label="Date and time">
          <Input
            id={`${idPrefix}-time`}
            type="datetime-local"
            className={inputClass}
            value={values.time || ""}
            onChange={set("time")}
          />
        </Field>
        <Field id={`${idPrefix}-duration`} label="Duration (minutes)">
          <Input
            id={`${idPrefix}-duration`}
            type="number"
            min="15"
            step="15"
            className={inputClass}
            placeholder="e.g. 30"
            value={values.durationMinutes ?? ""}
            onChange={set("durationMinutes")}
          />
        </Field>
      </div>
      <Field id={`${idPrefix}-status`} label="Status">
        <select
          id={`${idPrefix}-status`}
          value={values.status || "Pending"}
          onChange={set("status")}
          className="h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground outline-none focus:border-foreground"
        >
          {statusOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </Field>
      <Field id={`${idPrefix}-notes`} label="Notes (optional)">
        <Textarea
          id={`${idPrefix}-notes`}
          className="min-h-[88px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
          value={values.notes || ""}
          onChange={set("notes")}
        />
      </Field>
    </div>
  );
}

/* -------------------- Page -------------------- */

const Appointments = () => {
  const { isAuthenticated, loading } = useAuth();
  const { socket, connected } = useSocket();

  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
  const [appointments, setAppointments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newAppointment, setNewAppointment] = useState(emptyAppointment);
  const [editAppointment, setEditAppointment] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("Time slot unavailable");

  const todayKey = dateKey(new Date());
  const isToday = selectedDate === todayKey;

  /* ---- Data ---- */

  useEffect(() => {
    if (!isAuthenticated || !selectedDate) return undefined;

    let cancelled = false;
    setIsLoading(true);

    api
      .get(`/appointments?date=${selectedDate}`, { headers: authHeaders() })
      .then(({ data }) => {
        if (!cancelled) setAppointments(Array.isArray(data) ? data : []);
      })
      .catch((error) => {
        toast.error("Error fetching appointments.");
        console.error("Error fetching appointments:", error);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDate, isAuthenticated]);

  // Live updates. Handlers are removed one by one so other screens keep theirs.
  useEffect(() => {
    if (!socket || !connected) return undefined;

    const onSelectedDay = (apt) => apt?.time && dateKey(new Date(apt.time)) === selectedDate;

    const upsert = (apt) => {
      if (!apt) return;
      setAppointments((prev) => {
        const exists = prev.some((a) => a._id === apt._id);
        if (exists) return prev.map((a) => (a._id === apt._id ? apt : a));
        return onSelectedDay(apt) ? [apt, ...prev] : prev;
      });
    };

    const handlers = {
      appointment_created: (data) => {
        upsert(data.appointment);
        if (onSelectedDay(data.appointment)) {
          toast.success(`New appointment from ${data.appointment.customerName}`);
        }
      },
      appointment_updated: (data) => upsert(data.appointment),
      appointment_confirmed: (data) => upsert(data.appointment),
      appointment_rejected: (data) => upsert(data.appointment),
      appointment_completed: (data) => upsert(data.appointment),
      appointment_deleted: (data) =>
        setAppointments((prev) => prev.filter((a) => a._id !== data.appointmentId)),
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => {
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
    };
  }, [socket, connected, selectedDate]);

  const sorted = useMemo(
    () => [...appointments].sort((a, b) => new Date(a.time) - new Date(b.time)),
    [appointments]
  );

  const counts = useMemo(() => {
    const c = { all: sorted.length, pending: 0, confirmed: 0, completed: 0, cancelled: 0 };
    sorted.forEach((a) => {
      const s = norm(a.status);
      if (s === "pending") c.pending += 1;
      else if (s === "confirmed") c.confirmed += 1;
      else if (s === "completed") c.completed += 1;
      else if (s === "cancelled" || s === "rejected") c.cancelled += 1;
    });
    return c;
  }, [sorted]);

  const visible = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sorted.filter((a) => {
      const s = norm(a.status);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "cancelled"
          ? s === "cancelled" || s === "rejected"
          : s === statusFilter);
      const matchesSearch =
        !query ||
        a.customerName?.toLowerCase().includes(query) ||
        a.service?.toLowerCase().includes(query) ||
        a.customerEmail?.toLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
  }, [sorted, statusFilter, searchQuery]);

  const popularServices = useMemo(() => {
    if (sorted.length === 0) return [];
    const byService = {};
    sorted.forEach((a) => {
      const name = a.service || "Unknown";
      byService[name] = (byService[name] || 0) + 1;
    });
    return Object.entries(byService)
      .map(([service, count]) => ({ service, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);
  }, [sorted]);

  // A slot is taken if an active booking covers it
  const busySlots = useMemo(() => {
    const active = sorted.filter((a) => !["cancelled", "rejected"].includes(norm(a.status)));
    const set = new Set();
    timeSlots.forEach((slot) => {
      const [h, m] = slot.split(":").map(Number);
      const at = h * 60 + m;
      const taken = active.some((a) => {
        const start = minutesOfDay(a.time);
        const length = Number(a.durationMinutes) || 30;
        return at >= start && at < start + length;
      });
      if (taken) set.add(slot);
    });
    return set;
  }, [sorted]);

  /* ---- Date navigation ---- */

  const shiftDay = (delta) => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    setSelectedDate(dateKey(new Date(y, m - 1, d + delta)));
  };

  const [sy, sm, sd] = selectedDate.split("-").map(Number);
  const headingDate = new Date(sy, sm - 1, sd).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  /* ---- Actions ---- */

  const replaceOne = (updated) =>
    setAppointments((prev) => prev.map((a) => (a._id === updated._id ? updated : a)));

  const handleAdd = async () => {
    const { customerName, service, time, durationMinutes } = newAppointment;
    if (!customerName || !service || !time || !durationMinutes) {
      toast.error("Please fill in all required fields.");
      return;
    }

    const when = new Date(time);
    const duration = Number(durationMinutes);
    if (Number.isNaN(when.getTime()) || Number.isNaN(duration) || duration <= 0) {
      toast.error("Invalid time or duration.");
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.post(
        "/appointments",
        {
          customerName,
          service,
          time: when,
          durationMinutes: duration,
          status: newAppointment.status || "Pending",
          notes: newAppointment.notes,
        },
        { headers: authHeaders() }
      );

      // Only show it here if it belongs to the day on screen, and never twice
      if (dateKey(when) === selectedDate) {
        setAppointments((prev) => (prev.some((a) => a._id === data._id) ? prev : [data, ...prev]));
      }
      setIsAddOpen(false);
      setNewAppointment(emptyAppointment);
      toast.success("Appointment added.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error adding appointment.");
      console.error("Error adding appointment:", error);
    } finally {
      setSaving(false);
    }
  };

  const openAddAt = (slot) => {
    setNewAppointment({
      ...emptyAppointment,
      time: slot ? `${selectedDate}T${slot}` : "",
    });
    setIsAddOpen(true);
  };

  const openEdit = (appointment) =>
    setEditAppointment({
      ...appointment,
      time: toDatetimeLocal(appointment.time),
      durationMinutes: String(appointment.durationMinutes ?? ""),
    });

  const handleUpdate = async () => {
    if (!editAppointment?._id) return;

    setSaving(true);
    try {
      const { data } = await api.put(
        `/appointments/${editAppointment._id}`,
        {
          ...editAppointment,
          time: new Date(editAppointment.time),
          durationMinutes: Number(editAppointment.durationMinutes),
        },
        { headers: authHeaders() }
      );

      if (dateKey(new Date(data.time)) === selectedDate) {
        replaceOne(data);
      } else {
        // moved to another day: it no longer belongs on this one
        setAppointments((prev) => prev.filter((a) => a._id !== data._id));
      }
      setEditAppointment(null);
      toast.success("Appointment updated.");
    } catch (error) {
      toast.error("Error updating appointment.");
      console.error("Error updating appointment:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    setSaving(true);
    try {
      await api.delete(`/appointments/${deleteTarget._id}`, { headers: authHeaders() });
      setAppointments((prev) => prev.filter((a) => a._id !== deleteTarget._id));
      setDeleteTarget(null);
      toast.success("Appointment deleted.");
    } catch (error) {
      toast.error("Error deleting appointment.");
      console.error("Error deleting appointment:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async (id) => {
    try {
      const { data } = await api.put(`/appointments/${id}/confirm`, {}, { headers: authHeaders() });
      replaceOne(data.appointment);
      toast.success("Confirmed. The customer has been emailed.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error confirming appointment.");
      console.error("Error confirming appointment:", error);
    }
  };

  const handleComplete = async (id) => {
    try {
      const { data } = await api.put(`/appointments/${id}/complete`, {}, { headers: authHeaders() });
      replaceOne(data.appointment);
      toast.success("Marked as completed.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error completing appointment.");
      console.error("Error completing appointment:", error);
    }
  };

  const handleReject = async () => {
    if (!rejectTarget) return;

    setSaving(true);
    try {
      const { data } = await api.put(
        `/appointments/${rejectTarget._id}/reject`,
        { reason: rejectReason.trim() || "Time slot unavailable" },
        { headers: authHeaders() }
      );
      replaceOne(data.appointment);
      setRejectTarget(null);
      setRejectReason("Time slot unavailable");
      toast.success("Rejected. The customer has been told.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error rejecting appointment.");
      console.error("Error rejecting appointment:", error);
    } finally {
      setSaving(false);
    }
  };

  /* ---- Guards ---- */

  if (loading) {
    return (
      <div role="status" className="py-20 text-center text-base text-muted-foreground">
        Loading...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <p className="py-20 text-center text-base text-muted-foreground">
        Please log in to manage your appointments.
      </p>
    );
  }

  const filterTabs = [
    { id: "all", label: "All", count: counts.all },
    { id: "pending", label: "Pending", count: counts.pending },
    { id: "confirmed", label: "Confirmed", count: counts.confirmed },
    { id: "completed", label: "Completed", count: counts.completed },
    { id: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  const maxServiceCount = popularServices[0]?.count || 0;

  return (
    <div className="space-y-10 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            {isToday ? "Today's bookings." : headingDate + "."}
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            {isLoading
              ? "Loading the day..."
              : counts.all === 0
                ? "Nothing booked for this day yet."
                : `${counts.all} ${counts.all === 1 ? "booking" : "bookings"}${
                    counts.pending > 0 ? `, ${counts.pending} waiting for your answer` : ""
                  }.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {connected && (
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-base font-semibold text-foreground"
            >
              <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                <span className="relative h-2.5 w-2.5 rounded-full bg-primary" />
              </span>
              Live
            </span>
          )}
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={() => openAddAt()}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            New appointment
          </Button>
        </div>
      </div>

      {/* Day picker */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => shiftDay(-1)}
          aria-label="Previous day"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-foreground transition-colors hover:bg-gray-50"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="relative">
          <CalendarIcon
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="date"
            aria-label="Choose a day"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="h-11 rounded-full border-2 border-gray-200 bg-white pl-11 pr-4 text-base font-medium focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
          />
        </div>

        <button
          type="button"
          onClick={() => shiftDay(1)}
          aria-label="Next day"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-foreground transition-colors hover:bg-gray-50"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>

        {!isToday && (
          <button
            type="button"
            onClick={() => setSelectedDate(todayKey)}
            className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
          >
            Back to today
          </button>
        )}

        {!isToday && <span className="text-base text-muted-foreground">{headingDate}</span>}
      </div>

      <div className="grid gap-10 lg:grid-cols-3">
        {/* Schedule */}
        <section className="lg:col-span-2" aria-label="Schedule">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
            <div role="group" aria-label="Filter by status" className="flex flex-wrap rounded-full border border-gray-200 bg-white p-1">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    "rounded-full px-4 py-2 text-base font-semibold transition-colors",
                    statusFilter === tab.id
                      ? "bg-foreground text-white"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                  <span className="ml-2 tabular-nums opacity-70">{tab.count}</span>
                </button>
              ))}
            </div>

            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search appointments"
                placeholder="Search by name or service"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-11 rounded-full border-2 border-gray-200 bg-white pl-11 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
              />
            </div>
          </div>

          <div className="mt-6">
            {isLoading ? (
              <div className="space-y-3" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-24 animate-pulse rounded-3xl border border-gray-200 bg-white" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-14 text-center">
                <p className="text-2xl font-bold tracking-tight text-foreground">
                  {searchQuery || statusFilter !== "all" ? "Nothing matches." : "A quiet day."}
                </p>
                <p className="mt-2 max-w-sm text-base text-muted-foreground">
                  {searchQuery || statusFilter !== "all"
                    ? "Try a different filter or search."
                    : "Add an appointment, or pick a free slot on the right."}
                </p>
                {!searchQuery && statusFilter === "all" && (
                  <Button className={cn(primaryBtn, "mt-6")} onClick={() => openAddAt()}>
                    <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                    New appointment
                  </Button>
                )}
              </div>
            ) : (
              <ul className="space-y-3">
                {visible.map((appointment) => {
                  const status = norm(appointment.status);
                  return (
                    <li
                      key={appointment._id || appointment.id}
                      className="flex flex-col gap-4 rounded-3xl border border-gray-200 bg-white p-5 sm:flex-row sm:items-center"
                    >
                      <div className="sm:w-24 sm:shrink-0">
                        <p className="font-mono text-2xl font-bold tabular-nums text-foreground">
                          {appointment.time
                            ? new Date(appointment.time).toLocaleTimeString("en-GB", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "--:--"}
                        </p>
                        {appointment.durationMinutes ? (
                          <p className="text-sm text-muted-foreground">
                            {appointment.durationMinutes} min
                          </p>
                        ) : null}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <p className="truncate text-lg font-bold tracking-tight text-foreground">
                            {appointment.customerName}
                          </p>
                          <StatusPill status={appointment.status} />
                        </div>
                        <p className="mt-0.5 text-base text-muted-foreground">
                          {appointment.service}
                          {appointment.customerEmail ? ` · ${appointment.customerEmail}` : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {status === "pending" && (
                          <>
                            <Button
                              className="h-10 rounded-full px-5 text-base font-semibold text-white"
                              onClick={() => handleConfirm(appointment._id)}
                            >
                              Confirm
                            </Button>
                            <button
                              type="button"
                              onClick={() => setRejectTarget(appointment)}
                              className="h-10 rounded-full px-4 text-base font-semibold text-destructive transition-colors hover:bg-destructive/10"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {status === "confirmed" && (
                          <Button
                            className="h-10 rounded-full bg-foreground px-5 text-base font-semibold text-white hover:bg-foreground/90"
                            onClick={() => handleComplete(appointment._id)}
                          >
                            Mark done
                          </Button>
                        )}
                        {appointment.customerEmail && (
                          <a
                            href={`mailto:${appointment.customerEmail}`}
                            aria-label={`Email ${appointment.customerName}`}
                            className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-gray-100 hover:text-foreground"
                          >
                            <Mail className="h-4 w-4" aria-hidden="true" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(appointment)}
                          aria-label={`Edit appointment for ${appointment.customerName}`}
                          className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-gray-100 hover:text-foreground"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(appointment)}
                          aria-label={`Delete appointment for ${appointment.customerName}`}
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
          </div>
        </section>

        {/* Side column */}
        <div className="space-y-10">
          <section aria-label="Free slots">
            <h2 className="text-2xl font-bold tracking-tight text-foreground">Free slots</h2>
            <p className="mt-1 text-base text-muted-foreground">
              Tap a free time to book it.
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2">
              {timeSlots.map((slot) => {
                const busy = busySlots.has(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    disabled={busy}
                    onClick={() => openAddAt(slot)}
                    aria-label={busy ? `${slot}, booked` : `Book ${slot}`}
                    className={cn(
                      "rounded-full border-2 py-2 font-mono text-base font-medium tabular-nums transition-colors",
                      busy
                        ? "border-gray-100 bg-gray-50 text-muted-foreground/60 line-through"
                        : "border-gray-200 bg-white text-foreground hover:border-foreground hover:bg-gray-50"
                    )}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
          </section>

          {popularServices.length > 0 && (
            <section aria-label="Busiest services">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">Busiest services</h2>
              <ul className="mt-5 space-y-4">
                {popularServices.map((s) => (
                  <li key={s.service}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-base font-semibold text-foreground">{s.service}</span>
                      <span className="text-sm text-muted-foreground">
                        {s.count} {s.count === 1 ? "booking" : "bookings"}
                      </span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${(s.count / maxServiceCount) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {/* Add */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>New appointment</DialogTitle>
            <DialogDescription className="text-base">
              Fill in the details to book it in.
            </DialogDescription>
          </DialogHeader>
          <AppointmentForm
            idPrefix="new"
            values={newAppointment}
            onChange={(field, value) => setNewAppointment((prev) => ({ ...prev, [field]: value }))}
          />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleAdd} disabled={saving}>
              {saving ? "Adding..." : "Add appointment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit */}
      <Dialog open={!!editAppointment} onOpenChange={(open) => !open && setEditAppointment(null)}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Edit appointment</DialogTitle>
            <DialogDescription className="text-base">Update the details.</DialogDescription>
          </DialogHeader>
          {editAppointment && (
            <AppointmentForm
              idPrefix="edit"
              values={editAppointment}
              onChange={(field, value) =>
                setEditAppointment((prev) => ({ ...prev, [field]: value }))
              }
            />
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setEditAppointment(null)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleUpdate} disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject */}
      <Dialog open={!!rejectTarget} onOpenChange={(open) => !open && setRejectTarget(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Reject this booking?</DialogTitle>
            <DialogDescription className="text-base">
              {rejectTarget
                ? `${rejectTarget.customerName} will be told it can't go ahead.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor="reject-reason" className={labelClass}>
              Reason
            </Label>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="min-h-[88px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setRejectTarget(null)}>
              Go back
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleReject}
              disabled={saving}
            >
              {saving ? "Rejecting..." : "Reject booking"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Delete this appointment?</DialogTitle>
            <DialogDescription className="text-base">
              {deleteTarget
                ? `The booking for ${deleteTarget.customerName} will be removed. This can't be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setDeleteTarget(null)}>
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

export default Appointments;