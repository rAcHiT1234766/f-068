import type { Item } from "./contracts.ts";

export type Meal = "breakfast" | "lunch" | "snack" | "dinner" | "late night";
// Every city in the dataset is in India, so one time zone (UTC+5:30) applies.
const IST = 330;
// Matched against the catalogue's 47 dish names, all of which are listed in the README.
// No list names a dessert. Ranking runs only on open-ended requests, and live a
// midnight “jain food” request was answered with a 3.1-rated Rasmalai. Anyone who
// wants a dessert names it, which makes the search specific and skips ranking.
const fits: Record<Meal, string[]> = {
  breakfast: ["idli", "dosa", "vada", "upma", "paratha", "bhature", "sprouts"],
  lunch: [
    "thali",
    "rice",
    "biryani",
    "dal",
    "chettinad",
    "fish",
    "prawn",
    "crab",
    "bowl",
    "salad",
    "khichdi",
    "paneer",
    "chole",
  ],
  snack: ["bhel", "pani puri", "dabeli", "pav", "roll", "chaat", "manchurian"],
  dinner: [
    "butter",
    "dal",
    "paneer",
    "rogan",
    "biryani",
    "chettinad",
    "noodles",
    "fried rice",
    "kung pao",
    "manchurian",
    "curry",
    "crab",
    "fish",
    "thali",
    "jeera",
  ],
  "late night": ["biryani", "roll", "fried rice", "noodles", "pav bhaji"],
};
export function indiaMinutes(now: Date) {
  return (now.getUTCHours() * 60 + now.getUTCMinutes() + IST) % 1440;
}
export function meal(now: Date): Meal {
  const m = indiaMinutes(now);
  if (m >= 300 && m < 660) return "breakfast";
  if (m >= 660 && m < 930) return "lunch";
  if (m >= 930 && m < 1140) return "snack";
  if (m >= 1140 && m < 1380) return "dinner";
  return "late night";
}
/**
 * Moves dishes that suit the meal ahead of the rest. Every item already passed every rule;
 * within each group the catalogue order (rating, time, price, ID) is kept.
 */
export function suits(item: Item, when: Meal) {
  return fits[when].some((word) => item.name.toLowerCase().includes(word));
}
export function rank(items: Item[], when: Meal) {
  return [
    ...items.filter((i) => suits(i, when)),
    ...items.filter((i) => !suits(i, when)),
  ];
}
