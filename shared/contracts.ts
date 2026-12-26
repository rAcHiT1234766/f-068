import type { Result, Item } from "../app/commerce/tools.ts";
import type { Limits } from "../app/validation.ts";
import type { PickAnswer } from "../app/conversation/followups.ts";

// Types are derived from the server schemas without loading server code in the browser.
export type { Cart, Item } from "../app/commerce/tools.ts";
export type { Profile, Limits } from "../app/validation.ts";
export type { PickAnswer };
export type { TurnControl } from "../app/conversation/input.ts";
export type Order = Result<"place_order">;
export type Preview = Omit<Result<"preview_order">, "confirmation_id">;

export type Trace = { name: string; ms?: number; summary?: string };

export type Message = {
  role: "user" | "assistant";
  text: string;
  followUp?: PickAnswer;
  items?: Item[];
  trace?: Trace[];
};

export type Session = {
  id: string;
  revision: number;
  messages: Message[];
  preview?: Preview;
  budgetQuestion?: string;
  budgetChange?: { dish_id: string; quantity: number; version: number };
  adjustQuestion?: string;
  rules?: Limits;
};
