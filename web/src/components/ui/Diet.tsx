import type { Item } from "../../../../shared/contracts.ts";

export const diets = {
  veg: "Vegetarian",
  egg: "Contains egg",
  nonveg: "Non-vegetarian",
} as const;
/** The food-label mark Indian diners scan for. Shape differs as well as colour. */
export function Diet({ type }: { type: Item["veg_type"] }) {
  return (
    <span
      className={"diet " + type}
      role="img"
      aria-label={diets[type]}
      title={diets[type]}
    />
  );
}
