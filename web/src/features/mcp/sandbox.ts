import type { Tool } from "../../../../app/commerce/tools.ts";

export const endpoint = new URL("/mcp", location.origin).href;
export const examples = {
  search_restaurants: {
    min_spice: 4,
    max_price: 299,
    max_eta_minutes: 30,
    limit: 3,
  },
  get_menu: { restaurant_id: "R085", limit: 3 },
  add_to_cart: { dish_id: "D2114", quantity: 1 },
  view_cart: {},
  preview_order: {},
  place_order: { confirmation_id: "" },
  track_order: { order_id: "" },
  cancel_order: { order_id: "", reason: "Testing the sandbox" },
} satisfies Record<Tool, object>;

export const names = Object.keys(examples) as Tool[];
export type Definition = {
  name: Tool;
  description: string;
  inputSchema: object;
};
export class Expired extends Error {}

// Twiggy's stateless Streamable HTTP server returns JSON for requests and
// an empty 202 for notifications. Keep sandbox credentials out of the app session.
async function post(
  path: string,
  body: object,
  headers: Record<string, string> = {},
) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  }).catch(() => {
    throw Error(
      "Connection interrupted. Check the sandbox state before retrying a change.",
    );
  });
  if (path === "/api/eval/token" && [401, 404].includes(response.status))
    throw Error(
      "Sandbox tokens are disabled on this server. The host can enable them with ENABLE_EVAL_TOKEN=true for the demo.",
    );
  if (response.status === 401)
    throw new Expired(
      "The server rejected this token. Generate another sandbox token.",
    );
  if (response.status === 202) return;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error)
    throw Error(
      data?.error?.message ||
        data?.message ||
        "The MCP server did not return a valid response. Try again.",
    );
  return data;
}

export async function startSandbox() {
  const { token } = await post(
    "/api/eval/token",
    { city: "Bengaluru", diet: "veg", budget: 500, allergens: ["peanut"] },
    { "X-Twiggy": "1" },
  );
  if (!token) throw Error("Could not create a sandbox token. Try again.");
  let id = 0;
  const headers: Record<string, string> = {
    Authorization: "Bearer " + token,
    Accept: "application/json, text/event-stream",
  };
  async function rpc(method: string, params: object = {}) {
    const notification = method === "notifications/initialized";
    const message = {
      jsonrpc: "2.0",
      id: notification ? undefined : ++id,
      method,
      params,
    };
    const response = await post("/mcp", message, headers);
    if (notification) return;
    if (response?.id !== message.id || !response?.result)
      throw Error("Unexpected MCP response. Reconnect to try again.");
    return response.result;
  }
  const server = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "Twiggy playground", version: "1.0.0" },
  });
  headers["MCP-Protocol-Version"] = server.protocolVersion;
  await rpc("notifications/initialized");
  const { tools }: { tools: Definition[] } = await rpc("tools/list");
  if (!names.every((name) => tools.some((tool) => tool.name === name)))
    throw Error(
      "The server's tools have changed. Reload this page to reconnect.",
    );
  return {
    token: token as string,
    tools,
    async call(name: Tool, args: object) {
      const result = await rpc("tools/call", { name, arguments: args });
      if (result.isError) {
        const text =
          result.content?.[0]?.text || "Check your arguments and try again.";
        let message = text;
        try {
          message = JSON.parse(text).message || text;
        } catch {
          /* SDK validation errors are plain text. */
        }
        throw Error(message);
      }
      return result.structuredContent as Record<string, unknown>;
    },
  };
}
export type Sandbox = Awaited<ReturnType<typeof startSandbox>>;
