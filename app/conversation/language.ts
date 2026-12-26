import {
  canonical,
  allergen,
  constraints,
  type Limits,
} from "../validation.ts";
import { Problem } from "../problem.ts";

export function intent(text: string) {
  const s = text
    .toLowerCase()
    .trim()
    .replace(/[.!।]+$/u, "")
    .trim();
  if (
    /^(yes|yes please|confirm|confirm order|place it|go ahead|haan|हाँ|हां|कर दो)$/.test(
      s,
    )
  )
    return "approve";
  if (
    /^(no|no thanks|decline|nope|nahi|nahin|नहीं)$/.test(s) ||
    /\b(do not|don't) (place|order)|\bmat (kar|karo)|मत करो/.test(s)
  )
    return "decline";
  if (/^(cancel (it|my order|order)|order cancel karo)$/.test(s))
    return "cancel";
  if (/\b(less spicy|kam spicy|kam teekha)\b|कम तीखा/.test(s)) return "milder";
  if (/\b(make (it|that) (two|2)|isko do kar do)\b|इसे दो कर दो/.test(s))
    return "double";
  if (
    /^(something nice|anything|kuch achha|something|food|order something)$/.test(
      s,
    )
  )
    return "clarify";
  if (
    /\b(show|list|suggest|recommend|browse|options|dikhao|find)\b|दिखाओ/.test(
      s,
    ) &&
    !/\b(order|buy|add)\b/.test(s)
  )
    return "browse";
  return "plan";
}
// Words that describe a meal rather than name a dish (live case 2 searched "lunch").
const filler = new Set(
  "breakfast brunch lunch dinner supper meal meals food snack snacks something anything dish dishes light quick nice tasty good healthy simple today tonight some a an the for me khana nashta".split(
    " ",
  ),
);
// A diet word adds nothing once that diet, or a stricter one, is already enforced.
const covered: Record<string, string[]> = {
  jain: ["jain"],
  veg: ["veg", "jain"],
  vegetarian: ["veg", "jain"],
};
/** True when every word of a search query is meal or filler text, never a dish name. */
export function generic(query: string, diet?: string) {
  const words = query
    .toLowerCase()
    .split(/[\s,.!?]+/)
    .filter(Boolean);
  return (
    words.length > 0 &&
    words.every(
      (w) => filler.has(w) || Boolean(diet && covered[w]?.includes(diet)),
    )
  );
}
// Words that rarely appear in English sentences, so one is enough to answer in Hinglish.
const romanHindi =
  /\b(karo|kar do|kardo|karna|karein|dikhao|dikha do|kuch|nahi|nahin|mat|isko|usko|thoda|haan|chahiye|bhejo|bhej do|ke andar|teekha|tikha|khana|nashta|wala|wali|abhi|badal do|hata do)\b/;
/** True for Devanagari or common Romanised Hindi, so fixed replies can match the user. */
export function hinglish(text: string) {
  const s = text.toLowerCase();
  return /[ऀ-ॿ]/.test(s) || romanHindi.test(s);
}

export function extract(text: string): Limits {
  const s = text.toLowerCase();
  const r: Limits = {};
  const price = s.match(
    /\b(under|below|less than|up to|within|max(?:imum)?)\s*(?:₹|rs\.?)?\s*(\d+)\b(?!\s*(?:min|minute|hr|hour))/,
  );
  const hindi = s.match(/(\d+)\s*(?:ke andar|के अंदर)/);
  if (price)
    r.max_total =
      Number(price[2]) -
      Number(["under", "less than", "below"].includes(price[1]));
  else if (hindi) r.max_total = Number(hindi[1]);
  const time = s.match(/(\d+)\s*(?:min(?:ute)?s?|मिनट)\b/);
  if (time) r.max_eta_minutes = Number(time[1]);
  if (/\bjain\b|जैन/.test(s)) r.diet = "jain";
  else if (
    /\b(veg|vegetarian)\b|शाकाहारी/.test(
      s.replace(/non[ -]?veg(etarian)?/g, ""),
    )
  )
    r.diet = "veg";
  if (/\b(mild|not spicy|less spicy|kam spicy)\b|कम तीखा/.test(s))
    r.max_spice = 2;
  else if (/\b(spicy|teekha|tikha)\b|तीखा/.test(s)) r.min_spice = 4;
  const normalized = s
    .replace(/moongfali|मूंगफली/g, "peanut")
    .replace(/tree[ -]nuts?/g, "tree_nut");
  const exclusions = new Set<
    NonNullable<Limits["exclude_allergens"]>[number]
  >();
  for (const m of normalized.matchAll(
    /(?:\b(?:no|without|exclude|avoid|allergic to)\s+)([a-z_]+(?:\s+and\s+[a-z_]+)*)|([a-z_]+)(?:[- ]free|\s+(?:nahi|nahin|नहीं))/g,
  )) {
    for (const word of (m[1] ?? m[2]).split(" and ")) {
      const parsed = allergen.safeParse(canonical(word));
      if (!parsed.success)
        throw new Problem(
          "UNKNOWN_RESTRICTION",
          "I can’t verify that ingredient from the menu. Which listed allergen should I exclude?",
        );
      exclusions.add(parsed.data);
    }
  }
  if (exclusions.size) r.exclude_allergens = [...exclusions];
  return constraints.parse(r);
}
