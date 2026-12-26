import { WifiOff, RefreshCw } from "lucide-react";
import { Action } from "../ui/Action.tsx";

export function ConnectionAlert({
  offline,
  loading,
  refresh,
}: {
  offline: boolean;
  loading: boolean;
  refresh: () => void;
}) {
  return (
    <div role="alert" className="connection" tabIndex={-1}>
      {offline ? (
        <WifiOff size={20} aria-hidden />
      ) : (
        <RefreshCw size={20} aria-hidden />
      )}
      <div>
        <strong>{offline ? "You’re offline" : "Check for updates"}</strong>
        <p>
          {offline
            ? "Your draft stays here. Reconnect to update your cart or place an order."
            : "Refresh your cart and orders before continuing. This won’t resend your request."}
        </p>
      </div>
      {!offline && (
        <Action className="quiet" disabled={loading} onClick={refresh}>
          {loading ? "Refreshing…" : "Refresh"}
        </Action>
      )}
    </div>
  );
}
