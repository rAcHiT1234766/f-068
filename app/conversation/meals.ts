import { indiaMinutes, type Meal } from "../../shared/meals.ts";

/** Separate from the commerce clock so tests can set the hour without moving order times. */
export const mealClock = { now: () => new Date() };
/** A meal the user named wins over the clock. */
export function named(message: string): Meal | undefined {
  const s = message.toLowerCase();
  if (/\b(breakfast|brunch|nashta)\b/.test(s)) return "breakfast";
  if (/\blunch\b/.test(s)) return "lunch";
  if (/\b(dinner|supper)\b/.test(s)) return "dinner";
  if (/\b(late[- ]night|midnight)\b/.test(s)) return "late night";
  if (/\b(snack|snacks|evening)\b/.test(s)) return "snack";
}

export function clockTime(now: Date) {
  const m = indiaMinutes(now),
    h = Math.floor(m / 60);
  return (
    ((h + 11) % 12) +
    1 +
    ":" +
    String(m % 60).padStart(2, "0") +
    (h < 12 ? " am" : " pm")
  );
}
