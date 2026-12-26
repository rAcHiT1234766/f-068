import { useEffect, useState } from "react";
import type { Cart, Session } from "../../../../shared/contracts.ts";

export function useCheckout(
  session: Session | undefined,
  cart: Cart | undefined,
) {
  const [time, tick] = useState(Date.now());
  useEffect(() => {
    if (!session?.preview) return;
    const timer = setTimeout(
      () => tick(Date.now()),
      Math.max(0, Date.parse(session.preview.expires_at) - Date.now() + 50),
    );
    return () => clearTimeout(timer);
  }, [session?.preview]);
  const preview =
    session?.preview &&
    Date.parse(session.preview.expires_at) > time &&
    session.preview.version === cart?.version
      ? session.preview
      : undefined;
  const decision = session?.adjustQuestion
    ? (["Keep my limits", "Allow this change"] as const)
    : session?.budgetQuestion
      ? (["Keep limit", "Approve new limit"] as const)
      : undefined;
  const proposal = session?.budgetChange;
  const proposedItem =
    proposal && cart?.version === proposal.version
      ? cart.items.find((i) => i.dish_id === proposal.dish_id)
      : undefined;
  return { preview, decision, proposal, proposedItem };
}
export type Checkout = ReturnType<typeof useCheckout>;
