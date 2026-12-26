import { setTimeout as sleep } from "node:timers/promises";
import { issueInternalToken, revokeInternalToken } from "../credentials.ts";
import { Problem } from "../problem.ts";
import {
  output,
  type Invoke,
  type Result,
  type Tool,
} from "../commerce/tools.ts";
import { connect } from "../mcp/client.ts";
import type { Search } from "./followups.ts";
import type { Discovered } from "./plan.ts";
import type { Emit, State, Trace } from "./state.ts";

// The text filters of the latest search, so removing a limit can repeat it.
function lastSearch(tool: Search["tool"], args: Record<string, unknown>) {
  const pick = (k: string) =>
    typeof args[k] === "string" ? (args[k] as string) : undefined;
  return {
    tool,
    query: pick("query"),
    cuisine: pick("cuisine"),
    restaurant_name: pick("restaurant_name"),
    restaurant_id: tool === "get_menu" ? pick("restaurant_id") : undefined,
    quantity: typeof args.quantity === "number" ? args.quantity : undefined,
    max_price: typeof args.max_price === "number" ? args.max_price : undefined,
    min_rating:
      typeof args.min_rating === "number" ? args.min_rating : undefined,
    min_restaurant_rating:
      typeof args.min_restaurant_rating === "number"
        ? args.min_restaurant_rating
        : undefined,
  } satisfies Search;
}

function summarize(data: Result<Tool>) {
  if ("status" in data)
    return "Order " + data.status.toLowerCase().replaceAll("_", " ");
  if ("restaurants" in data) return data.items.length + " matching dishes";
  return ("stage" in data ? "Review" : "Cart") + " · ₹" + data.total;
}

type ToolSession = {
  owner: string;
  signal: AbortSignal;
  state: State;
  trace: Trace[];
  rememberSearch: boolean;
  emit: Emit;
};

export async function withTools(
  { owner, signal, state, trace, rememberSearch, emit }: ToolSession,
  handle: (invoke: Invoke, tools: Discovered[]) => Promise<void>,
) {
  // Without these, the SDK's 60 s default per request can outlast the turn deadline.
  const bounded = { signal, timeout: 8000 };
  let client: Awaited<ReturnType<typeof connect>> | undefined,
    issued: string | undefined,
    calls = 0;
  try {
    issued = await issueInternalToken(owner);
    const mcp = (client = await connect(issued, undefined, bounded));
    const { tools } = await mcp.listTools(undefined, bounded);
    emit("discovery", { count: tools.length });
    const invoke: Invoke = async <T extends Tool>(
      name: T,
      args: Record<string, unknown>,
    ) => {
      signal.throwIfAborted();
      if (++calls > 10)
        throw new Problem("LIMIT", "Please narrow down your request.");
      const start = performance.now();
      emit("tool_started", { name });
      let summary = "Request failed";
      try {
        const result = await mcp.callTool(
          { name, arguments: args },
          undefined,
          bounded,
        );
        if (result.isError) {
          const first = Array.isArray(result.content)
            ? result.content[0]
            : null;
          let err;
          try {
            err = JSON.parse(first?.text);
          } catch {
            throw new Problem(
              "INVALID_INPUT",
              "Please check the dish and quantity.",
            );
          }
          throw new Problem(err.code, err.message);
        }
        const data = output[name].parse(result.structuredContent) as Result<T>;
        summary = summarize(data);
        if (name === "add_to_cart") emit("cart_updated", { cart: data });
        // Looking up a pick's current price must not replace the diner's search.
        if (
          rememberSearch &&
          (name === "search_restaurants" || name === "get_menu")
        )
          state.search = lastSearch(name, args);
        return data;
      } catch (e) {
        if (e instanceof Problem) summary = e.code;
        throw e;
      } finally {
        const entry = {
          name,
          ms: Math.round(performance.now() - start),
          summary,
        };
        trace.push(entry);
        emit("tool_finished", entry);
      }
    };

    await handle(invoke, tools);
  } finally {
    await Promise.race([
      client?.close().catch(() => undefined),
      sleep(2000, undefined, { ref: false }),
    ]);
    if (issued) await revokeInternalToken(owner, issued);
  }
}
