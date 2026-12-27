import { Check, ChevronDown } from "lucide-react";
import type { Trace } from "../../../../shared/contracts.ts";

const progress: Record<string, string> = {
  search_restaurants: "Finding dishes…",
  get_menu: "Checking the menu…",
  view_cart: "Checking your cart…",
  add_to_cart: "Updating your cart…",
  preview_order: "Checking prices…",
  place_order: "Placing your order…",
  track_order: "Checking delivery…",
  cancel_order: "Cancelling your order…",
};
export function Steps({ trace }: { trace: Trace[] }) {
  if (!trace.length) return null;
  const current = trace.at(-1)!;
  return (
    <>
      {current.ms === undefined && (
        <p className="working">
          <span className="pulse" aria-hidden />
          {progress[current.name] ?? "Working…"}
        </p>
      )}
      <details className="activity">
        <summary>
          What Genie checked <ChevronDown size={16} aria-hidden />
        </summary>
        <ol className="steps" aria-label="What Genie checked">
          {trace.map((t, k) => (
            <li key={k} className={t.ms === undefined ? "running" : undefined}>
              {t.ms === undefined ? (
                <span className="pulse" aria-hidden />
              ) : (
                <Check size={14} aria-hidden />
              )}
              <span>{t.ms === undefined ? "Working…" : t.summary}</span>
              <code>{t.name}</code>
              {t.ms !== undefined && <span className="ms">{t.ms} ms</span>}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
