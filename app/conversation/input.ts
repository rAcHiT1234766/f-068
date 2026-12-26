import { z } from "zod";
import {
  allergen,
  constraints,
  did,
  quantity,
  removableLimits,
} from "../validation.ts";

const version = z.int().nonnegative();
export const turn = z.strictObject({
  message: z.string().trim().min(1).max(1500),
  conversation_id: z.uuid().optional(),
  revision: version.optional(),
  control: z
    .discriminatedUnion("action", [
      z.strictObject({
        action: z.literal("explore"),
        order_constraints: constraints,
      }),
      z.strictObject({
        action: z.literal("preview"),
        expected_version: version,
      }),
      z.strictObject({
        action: z.literal("cart"),
        expected_version: version,
        operation: z.enum(["add", "set", "remove"]),
        dish_id: did,
        quantity: quantity.optional(),
      }),
      z.strictObject({ action: z.literal("cancel"), order_id: z.uuid() }),
      z.strictObject({
        action: z.literal("reorder"),
        order_id: z.uuid(),
        expected_version: version,
      }),
      z.strictObject({
        action: z.literal("relax"),
        limit: z.enum(removableLimits),
        allergen: allergen.optional(),
        expected_version: version,
      }),
    ])
    .optional(),
});
export type TurnControl = NonNullable<z.input<typeof turn>["control"]>;

export type TurnInput = z.output<typeof turn>;
export type Control<A extends TurnControl["action"]> = Extract<
  NonNullable<TurnInput["control"]>,
  { action: A }
>;
