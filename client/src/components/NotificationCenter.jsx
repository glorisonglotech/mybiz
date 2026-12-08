import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Bell, Package, Settings, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useSocket } from "@/context/SocketContext";

// Where a notification should take you when you click it
const ROUTES = {
  order_update: "/dashboard/ecommerce",
  new_order: "/dashboard/ecommerce",
  service_request_update: "/dashboard/services",
  new_service_request: "/dashboard/services",
};

const ICONS = {
  order_update: Package,
  new_order: Package,
  service_request_update: Settings,
  new_service_request: Settings,
};

const timeAgo = (value) => {
  const d = new Date(value);
  return !value || Number.isNaN(d.getTime())
    ? "Just now"
    : formatDistanceToNow(d, { addSuffix: true });
};

const NotificationCenter = () => {
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    clearNotifications,
    removeNotification,
    connected,
  } = useSocket();

  const handleClick = (notification) => {
    if (!notification.read) markAsRead(notification.id);

    const target = notification.link || ROUTES[notification.type];
    if (target) {
      navigate(target);
      setIsOpen(false);
    }
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            unreadCount > 0
              ? `Notifications, ${unreadCount} unread`
              : "Notifications"
          }
          className="relative flex h-11 w-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-secondary"
        >
          <Bell
            className={cn("h-5 w-5", !connected && "text-muted-foreground")}
            aria-hidden="true"
          />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold tabular-nums text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-3xl border-border bg-background p-0 shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold tracking-tight text-foreground">
              Notifications
            </h2>
            <span
              role="status"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-2 rounded-full",
                  connected ? "bg-primary" : "bg-amber-500"
                )}
              />
              {connected ? "Live" : "Reconnecting"}
            </span>
          </div>
        </div>

        {(unreadCount > 0 || notifications.length > 0) && (
          <div className="flex items-center gap-4 px-5 pb-3 text-base font-semibold">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
              >
                Mark all read
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={clearNotifications}
                className="text-muted-foreground transition-colors hover:text-destructive"
              >
                Clear all
              </button>
            )}
          </div>
        )}

        {/* List */}
        <div className="max-h-[26rem] overflow-y-auto border-t border-border">
          {notifications.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-lg font-bold tracking-tight text-foreground">
                You&rsquo;re all caught up.
              </p>
              <p className="mt-1 text-base text-muted-foreground">
                New orders and requests will show up here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {notifications.map((n) => {
                const Icon = ICONS[n.type] || Bell;
                return (
                  <li key={n.id} className="relative">
                    <button
                      type="button"
                      onClick={() => handleClick(n)}
                      className={cn(
                        "flex w-full items-start gap-3 px-5 py-4 pr-12 text-left transition-colors hover:bg-secondary/70",
                        !n.read && "bg-accent/50"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                          n.read
                            ? "bg-secondary text-muted-foreground"
                            : "bg-primary text-white"
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span
                            className={cn(
                              "truncate text-base text-foreground",
                              n.read ? "font-medium" : "font-bold"
                            )}
                          >
                            {n.title}
                          </span>
                          {!n.read && (
                            <>
                              <span
                                aria-hidden="true"
                                className="h-2 w-2 shrink-0 rounded-full bg-primary"
                              />
                              <span className="sr-only">Unread</span>
                            </>
                          )}
                        </span>
                        <span className="mt-0.5 block text-base text-muted-foreground">
                          {n.message}
                        </span>
                        <span className="mt-1.5 block text-sm text-muted-foreground/80">
                          {timeAgo(n.timestamp)}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => removeNotification(n.id)}
                      aria-label={`Dismiss: ${n.title}`}
                      className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {!connected && (
          <p className="border-t border-border bg-amber-100 px-5 py-3 text-sm font-medium text-amber-900">
            Reconnecting. You may miss new notifications until it is back.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default NotificationCenter;