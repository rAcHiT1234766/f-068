import { useMemo } from "react";
import type { Profile } from "../../../../shared/contracts.ts";
import { focus } from "../../lib/focus.ts";
import { Action } from "../../components/ui/Action.tsx";
import { Bowl } from "../../components/ui/Brand.tsx";
import { Steps } from "./Steps.tsx";
import { Comparison } from "./Comparison.tsx";
import { isComparison, spokenReply, lang } from "./messages.ts";
import { Choice } from "../menu/Choice.tsx";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { Checkout } from "../checkout/useCheckout.ts";
import type { VoiceControls } from "./useVoiceControls.tsx";
import type { MenuNavigation } from "../menu/useMenuNavigation.ts";
import type { Conversation } from "./useConversation.ts";

export function Reply({
  state,
  menu,
  voice,
  checkout,
  conversation,
  profile: p,
  quantities,
  budget,
  count: n,
  openCart,
}: {
  state: Pick<
    OrderSession,
    "error" | "catalog" | "adding" | "locked" | "abort" | "loading"
  >;
  menu: Pick<MenuNavigation, "view" | "asking" | "showMenu">;
  voice: Pick<VoiceControls, "listen">;
  checkout: Pick<Checkout, "preview" | "decision">;
  conversation: Pick<Conversation, "reply" | "turn" | "add">;
  profile: Profile;
  quantities: ReadonlyMap<string, number>;
  budget: number;
  count: number;
  openCart: () => void;
}) {
  const { view, asking, showMenu } = menu;
  const { preview, decision } = checkout;
  const { listen } = voice;
  const { reply, turn, add } = conversation;
  const { error, catalog, adding, locked, abort, loading } = state;
  const showReply = view === "reply" || !!preview || !!decision;
  const available = useMemo(
    () => new Set(catalog?.items.map((i) => i.dish_id)),
    [catalog],
  );
  const suggestions =
    reply?.items?.filter((i) => available.has(i.dish_id)) ?? [];

  if (!showReply || !reply) return null;
  const hasMessage =
    !decision && reply.text !== preview?.question && reply.text !== error;
  return (
    <div className="reply" id="reply" tabIndex={-1}>
      {hasMessage && (
        <>
          <div className="reply-controls">
            <p className="who">
              <Bowl />
              Genie
            </p>
            {(!loading || adding) &&
              listen("reply", spokenReply(reply), "Genie’s reply")}
          </div>
          {reply.text ? (
            <p className="said" lang={lang(reply.text)}>
              {reply.text}
            </p>
          ) : loading && !reply.trace?.length ? (
            <p className="working">
              <span className="pulse" aria-hidden />
              Thinking…
            </p>
          ) : null}
        </>
      )}
      {reply.trace && !preview && !decision && <Steps trace={reply.trace} />}
      {loading && !asking && (
        <button className="quiet" onClick={() => abort.current?.abort()}>
          Stop response
        </button>
      )}
      {(!loading || adding) &&
        view === "reply" &&
        !preview &&
        !decision &&
        suggestions.length > 0 && (
          <>
            <div className="results-head">
              <h2>
                {isComparison(reply) && suggestions.length > 1
                  ? "Dish comparison"
                  : "Genie’s picks"}
              </h2>
              <span className="result-count" aria-live="polite">
                {suggestions.length}{" "}
                {suggestions.length === 1 ? "dish" : "dishes"}
              </span>
            </div>
            {isComparison(reply) && suggestions.length > 1 && (
              <Comparison
                items={suggestions}
                inspect={(id) => focus("#dish-" + id)}
              />
            )}
            <div
              className="follow-ups"
              role="group"
              aria-label="Ask about these dishes"
            >
              {suggestions.length > 1 && !isComparison(reply) && (
                <Action
                  disabled={locked}
                  onClick={() => turn("Compare these dishes")}
                >
                  Compare
                </Action>
              )}
              {suggestions.length > 1 && (
                <Action
                  disabled={locked}
                  onClick={() =>
                    turn(
                      reply.followUp === "fastest"
                        ? "Which is cheapest?"
                        : "Which is fastest?",
                    )
                  }
                >
                  {reply.followUp === "fastest" ? "Cheapest" : "Fastest"}
                </Action>
              )}
              {reply.followUp !== "minimum" && (
                <Action
                  disabled={locked}
                  onClick={() => turn("Show me cheaper options")}
                >
                  Spend less
                </Action>
              )}
            </div>
            <div className="choices">
              {suggestions.map((i) => (
                <Choice
                  key={i.dish_id}
                  i={i}
                  inCart={quantities.get(i.dish_id)}
                  p={p}
                  budget={budget}
                  pending={adding === i.dish_id}
                  disabled={locked}
                  onAdd={() => add(i)}
                />
              ))}
            </div>
          </>
        )}
      {!loading && !preview && !decision && !suggestions.length && !error && (
        <div className="actions">
          {n > 0 && (
            <button className="quiet" onClick={openCart}>
              View cart
            </button>
          )}
          <button className="text" onClick={() => showMenu("")}>
            Browse menu
          </button>
        </div>
      )}
    </div>
  );
}
