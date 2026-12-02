import { useEffect } from "react";
import { toast } from "sonner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

const TOAST_ID = "connection-status";

const OnlineStatusIndicator = ({ showBadge = true, className = "" }) => {
  const { isOnline, wasOffline } = useOnlineStatus();

  // One toast for the connection, so going back online replaces the
  // "offline" toast instead of leaving it stuck on screen.
  useEffect(() => {
    if (!isOnline) {
      toast.error("You are offline", {
        id: TOAST_ID,
        description: "Some things won't work until you reconnect.",
        duration: Infinity,
      });
    } else if (wasOffline) {
      toast.success("Back online", {
        id: TOAST_ID,
        description: "Your connection is restored.",
        duration: 3000,
      });
    }
  }, [isOnline, wasOffline]);

  if (!showBadge) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${
        isOnline
          ? "bg-stone-100 text-stone-800"
          : "bg-stone-950 text-white"
      } ${className}`}
    >
      <span className="relative flex h-2 w-2" aria-hidden="true">
        {isOnline ? (
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
        ) : (
          <>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative h-2 w-2 rounded-full bg-amber-400" />
          </>
        )}
      </span>
      {isOnline ? "Online" : "Offline"}
    </div>
  );
};

export default OnlineStatusIndicator;