import type { Profile, Item, Order } from "../../../../shared/contracts.ts";
import { rank, type Meal } from "../../../../shared/meals.ts";
import { type Filters, matchingDishes } from "./filters.ts";

export type Sort = "recommended" | "rating" | "price" | "time";
export function rankMenu({
  budget,
  personalization,
  orders,
  query,
  items,
  filters,
  home,
  period,
  sort,
  section,
}: {
  budget: number;
  personalization: Profile["personalization"];
  orders: Order[];
  query: string;
  items: Item[];
  filters: Filters;
  home: boolean;
  period: Meal;
  sort: Sort;
  section: string;
}) {
  const recent = new Map<string, number>();
  const eligible = matchingDishes(items, filters, query);
  const byId = new Map(eligible.map((i) => [i.dish_id, i]));
  const cuisines = new Map<string, number>();
  let repeat: { order: Order; first: Item; total: number } | undefined;
  if (personalization) {
    for (const order of orders) {
      if (order.status !== "DELIVERED") continue;
      const lines = order.receipt.items;
      for (const line of lines)
        recent.set(line.dish_id, (recent.get(line.dish_id) ?? 0) + 1);
      const first = byId.get(lines[0]?.dish_id);
      if (!first) continue;
      const cuisine = first.restaurant.cuisine;
      cuisines.set(cuisine, (cuisines.get(cuisine) ?? 0) + 1);
      if (
        !repeat &&
        lines.length <= 7 &&
        lines.every((line) => byId.has(line.dish_id))
      ) {
        const total = lines.reduce(
          (sum, line) =>
            sum + byId.get(line.dish_id)!.unit_price * line.quantity,
          0,
        );
        if (total <= budget) repeat = { order, first, total };
      }
    }
  }
  // Break ties within the current meal. Preserve the catalogue order
  // for diners without history and for explicit price, time and rating sorts.
  const reasons = new Map<string, string>();
  function preference(i: Item) {
    return (recent.get(i.dish_id) ?? 0) >= 2
      ? 2
      : (cuisines.get(i.restaurant.cuisine) ?? 0) >= 2
        ? 1
        : 0;
  }
  for (const item of eligible) {
    if (preference(item) === 2)
      reasons.set(item.dish_id, "You’ve ordered this dish more than once.");
    else if (preference(item) === 1)
      reasons.set(
        item.dish_id,
        "You’ve ordered " + item.restaurant.cuisine + " food before.",
      );
  }
  const forYou = rank(
    reasons.size
      ? [...eligible].sort((a, b) => preference(b) - preference(a))
      : eligible,
    period,
  );
  const history = [...recent.keys()].flatMap((id) => byId.get(id) ?? []);
  const usual = history
    .filter((i) => recent.get(i.dish_id)! >= 2)
    .sort((a, b) => recent.get(b.dish_id)! - recent.get(a.dish_id)!);
  const sections = [
    {
      key: "ideas",
      title: "For you",
      items: forYou,
    },
    { key: "rating", title: "Top rated", items: eligible },
    {
      key: "deal",
      title: "Under ₹300",
      items: eligible.filter((i) => i.unit_price < 300),
    },
    {
      key: "quick",
      title: "Within 20 min",
      items: eligible
        .filter((i) => i.eta_minutes <= 20)
        .sort((a, b) => a.eta_minutes - b.eta_minutes),
    },
    ...(usual.length
      ? [{ key: "usual", title: "Your usual", items: usual }]
      : []),
    ...(history.length
      ? [{ key: "recent", title: "Recently ordered", items: history }]
      : []),
  ];
  const selected = sections.find((s) => s.key === section) ?? sections[0];
  const list = home
    ? selected.items
    : sort === "recommended"
      ? rank(eligible, period)
      : eligible.sort((a, b) =>
          sort === "price"
            ? a.unit_price - b.unit_price
            : sort === "time"
              ? a.eta_minutes - b.eta_minutes
              : b.rating - a.rating,
        );
  // Give each dish a turn before showing another restaurant's version.
  const seen = new Set<string>();
  const distinct = list.filter((i) => {
    const key = i.name.split(" (")[0];
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const results =
    home && !["usual", "recent"].includes(selected.key) ? distinct : list;
  return { sections, selected, results, reasons, repeat };
}
