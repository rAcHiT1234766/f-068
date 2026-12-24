import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const base = process.argv[2] ?? "http://127.0.0.1:8000";
const url = new URL("/mcp", base);
async function get(path: string, token?: string) {
  const response = await fetch(new URL(path, base), {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  assert.equal(response.status, 200, path);
  return response.json();
}
assert.equal((await get("/health")).ok, true);
assert.equal((await get("/ready")).ready, true);
const profile = {
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 500,
};
const expected = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];
async function newUser(p: object) {
  const r = await fetch(new URL("/api/eval/token", base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(p),
  });
  assert.equal(
    r.status,
    200,
    "Check that ENABLE_EVAL_TOKEN=true for this assessment.",
  );
  const { token } = await r.json();
  assert.ok(token);
  const client = new Client({ name: "Independent reviewer", version: "1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), expected.sort());
  assert(tools.every((t) => t.inputSchema && t.outputSchema));
  return {
    client,
    async call(
      name: string,
      args: Record<string, unknown> = {},
      code = "",
    ): Promise<Record<string, unknown>> {
      const result = await client.callTool({ name, arguments: args });
      if (code) {
        assert.equal(result.isError, true);
        assert(JSON.stringify(result.content).includes(code));
        return {};
      }
      assert(!result.isError, name + " failed");
      assert(result.structuredContent);
      return result.structuredContent as Record<string, unknown>;
    },
    async count() {
      return (await get("/api/orders", token)).length;
    },
    async reconnect() {
      const session = await get("/api/conversation", token);
      assert.ok(session.id && Number.isInteger(session.revision));
      return { id: session.id, cart: await get("/api/cart", token) };
    },
  };
}
assert.equal(
  (await fetch(url, { method: "POST", redirect: "manual" })).status,
  401,
);
const a = await newUser(profile),
  b = await newUser(profile);
try {
  const hits = await a.call("search_restaurants", {
    min_spice: 4,
    max_price: 299,
    max_eta_minutes: 30,
  });
  const list = hits.items as {
    dish_id: string;
    eta_minutes: number;
    unit_price: number;
  }[];
  assert.deepEqual(list.map((i) => i.dish_id).sort(), [
    "D0618",
    "D1815",
    "D2114",
    "D2421",
  ]);
  assert.equal(list[0].dish_id, "D2114");
  assert.equal(list[0].eta_minutes, 19);
  assert.equal(list[0].unit_price, 272);
  await a.call("get_menu", { restaurant_id: "R001" });
  const invalid = await a.client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0001", user_id: "other", unit_price: 1 },
  });
  assert.equal(invalid.isError, true);
  const cart = await a.call("add_to_cart", { dish_id: "D0001" });
  assert.equal(cart.total, 343);
  const before = await a.reconnect();
  assert.deepEqual(before.cart, cart);
  assert.equal((await b.call("view_cart")).total, 0);
  await a.call("add_to_cart", { dish_id: "D0010" }, "ALLERGEN_CONFLICT");
  assert.deepEqual(await a.call("view_cart"), cart);
  await a.call(
    "place_order",
    { confirmation_id: "forged" },
    "CONFIRMATION_INVALID",
  );
  const { confirmation_id, total } = await a.call("preview_order");
  assert.equal(total, 343);
  assert.equal(await a.count(), 0);
  await b.call("place_order", { confirmation_id }, "CONFIRMATION_INVALID");
  console.log(
    "Verified 8 schemas, four matching dishes, basket isolation and INR 343 preview. Simulating separate approval.",
  );
  const results = await Promise.all([
    a.client.callTool({ name: "place_order", arguments: { confirmation_id } }),
    a.client.callTool({ name: "place_order", arguments: { confirmation_id } }),
  ]);
  assert.equal(results.filter((r) => r.isError).length, 1);
  assert.equal(await a.count(), 1);
  const order_id = (
    results.find((r) => !r.isError)!.structuredContent as Record<
      string,
      unknown
    >
  ).order_id;
  assert.equal((await a.call("view_cart")).total, 0);
  const after = await a.reconnect();
  assert.equal(after.id, before.id);
  assert.deepEqual(after.cart.items, []);
  await b.call("track_order", { order_id }, "UNAVAILABLE");
  await b.call("cancel_order", { order_id }, "UNAVAILABLE");
  assert.equal((await a.call("track_order", { order_id })).can_cancel, true);
  assert.equal(
    (await a.call("cancel_order", { order_id })).status,
    "CANCELLED",
  );
  console.log("Concurrent placement, tracking and cancellation passed.");
} finally {
  await a.client.close();
  await b.client.close();
}
for (const quantity of [20, 21]) {
  const u = await newUser({
    ...profile,
    city: "Pune",
    allergens: [],
    budget: 3000,
  });
  try {
    await u.call("add_to_cart", { dish_id: "D0559", quantity });
    let quote = await u.call("preview_order");
    assert.equal(quote.total, quantity * 100);
    if (quantity === 21) {
      const confirmation_id = quote.confirmation_id;
      await u.call("place_order", { confirmation_id }, "RECONFIRM_REQUIRED");
      quote = await u.call("preview_order", {
        acknowledge_confirmation_id: confirmation_id,
      });
      assert.equal(quote.stage, 2);
      await u.call(
        "preview_order",
        { acknowledge_confirmation_id: confirmation_id },
        "CONFIRMATION_INVALID",
      );
    }
    assert.equal(await u.count(), 0);
    assert.equal(
      (await u.call("place_order", { confirmation_id: quote.confirmation_id }))
        .total,
      quantity * 100,
    );
    assert.equal(await u.count(), 1);
    console.log("Approval boundary passed", quantity * 100);
  } finally {
    await u.client.close();
  }
}
