import { useState, type RefObject } from "react";
import type {
  Item,
  Message,
  TurnControl,
} from "../../../../shared/contracts.ts";
import { cartFocusTarget } from "../../lib/focus.ts";
import { streamReply } from "./streamReply.ts";
import { approval, readBack } from "./voice.ts";
import type { OrderHistory } from "../orders/useOrders.ts";
import type { OrderSession } from "../../hooks/useOrderSession.ts";
import type { VoiceControls } from "./useVoiceControls.tsx";
import type { MenuNavigation } from "../menu/useMenuNavigation.ts";

export function useConversation({
  state,
  menu,
  voice,
  close,
  track,
  target,
  clearNotice,
}: {
  state: OrderSession;
  menu: MenuNavigation;
  voice: VoiceControls;
  close: () => void;
  track: OrderHistory["track"];
  target: RefObject<string>;
  clearNotice: () => void;
}) {
  const {
    session,
    cart,
    messages,
    locked,
    action,
    setMessages,
    abort,
    setCart,
    fail,
    adding,
    setAdding,
  } = state;
  const { enabled, stopVoice, pendingRead, compose, draft, voiced } = voice;
  const { view, search, display } = menu;
  // Announced once per turn, so screen readers don't read every streamed word.
  const [said, announce] = useState("");

  const [picks, keepPicks] = useState<Message>();

  function send() {
    if (voiced.current && session?.preview && approval.test(draft)) {
      fail("Voice can’t approve an order. Tap Confirm to place it.");
      return;
    }
    turn(draft, undefined, true);
  }

  function turn(message: string, control?: TurnControl, fromInput = false) {
    if (!session || locked || !message.trim()) return;
    stopVoice();
    const kind = control?.action;
    if (kind !== "cart") keepPicks(undefined);
    else if (view === "reply" && messages.at(-1)?.items?.length)
      keepPicks(messages.at(-1));
    clearNotice();
    if (kind === "preview" || kind === "reorder") search(false);
    if (
      kind !== "cart" &&
      kind !== "cancel" &&
      !(kind === "relax" && view === "menu")
    )
      display("reply");
    if (control?.action === "cart") {
      if (control.operation === "add") setAdding(control.dish_id);
      target.current = cartFocusTarget(control, cart);
    } else
      target.current =
        kind === "cancel" ? ".tracking" : kind === "relax" ? "" : "#reply";
    if (control?.action === "cancel") track(control.order_id);
    if (kind !== "cart") close();
    announce("");
    const controller = new AbortController();
    abort.current = controller;
    const prior: Message[] = [...messages, { role: "user", text: message }];
    void action(async () => {
      const { failed, previewed, reply } = await streamReply(
        session,
        message,
        control,
        controller.signal,
        {
          reply: (message) => setMessages([...prior, message]),
          cart: setCart,
          order(id) {
            track(id);
            target.current = ".tracking";
          },
          error: fail,
        },
      );
      // Leave the original draft editable on interruption. A newer draft, even
      // one composed while waiting, must never be cleared by an earlier reply.
      if (fromInput && !failed)
        compose((current) => (current === message ? "" : current));
      if (failed) return;
      // Screen-reader announcements stay independent of optional audio.
      const summary = previewed ? readBack(previewed) : reply.text;
      announce(
        "Genie: " +
          summary +
          (reply.items?.length ? " " + reply.items.length + " dishes." : ""),
      );
      pendingRead.current = enabled ? previewed?.expires_at : undefined;
    });
  }
  function change(
    id: string,
    quantity: number,
    op: "set" | "add" | "remove" = "set",
  ) {
    if (!cart) return;
    turn(
      op === "remove"
        ? "Remove this dish"
        : op === "add"
          ? "Add this dish"
          : "Set quantity to " + quantity,
      {
        action: "cart",
        operation: op,
        dish_id: id,
        quantity: op === "remove" ? undefined : quantity,
        expected_version: cart.version,
      },
    );
  }

  // Keep the current picks in place during an add. The selected button shows progress.
  const reply = picks ?? (adding ? session?.messages : messages)?.at(-1);

  const add = (i: Item) => change(i.dish_id, i.quantity, "add");

  return {
    said,
    reply,
    turn,
    send,
    change,
    add,
    clearPicks: () => keepPicks(undefined),
  };
}
export type Conversation = ReturnType<typeof useConversation>;
export type Turn = Conversation["turn"];
