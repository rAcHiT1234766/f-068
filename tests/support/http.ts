import { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { dataset } from "../../scripts/data.ts";

let server: Server,
  base: string,
  db: typeof import("../../app/db.ts").db,
  digest: typeof import("../../app/credentials.ts").digest,
  meals: typeof import("../../app/conversation/meals.ts");
export { base, db, meals };

const owners: string[] = [];
before(async () => {
  if (
    !process.env.DATABASE_URL ||
    !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")
  )
    throw Error("Expected test database");
  server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  process.env.MCP_BASE_URL = base + "/mcp";
  process.env.APP_ORIGIN = base;
  const { createApp } = await import("../../app/main.ts");
  const api = await import("../../app/db.ts");
  db = api.db;
  digest = (await import("../../app/credentials.ts")).digest;
  // 8:30 am in India keeps the reference dosa first. Tests needing another hour set it.
  meals = await import("../../app/conversation/meals.ts");
  meals.mealClock.now = () => new Date("2026-12-22T03:00:00Z");
  await (
    await import("../../scripts/seed.ts")
  ).seed(await dataset(["restaurants", "dishes"]));
  server.on(
    "request",
    createApp((signal) =>
      spawn(process.execPath, ["tests/scripted-model.ts"], {
        signal,
        stdio: ["pipe", "pipe", "ignore"],
      }),
    ),
  );
});
after(async () => {
  server?.close();
  if (owners.length)
    await db.query("DELETE FROM users WHERE id=ANY($1)", [owners]);
  await db?.end();
});
const headers = { "content-type": "application/json" };
export async function fresh(updates: object = {}) {
  const response = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers,
    body: JSON.stringify({
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanuts"],
      budget: 700,
      ...updates,
    }),
  });
  const { token } = await response.json();
  assert(token);
  const {
    rows: [{ owner }],
  } = await db.query("SELECT owner FROM sessions WHERE digest=$1", [
    digest(token),
  ]);
  owners.push(owner);
  const auth = { ...headers, Authorization: "Bearer " + token };
  const call = (path: string, body?: object) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
      headers: auth,
    });
  const data = async (path: string, body?: object) => {
    const r = await call("/api/" + path, body);
    assert.equal(r.status, 200);
    return r.json();
  };
  const turn = async (message: string, control?: object) => {
    const { id, revision } = await data("conversation");
    const res = await call("/api/chat", {
      message,
      conversation_id: id,
      revision,
      control,
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert(!text.includes("confirmation_id") && !text.includes(token));
    const events = text
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    assert.equal(events.at(-1).type, "done");
    assert(events.every((e, i) => e.seq === i + 1));
    return {
      calls: events.filter((e) => e.type === "tool_started").map((e) => e.name),
      preview: events.find((e) => e.type === "preview_ready")?.preview,
      error: events.find((e) => e.type === "error")?.code,
      reply: events
        .filter((e) => e.type === "assistant_delta")
        .map((e) => e.text)
        .join(""),
    };
  };
  return { owner, call, data, turn };
}
