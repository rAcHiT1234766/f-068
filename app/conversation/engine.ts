import type { Message } from "../../shared/contracts.ts";
import { combine } from "../commerce/policy.ts";
import { db } from "../db.ts";
import { Problem } from "../problem.ts";
import type { Profile } from "../validation.ts";
import { approve, previewCart, review } from "./approvals.ts";
import { doubleQuantity, editCart, makeMilder } from "./edits.ts";
import { followUp, type Question } from "./followups.ts";
import type { TurnInput } from "./input.ts";
import { withTools } from "./invoke.ts";
import { intent, extract, hinglish } from "./language.ts";
import { cancel, reorder } from "./orders.ts";
import { answer, explore, offerUsual, relaxLimit } from "./picks.ts";
import { plan, type Discovered, type StartModel } from "./plan.ts";
import { finishTurn, type Conversation } from "./session.ts";
import {
  takeChoices,
  type Choices,
  type Emit,
  type Trace,
  type TurnContext,
} from "./state.ts";

type Planner = { tools: Discovered[]; signal: AbortSignal; model?: StartModel };

export async function runTurn(
  owner: string,
  input: TurnInput,
  session: Conversation,
  emit: Emit,
  signal: AbortSignal,
  model?: StartModel,
) {
  const { state } = session;
  const { message, control } = input;
  const question = !control ? followUp(message) : undefined;
  const choices = takeChoices(state);
  const trace: Trace[] = [];
  const reply: Message = { role: "assistant", text: "", trace };
  const say = (text: string) => {
    reply.text += text;
    emit("assistant_delta", { text });
  };
  try {
    const {
      rows: [u],
    } = await db.query("SELECT profile FROM users WHERE id=$1", [owner]);
    const profile: Profile = u.profile;

    await withTools(
      { owner, signal, state, trace, rememberSearch: !question, emit },
      async (invoke, tools) => {
        // Fixed replies follow the user into Hinglish; the approval gate is unchanged.
        const hi = hinglish(message);
        const tr = (english: string, hindi: string) => (hi ? hindi : english);

        const ctx: TurnContext = {
          owner,
          profile,
          state,
          reply,
          invoke,
          emit,
          say,
          tr,
          hi,
        };
        await dispatch(ctx, input, choices, question, { tools, signal, model });
      },
    );
  } catch (error) {
    const e =
      error instanceof Problem
        ? error
        : new Problem(
            "INTERRUPTED",
            "I couldn’t finish. Refresh to check the latest cart.",
          );
    emit("error", { code: e.code, message: e.message });
    say(e.message);
  } finally {
    if (await finishTurn(owner, session, message, reply))
      emit("done", {
        revision: session.revision,
        conversation_id: session.id,
      });
  }
}

// Explicit controls take precedence over their display text. Only an
// unambiguous typed approval can act on a pending choice.
async function dispatch(
  ctx: TurnContext,
  input: TurnInput,
  choices: Choices,
  question: Question | undefined,
  planner: Planner,
) {
  const { message, control } = input;
  const { say, tr } = ctx;
  if (question) return answer(ctx, question);
  switch (control?.action) {
    case "explore":
      return explore(ctx, control);
    case "cancel":
      return cancel(ctx, control.order_id);
    case "reorder":
      return reorder(ctx, control);
    case "relax":
      return relaxLimit(ctx, control);
    case "cart":
      return editCart(ctx, control);
    case "preview":
      return previewCart(ctx, control.expected_version);
  }
  const kind = intent(message);
  switch (kind) {
    case "decline":
      return say(
        tr(
          "I’ve stopped here. Your cart is unchanged.",
          "Theek hai, maine yahin rok diya. Aapka cart waisa hi hai.",
        ),
      );
    case "approve":
      return approve(ctx, input, choices);
    case "clarify":
      return say(
        tr(
          "Would you prefer a light snack or a full meal?",
          "Halka snack chahiye ya poora khana?",
        ),
      );
    case "cancel":
      return cancel(ctx);
    default:
      return handleRequest(ctx, message, kind, planner);
  }
}

async function handleRequest(
  ctx: TurnContext,
  message: string,
  kind: "browse" | "plan" | "double" | "milder",
  { tools, signal, model }: Planner,
) {
  const { invoke, state, profile, reply, emit, say } = ctx;
  const cart = await invoke("view_cart", {});
  const rules = combine(cart.order_constraints, state.rules ?? {});
  if (/\b(my usual|usual order)\b/i.test(message))
    return offerUsual(ctx, rules, message);
  if (kind === "double") return doubleQuantity(ctx, cart);
  if (kind === "milder") return makeMilder(ctx, cart, rules);

  state.rules = combine(rules, extract(message));
  const result = await plan(
    {
      message,
      cart,
      profile,
      history: state.messages.slice(-6),
      options: state.options ?? [],
      tools,
      invoke,
      emit,
      say,
      rules: state.rules,
      signal,
      browse: kind === "browse",
    },
    model,
  );
  state.rules = result.rules;
  if (result.adjust) {
    state.adjust = result.adjust;
    emit("adjust_required", { question: result.adjust.question });
  }
  if (result.items) {
    reply.items = result.items;
    state.options = result.items;
    emit("candidates", { items: result.items });
  }
  if (result.cart) await review(ctx, result.cart);
}
