import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Video,
  MessageCircle,
  Headphones,
  Calendar,
  ArrowUpRight,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import api from "@/lib/api";

const countOf = (res) =>
  res.status === "fulfilled" && Array.isArray(res.value?.data)
    ? res.value.data.length
    : 0;

const CommunicationHub = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState({
    upcomingSessions: 0,
    openTickets: 0,
    todayAppointments: 0,
  });

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const token = localStorage.getItem("token");
        const headers = { Authorization: `Bearer ${token}` };

        const [sessions, tickets, appointments] = await Promise.allSettled([
          api.get("/sessions?upcoming=true", { headers }),
          api.get("/support/tickets?status=open", { headers }),
          api.get("/appointments", { headers }),
        ]);

        const today = new Date().toDateString();
        const todayAppointments =
          appointments.status === "fulfilled" &&
          Array.isArray(appointments.value?.data)
            ? appointments.value.data.filter(
                (a) => new Date(a.time || a.date).toDateString() === today
              ).length
            : 0;

        if (!cancelled) {
          setStats({
            upcomingSessions: countOf(sessions),
            openTickets: countOf(tickets),
            todayAppointments,
          });
        }
      } catch (error) {
        console.error("Error fetching communication stats:", error);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const channels = [
    {
      icon: Video,
      title: "Live sessions",
      note: "Host video meetings",
      href: "/dashboard/sessions",
      stat: stats.upcomingSessions,
      statLabel: "upcoming",
      badge: "New",
    },
    {
      icon: Headphones,
      title: "Support tickets",
      note: "Customer requests",
      href: "/dashboard/support",
      stat: stats.openTickets,
      statLabel: "open",
    },
    {
      icon: MessageCircle,
      title: "Messages",
      note: "Chat with clients and team",
      href: "/dashboard/messages",
      stat: null, // no unread count from the API yet, so don't show a fake 0
    },
    {
      icon: Calendar,
      title: "Appointments",
      note: "Bookings and consultations",
      href: "/dashboard/appointments",
      stat: stats.todayAppointments,
      statLabel: "today",
    },
  ];

  return (
    <section aria-labelledby="communication-heading">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3
            id="communication-heading"
            className="text-2xl font-bold tracking-tight text-foreground"
          >
            Talking to customers
          </h3>
          <p className="mt-1 text-base text-muted-foreground">
            Meetings, tickets, messages and bookings in one place.
          </p>
        </div>

        <Button
          className="h-11 rounded-full px-5 text-base font-semibold text-white"
          onClick={() => navigate("/dashboard/sessions")}
        >
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Schedule a session
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {channels.map((channel) => {
          const Icon = channel.icon;
          const hasStat = channel.stat !== null;

          return (
            <Link
              key={channel.title}
              to={channel.href}
              className="group flex min-h-[176px] flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex items-center gap-2.5">
                  <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                  <span className="text-base font-semibold text-foreground">
                    {channel.title}
                  </span>
                  {channel.badge && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                      {channel.badge}
                    </span>
                  )}
                </span>
                <ArrowUpRight
                  className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
                  aria-hidden="true"
                />
              </div>

              <div className="mt-8">
                {hasStat ? (
                  <p className="flex items-baseline gap-2">
                    <span
                      className={cn(
                        "text-5xl font-extrabold tabular-nums tracking-tight",
                        channel.stat === 0
                          ? "text-muted-foreground"
                          : "text-foreground"
                      )}
                    >
                      {channel.stat}
                    </span>
                    <span className="text-base text-muted-foreground">
                      {channel.statLabel}
                    </span>
                  </p>
                ) : (
                  <p className="text-2xl font-bold tracking-tight text-foreground">
                    Open inbox
                  </p>
                )}
                <p className="mt-2 text-sm text-muted-foreground">
                  {channel.note}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

export default CommunicationHub;