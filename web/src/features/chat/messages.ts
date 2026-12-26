import type { Message } from "../../../../shared/contracts.ts";
import { money } from "../../lib/format.ts";

export function isComparison(m: Message) {
  return (
    m.followUp === "compare" ||
    m.followUp === "fastest" ||
    m.followUp === "cheapest"
  );
}
export function spokenReply(m: Message) {
  if (isComparison(m)) return m.text;
  const dishes = m.items
    ?.filter((i) => !m.text.includes(i.name))
    .map(
      (i) =>
        i.name +
        " from " +
        i.restaurant.name +
        ", " +
        money(i.line_total) +
        ", about " +
        i.eta_minutes +
        " minutes.",
    );
  return [m.text, ...(dishes ?? [])].join(" ");
}
// Devanagari gets its own language tag so screen readers switch voices.
export const lang = (text: string) => (/[ऀ-ॿ]/.test(text) ? "hi" : undefined);
