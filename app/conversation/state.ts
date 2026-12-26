import type { Message, Preview } from "../../shared/contracts.ts";
import type { Invoke, Item, Tool } from "../commerce/tools.ts";
import type { Limits, Profile } from "../validation.ts";
import type { Proposal } from "./adjust.ts";
import type { Search } from "./followups.ts";

export type Trace = { name: Tool; ms: number; summary: string };

type Pending = {
  encrypted: string;
  preview: Preview;
};
export type State = {
  messages: Message[];
  pending?: Pending;
  rules?: Limits;
  options?: Item[];
  search?: Search;
  budget?: {
    question: string;
    max: number;
    id: string;
    qty: number;
    version: number;
  };
  adjust?: Proposal;
};

export type Emit = (type: string, data?: Record<string, unknown>) => void;

export type TurnContext = {
  owner: string;
  profile: Profile;
  state: State;
  reply: Message;
  invoke: Invoke;
  emit: Emit;
  say: (text: string) => void;
  tr: (english: string, hindi: string) => string;
  hi: boolean;
};

export type Choices = Pick<State, "pending" | "adjust" | "budget">;

// A choice can only be answered by the very next turn, even if discovery fails.
export function takeChoices(state: State): Choices {
  const { pending, budget, adjust } = state;
  delete state.pending;
  delete state.budget;
  delete state.adjust;

  return { pending, budget, adjust };
}

export function clearSelection(state: State) {
  state.rules = {};
  state.options = [];
  delete state.search;
}
