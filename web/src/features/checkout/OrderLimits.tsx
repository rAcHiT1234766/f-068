import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Profile, Limits } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { Turn } from "../chat/useConversation.ts";
import { dietRule } from "../preferences/diet.ts";

type Chip = {
  limit: "diet" | "max_total" | "max_eta_minutes" | "spice" | "allergen";
  allergen?: Profile["allergens"][number];
  label: string;
};
const strictness = ["jain", "veg", "eggetarian", "nonveg"] as const;
/** Temporary limits Genie holds for this order. Saved preferences are not
    listed: the service applies them always and they can't be removed here. */
function chips(r: Limits | undefined, p: Profile): Chip[] {
  if (!r) return [];
  const list: Chip[] = [];
  if (r.diet && strictness.indexOf(r.diet) < strictness.indexOf(p.diet))
    list.push({ limit: "diet", label: dietRule[r.diet] });
  if (r.max_total !== undefined && r.max_total < p.budget)
    list.push({ limit: "max_total", label: "Up to " + money(r.max_total) });
  if (r.max_eta_minutes !== undefined)
    list.push({
      limit: "max_eta_minutes",
      label: `Within ${r.max_eta_minutes} min`,
    });
  const low = r.min_spice ?? 0,
    high = r.max_spice ?? 5;
  if (low > 0 || high < 5)
    list.push({
      limit: "spice",
      label:
        low === high
          ? `Spice ${low} only`
          : low > 0 && high < 5
            ? `Spice ${low} to ${high}`
            : low > 0
              ? `Spice ${low} or more`
              : `Spice ${high} or less`,
    });
  for (const a of r.exclude_allergens ?? [])
    if (!p.allergens.includes(a))
      list.push({
        limit: "allergen",
        allergen: a,
        label: "No " + a.replaceAll("_", " "),
      });
  return list;
}
export function OrderLimits({
  rules,
  profile,
  state,
  turn,
  inputId,
}: {
  rules: Limits | undefined;
  profile: Profile;
  state: Pick<OrderSession, "cart" | "session" | "loading" | "locked">;
  turn: Turn;
  inputId: string;
}) {
  const limits = chips(rules, profile);
  const { cart, session, locked, loading } = state;
  // A removed chip takes focus with it; hand it to the next chip instead.
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    if (loading || refocus.current === null) return;
    const left = document.querySelectorAll<HTMLElement>(
      ".order-limits li button",
    );
    (
      left[Math.min(refocus.current, left.length - 1)] ??
      document.getElementById(inputId)
    )?.focus();
    refocus.current = null;
  }, [loading, session, inputId]);

  if (!limits.length) return null;
  return (
    <div
      className="limits order-limits"
      role="group"
      aria-label="Limits for this order"
    >
      <span>Limits for this order ({limits.length})</span>
      <ul>
        {limits.map((c, k) => (
          <li key={c.limit + (c.allergen ?? "")}>
            <Action
              disabled={locked || !cart}
              reason={!cart ? "Wait for your cart to load." : undefined}
              aria-label={"Remove limit: " + c.label}
              onClick={() => {
                if (!cart) return;
                refocus.current = k;
                turn(`Remove “${c.label}”`, {
                  action: "relax",
                  limit: c.limit,
                  allergen: c.allergen,
                  expected_version: cart.version,
                });
              }}
            >
              {c.label}
              <X size={15} aria-hidden />
            </Action>
          </li>
        ))}
      </ul>
      {limits.length > 1 && (
        <Action
          className="text"
          disabled={locked || !cart}
          reason={!cart ? "Wait for your cart to load." : undefined}
          onClick={() => {
            if (!cart) return;
            refocus.current = 0;
            turn("Clear temporary order limits", {
              action: "relax",
              limit: "all",
              expected_version: cart.version,
            });
          }}
        >
          Clear order limits
        </Action>
      )}
    </div>
  );
}
