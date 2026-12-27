import type { Limits } from "../../../../shared/contracts.ts";
import type { ReactNode } from "react";
import { Check, Flame, Leaf, Timer, MessageCircle, Search } from "lucide-react";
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
  ["Within 25 min", "Quick picks", { max_eta_minutes: 25 }, Timer],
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
  return (
    <div className="discover" data-home={view === "home"}>
      {view === "home" && <div className="meal-print" aria-hidden />}
      <div className="intro">
        <h1 id="genie-title" tabIndex={-1}>
          What are you craving?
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
            onClick={() => switchMode(false)}
          >
            {asking ? (
              <Check size={17} aria-hidden />
            ) : (
              <MessageCircle size={17} aria-hidden />
            )}
            Ask Genie
          </Action>
          <Action
            aria-pressed={!asking}
            disabled={loading}
            onClick={() => switchMode(true)}
          >
            {!asking ? (
              <Check size={17} aria-hidden />
            ) : (
              <Search size={17} aria-hidden />
            )}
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
            <div className="query-field">
              <label htmlFor="menu-search">Search menu</label>
              <input
                type="search"
                id="menu-search"
                aria-label="Search menu"
                value={query}
                // A late /ready response must not replace a focused search field.
                onFocus={() => search(true)}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={120}
                placeholder="Dish, restaurant or cuisine"
                enterKeyHint="search"
              />
            </div>
            <Action
              className="primary"
              disabled={loading || !catalog}
              reason={
                !catalog
                  ? "Wait for the menu to load. If it fails, choose Retry."
                  : undefined
              }
            >
              Search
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
          Genie chat is offline. You can search the menu and order.{" "}
          <button className="text" onClick={retryGenie}>
            Retry Genie
          </button>
        </small>
      )}
      <div className="menu-tools">
        <div className="shortcuts">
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
              onClick={() =>
                turn(title, { action: "explore", order_constraints: rules })
              }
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
