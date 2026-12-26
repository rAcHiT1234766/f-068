import type {
  Cart,
  Item,
  Order,
  Message,
  PickAnswer,
  Preview,
  Session,
  TurnControl,
} from "../../../../shared/contracts.ts";
import { chat, explain } from "../../lib/api.ts";

// Keep partial replies local to this request. Refresh the authoritative session after it settles.
export async function streamReply(
  session: Session,
  message: string,
  control: TurnControl | undefined,
  signal: AbortSignal,
  on: {
    reply: (reply: Message) => void;
    order: (id: string) => void;
    cart: (cart: Cart) => void;
    error: (message: string) => void;
  },
) {
  let reply: Message & { trace: NonNullable<Message["trace"]> } = {
    role: "assistant",
    text: "",
    trace: [],
  };
  on.reply(reply);
  let previewed: Preview | undefined;
  let failed = false;

  await chat(
    {
      message,
      control,
      conversation_id: session.id,
      revision: session.revision,
    },
    AbortSignal.any([signal, AbortSignal.timeout(58000)]),
    (event) => {
      switch (event.type) {
        case "assistant_delta":
          reply = { ...reply, text: reply.text + String(event.text) };
          break;
        case "tool_started":
          reply = {
            ...reply,
            trace: [...reply.trace, { name: String(event.name) }],
          };
          break;
        case "tool_finished":
          reply = {
            ...reply,
            trace: [
              ...reply.trace.slice(0, -1),
              {
                name: String(event.name),
                ms: Number(event.ms),
                summary: String(event.summary),
              },
            ],
          };
          break;
        case "order_placed":
          on.order((event.order as Order).order_id);
          break;
        case "cart_updated":
          on.cart(event.cart as Cart);
          break;
        case "candidates":
          reply = {
            ...reply,
            items: event.items as Item[],
            followUp: event.followUp as PickAnswer | undefined,
          };
          break;
        case "preview_ready":
          previewed = event.preview as Preview;
          break;
        case "error":
          failed = true;
          on.error(explain(event.code, String(event.message)));
          break;
      }
      on.reply(reply);
    },
  );

  return { reply, previewed, failed };
}
