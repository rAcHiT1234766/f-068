// Light, dark or the system setting, remembered on this device only.
// index.html applies the saved choice before first paint; this keeps it
// current when the choice or the system setting changes.
export type Theme = "system" | "light" | "dark";
const key = "twiggy-theme";
const system = matchMedia("(prefers-color-scheme: dark)");

export function savedTheme(): Theme {
  try {
    const t = localStorage.getItem(key);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}
function apply(t: Theme) {
  const shown = t === "system" ? (system.matches ? "dark" : "light") : t;
  document.documentElement.dataset.theme = shown;
  const background = getComputedStyle(document.documentElement)
    .getPropertyValue("--bg")
    .trim();
  for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
    meta.setAttribute("content", background);
}
export function chooseTheme(t: Theme) {
  try {
    if (t === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, t);
  } catch {
    /* Still applies for this visit. */
  }
  apply(t);
}
system.addEventListener("change", () => apply(savedTheme()));
apply(savedTheme());
