import { useState } from "react";
import { focus } from "../../lib/focus.ts";
import { blank } from "./filters.ts";

export function useMenuNavigation(
  live: boolean | undefined,
  stopVoice: () => void,
) {
  const [query, setQuery] = useState(""),
    [term, find] = useState("");
  const [filters, filter] = useState(blank);
  const [searching, search] = useState(false);
  const [view, display] = useState<"home" | "menu" | "reply">("home");
  const asking = live === true && !searching;
  const inputId = asking ? "composer" : "menu-search";
  function switchMode(menu: boolean) {
    stopVoice();
    search(menu);
    requestAnimationFrame(() => focus(menu ? "#menu-search" : "#composer"));
  }
  function showMenu(
    value: string,
    next = filters,
    targetId = "#results-title",
  ) {
    stopVoice();
    search(true);
    setQuery(value);
    find(value.trim());
    filter(next);
    display("menu");
    requestAnimationFrame(() => focus(targetId));
  }
  function home() {
    stopVoice();
    setQuery("");
    find("");
    filter(blank);
    display("home");
    search(false);
    requestAnimationFrame(() => focus("#genie-title"));
  }
  return {
    query,
    setQuery,
    term,
    filters,
    view,
    display,
    asking,
    inputId,
    search,
    home,
    switchMode,
    showMenu,
  };
}
export type MenuNavigation = ReturnType<typeof useMenuNavigation>;
