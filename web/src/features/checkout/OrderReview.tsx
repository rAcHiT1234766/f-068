import { SlidersHorizontal } from "lucide-react";
import { money } from "../../lib/format.ts";
import { Action } from "../../components/ui/Action.tsx";
import { readBack } from "../chat/voice.ts";
import { Quote } from "./Quote.tsx";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { Checkout } from "./useCheckout.ts";
import type { VoiceControls } from "../chat/useVoiceControls.tsx";
import type { Turn } from "../chat/useConversation.ts";

export function OrderReview({
  state,
  checkout,
  turn,
  budget,
  count: n,
  openCart,
  listen,
}: {
  state: Pick<OrderSession, "session" | "loading" | "locked">;
  checkout: Checkout;
  turn: Turn;
  budget: number;
  count: number;
  openCart: () => void;
  listen: VoiceControls["listen"];
}) {
  const { preview, decision, proposal, proposedItem } = checkout;
  const { locked, loading, session } = state;
  return (
    <>
      {preview && (
        <Quote
          preview={preview}
          listen={listen("review", readBack(preview), "order summary")}
          edit={openCart}
          loading={locked}
          decide={(yes) => turn(yes ? "Yes" : "No")}
        />
      )}
      {decision && (
        <div
          className="decision"
          tabIndex={-1}
          role="group"
          aria-labelledby="decision-note"
        >
          <p id="decision-note">
            {proposal && proposedItem && (
              <strong className="proposal">
                {proposal.quantity} × {proposedItem.name}
                <small>Current order limit {money(budget)}</small>
              </strong>
            )}
            {session?.adjustQuestion ?? session?.budgetQuestion}
          </p>
          {listen(
            "decision",
            session?.adjustQuestion ?? session?.budgetQuestion ?? "",
            "proposed change",
          )}
          <p>
            <SlidersHorizontal size={17} aria-hidden />
            {session?.budgetQuestion
              ? "Your saved budget stays the same. You’ll review the order before placing it."
              : "Your limits stay as they are unless you allow this."}
          </p>
          <div className="actions">
            <Action disabled={locked} onClick={() => turn("No")}>
              {decision[0]}
            </Action>
            <Action
              className="primary"
              disabled={locked}
              onClick={() => turn("Yes")}
            >
              {decision[1]}
            </Action>
          </div>
        </div>
      )}
      {!loading && !!session?.preview && !preview && n > 0 && (
        <p className="note">
          This review has expired or your cart changed. Open the cart and choose
          Review order again.{" "}
          <button className="text" onClick={openCart}>
            Check cart
          </button>
        </p>
      )}
    </>
  );
}
