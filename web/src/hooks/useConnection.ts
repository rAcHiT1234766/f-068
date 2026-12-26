import { useEffect, useState } from "react";

export function useConnection() {
  const [live, online] = useState<boolean>();
  const [offline, disconnected] = useState(!navigator.onLine);
  const [stale, needsRefresh] = useState(false);
  function checkGenie() {
    fetch("/ready", { signal: AbortSignal.timeout(8000) })
      .then(async (r) => online(r.ok && !!(await r.json()).model))
      .catch(() => online(false));
  }
  useEffect(() => {
    function lost() {
      disconnected(true);
      needsRefresh(true);
    }
    function connected() {
      disconnected(false);
      checkGenie();
    }
    window.addEventListener("offline", lost);
    window.addEventListener("online", connected);
    return () => {
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", connected);
    };
  }, []);
  function retryGenie() {
    online(undefined);
    checkGenie();
  }
  return { live, offline, stale, needsRefresh, checkGenie, retryGenie };
}
