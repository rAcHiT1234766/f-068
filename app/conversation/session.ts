import type { Message, Session } from "../../shared/contracts.ts";
import { db } from "../db.ts";
import { Problem } from "../problem.ts";
import type { TurnInput } from "./input.ts";
import type { State } from "./state.ts";

export type Conversation = { id: string; revision: number; state: State };

function publicSession(row: Conversation): Session {
  return {
    id: row.id,
    revision: row.revision,
    messages: row.state.messages ?? [],
    preview: row.state.pending?.preview,
    budgetQuestion: row.state.budget?.question,
    budgetChange: row.state.budget && {
      dish_id: row.state.budget.id,
      quantity: row.state.budget.qty,
      version: row.state.budget.version,
    },
    adjustQuestion: row.state.adjust?.question,
    // Temporary limits for this order; saved preferences apply on top.
    rules: row.state.rules ?? {},
  };
}

export async function readConversation(owner: string) {
  const {
    rows: [row],
  } = await db.query(
    "SELECT id,state,revision FROM conversations WHERE owner=$1",
    [owner],
  );

  return publicSession(row);
}

// The revision check and lease acquisition must be a single database write.
export async function beginTurn(
  owner: string,
  { conversation_id, revision }: TurnInput,
): Promise<Conversation> {
  const {
    rows: [session],
  } = await db.query(
    `UPDATE conversations SET busy_until=now()+interval '65 seconds',revision=revision+1
 WHERE owner=$1 AND ($2::uuid IS NULL OR id=$2) AND ($3::integer IS NULL OR revision=$3)
 AND (busy_until IS NULL OR busy_until<now()) RETURNING *`,
    [owner, conversation_id, revision],
  );
  if (!session)
    throw new Problem(
      "TURN_CONFLICT",
      "Refresh the conversation and try again.",
    );
  const state: State = { messages: [], ...session.state };

  return { id: session.id, revision: session.revision, state };
}

export async function finishTurn(
  owner: string,
  session: Conversation,
  message: string,
  reply: Message,
) {
  const { state } = session;
  state.messages = [
    ...state.messages,
    { role: "user" as const, text: message },
    reply,
  ].slice(-16);
  const saved = await db.query(
    "UPDATE conversations SET state=$1,busy_until=NULL WHERE owner=$2 AND revision=$3",
    [state, owner, session.revision],
  );

  return saved.rowCount === 1;
}
