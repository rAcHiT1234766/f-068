import { useEffect, useState } from "react";

export function useNotice() {
  const [notice, notify] = useState<"" | "added" | "saved">("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return { notice, notify };
}
