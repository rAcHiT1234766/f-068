import type { Limits } from "../../../../shared/contracts.ts";
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Flame, Leaf, Timer, Search } from "lucide-react";
import { Action } from "../../components/ui/Action.tsx";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { VoiceControls } from "../chat/useVoiceControls.tsx";
import type { MenuNavigation } from "./useMenuNavigation.ts";
import type { Turn } from "../chat/useConversation.ts";
import { Composer } from "../chat/Composer.tsx";

const starters: [string, string, Limits, typeof Flame][] = [
  [
    "Spicy veg under ₹300",
    "Within 30 min",
    { diet: "veg", min_spice: 4, max_total: 299, max_eta_minutes: 30 },
    Flame,
  ],
  ["Mild & Jain-friendly", "Spice 0–2", { diet: "jain", max_spice: 2 }, Leaf],
  ["Within 25 min", "Fast delivery", { max_eta_minutes: 25 }, Timer],
];
export function Discover({
  state,
  menu,
  voice,
  send,
  turn,
  menuFilters,
}: {
  state: Pick<
    OrderSession,
    | "live"
    | "loading"
    | "catalog"
    | "session"
    | "locked"
    | "retryGenie"
    | "offline"
    | "stale"
    | "fail"
    | "abort"
  >;
  menu: Pick<
    MenuNavigation,
    | "view"
    | "asking"
    | "query"
    | "switchMode"
    | "showMenu"
    | "search"
    | "setQuery"
  >;
  voice: Pick<VoiceControls, "dictation" | "voiced" | "compose" | "draft">;
  send: () => void;
  turn: Turn;
  menuFilters: ReactNode;
}) {
  const { view, asking, query, switchMode, showMenu, search, setQuery } = menu;
  const {
    live,
    loading,
    catalog,
    session,
    locked,
    retryGenie,
    offline,
    stale,
  } = state;
  const { dictation } = voice;
  const [picksOpen, setPicksOpen] = useState(false);
  function chooseMode(searchMenu: boolean) {
    setPicksOpen(false);
    switchMode(searchMenu);
  }
  return (
    <div className="discover" data-home={view === "home"}>
      {view === "home" && <div className="meal-print" aria-hidden />}
      <div className="intro">
        <h1 id="genie-title" tabIndex={-1}>
          <label htmlFor={asking ? "composer" : "menu-search"}>
            What are you craving?
          </label>
        </h1>
      </div>
      <div className="finder">
        <div className="modes" role="group" aria-label="How to find dishes">
          <Action
            aria-pressed={asking}
            disabled={!live || loading}
            reason={
              live === undefined
                ? "Checking whether Genie is available."
                : !live
                  ? "Genie is offline. Choose Search menu to find dishes."
                  : undefined
            }
            onClick={() => chooseMode(false)}
          >
            <Check size={16} aria-hidden />
            Ask Genie
          </Action>
          <Action
            aria-pressed={!asking}
            disabled={loading}
            onClick={() => chooseMode(true)}
          >
            <Check size={16} aria-hidden />
            Search menu
          </Action>
        </div>
        {!asking ? (
          <form
            className="search"
            role="search"
            aria-label="Find dishes"
            onSubmit={(e) => {
              e.preventDefault();
              showMenu(query);
            }}
          >
            <input
              type="search"
              id="menu-search"
              aria-label="Search menu"
              value={query}
              // A late /ready response must not replace a focused search field.
              onFocus={() => search(true)}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={120}
              placeholder="Dish, restaurant, cuisine"
              enterKeyHint="search"
            />
            <Action
              className="primary icon"
              aria-label="Search"
              title="Search"
              disabled={loading || !catalog}
              reason={
                !catalog
                  ? "Wait for the menu to load. If it fails, choose Retry."
                  : undefined
              }
            >
              <Search size={20} aria-hidden />
            </Action>
          </form>
        ) : (
          <Composer state={state} voice={voice} send={send} />
        )}
      </div>
      {live && dictation.listening && (
        <small className="listening" role="status">
          Listening… Your browser may send this audio to its speech service.
          Twiggy keeps no audio. Check the text, then send.
        </small>
      )}

      {live === false && !offline && !stale && (
        <small className="offline">
          Genie chat is offline.
          <button className="text" onClick={retryGenie}>
            Retry Genie
          </button>
        </small>
      )}
      <div className="menu-tools">
        <button
          className="show-picks"
          aria-expanded={picksOpen}
          aria-controls="quick-picks"
          onClick={() => setPicksOpen(!picksOpen)}
        >
          Quick picks <ChevronDown size={16} aria-hidden />
        </button>
        <div className="shortcuts" id="quick-picks">
          {starters.map(([title, note, rules, Icon]) => (
            <Action
              key={title}
              className="preset"
              disabled={locked}
              reason={
                !session
                  ? "Wait for your session to load. If it fails, choose Refresh."
                  : undefined
              }
              onClick={() => {
                setPicksOpen(false);
                turn(title, { action: "explore", order_constraints: rules });
              }}
            >
              <Icon size={17} aria-hidden />
              <span>
                {title}
                <small>{note}</small>
              </span>
            </Action>
          ))}
        </div>
        {view === "reply" && menuFilters}
      </div>
    </div>
  );
}
