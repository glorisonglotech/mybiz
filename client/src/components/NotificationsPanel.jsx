import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Bell,
  Check,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  Wallet,
  ShoppingCart,
  User,
  Settings,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { notificationsAPI } from "@/lib/apiHelpers";
import { useSocket } from "@/context/SocketContext";

const ICONS = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
  info: Info,
  payment: Wallet,
  order: ShoppingCart,
  user: User,
  system: Settings,
};

const FILTERS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "read", label: "Read" },
];

const timeAgo = (date) => {
  const d = new Date(date);
  if (!date || Number.isNaN(d.getTime())) return "Just now";
  const seconds = Math.floor((Date.now() - d.getTime()) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)} d ago`;
  return d.toLocaleDateString("en-GB");
};

export const NotificationsPanel = () => {
  // useSocket gives back { socket, connected }, not the socket itself
  const { socket } = useSocket();

  const [notifications, setNotifications] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Worked out from the list, so it can never drift out of step with it
  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const fetchNotifications = useCallback(async () => {
    try {
      const data = await notificationsAPI.getAll();
      setNotifications(Array.isArray(data) ? data : []);
      setError(null);
    } catch (err) {
      console.error("Failed to fetch notifications", err);
      setError("Couldn't load your notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const markAsRead = useCallback(async (id) => {
    try {
      await notificationsAPI.markAsRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (err) {
      toast.error("Failed to mark as read");
    }
  }, []);

  // Live updates
  useEffect(() => {
    if (!socket) return undefined;

    const onNew = (notification) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === notification.id) ? prev : [notification, ...prev]
      );
      toast.info(`${notification.title}: ${notification.message}`, {
        action: {
          label: "View",
          onClick: () => {
            setIsOpen(true);
            markAsRead(notification.id);
          },
        },
      });
    };

    const onUpdated = (updated) =>
      setNotifications((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));

    socket.on("notification:new", onNew);
    socket.on("notification:updated", onUpdated);
    return () => {
      socket.off("notification:new", onNew);
      socket.off("notification:updated", onUpdated);
    };
  }, [socket, markAsRead]);

  const markAllAsRead = async () => {
    try {
      await notificationsAPI.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      toast.error("Failed to mark all as read");
    }
  };

  const deleteNotification = async (id) => {
    try {
      await notificationsAPI.delete(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      toast.error("Failed to delete notification");
    }
  };

  const visible = useMemo(() => {
    if (filter === "unread") return notifications.filter((n) => !n.read);
    if (filter === "read") return notifications.filter((n) => n.read);
    return notifications;
  }, [notifications, filter]);

  const counts = {
    all: notifications.length,
    unread: unreadCount,
    read: notifications.length - unreadCount,
  };

  const emptyText =
    filter === "unread"
      ? "Nothing unread."
      : filter === "read"
        ? "Nothing here yet."
        : "No notifications yet.";

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={
            unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
          }
          className="relative flex h-11 w-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-secondary"
        >
          <Bell className="h-5 w-5" aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold tabular-nums text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      </SheetTrigger>

      <SheetContent className="flex w-full flex-col sm:max-w-md bg-background">
        <SheetHeader className="space-y-1 text-left">
          <SheetTitle className="text-2xl font-extrabold tracking-tight">
            Notifications
          </SheetTitle>
          <SheetDescription className="text-base">
            {unreadCount === 0
              ? "You're all caught up."
              : `${unreadCount} unread ${unreadCount === 1 ? "notification" : "notifications"}.`}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter notifications"
            className="flex rounded-full bg-secondary p-1"
          >
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-base font-semibold transition-colors",
                  filter === f.id
                    ? "bg-foreground text-white"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label}
                <span className="ml-1.5 tabular-nums opacity-70">{counts[f.id]}</span>
              </button>
            ))}
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              className="text-base font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
            >
              Mark all read
            </button>
          )}
        </div>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-3" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-2xl bg-secondary" />
              ))}
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-2xl bg-destructive/10 px-5 py-4 text-base font-medium text-destructive"
            >
              {error}{" "}
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  fetchNotifications();
                }}
                className="font-semibold underline underline-offset-4"
              >
                Try again
              </button>
            </div>
          ) : visible.length === 0 ? (
            <div className="px-4 py-16 text-center">
              <p className="text-lg font-bold tracking-tight text-foreground">{emptyText}</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {visible.map((n) => {
                const Icon = ICONS[n.type] || Bell;
                return (
                  <li
                    key={n.id}
                    className={cn("flex items-start gap-3 py-4", !n.read && "-mx-2 rounded-2xl bg-accent/50 px-2")}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                        n.read ? "bg-secondary text-muted-foreground" : "bg-primary text-white"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          "text-base text-foreground",
                          n.read ? "font-medium" : "font-bold"
                        )}
                      >
                        {n.title}
                        {!n.read && <span className="sr-only"> (unread)</span>}
                      </p>
                      <p className="mt-0.5 text-base text-muted-foreground">{n.message}</p>
                      <p className="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground/80">
                        {timeAgo(n.createdAt)}
                        {n.category && (
                          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-foreground">
                            {n.category}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center">
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => markAsRead(n.id)}
                          aria-label={`Mark as read: ${n.title}`}
                          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteNotification(n.id)}
                        aria-label={`Delete: ${n.title}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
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
      </SheetContent>
    </Sheet>
  );
};

export default NotificationsPanel;