import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = String((listener.address() as AddressInfo).port);
const base = "http://127.0.0.1:" + port;
listener.close();
await once(listener, "close");
const launch = () =>
  spawn(process.execPath, ["app/main.ts"], {
    env: {
      ...process.env,
      PORT: port,
      HOST: "127.0.0.1",
      MCP_BASE_URL: base + "/mcp",
    },
    windowsHide: true,
  });
let child = launch();
let bearer = "";
async function api(route: string, data?: object) {
  const r = await fetch(base + "/api/" + route, {
    method: data ? "POST" : "GET",
    body: JSON.stringify(data),
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: "Bearer " + bearer } : {}),
    },
  });
  assert.equal(r.status, 200);
  return r.json();
}
try {
  await once(child.stdout, "data");
  bearer = (await api("eval/token", { diet: "veg", city: "Bengaluru" })).token;
  await api("cart/items", { dish_id: "D0001" });
  const { confirmation_id } = await api("orders/preview", {});
  const receipt = await api("orders", { confirmation_id });
  assert.equal(receipt.status, "PLACED");
  child.kill();
  await once(child, "exit");
  await sleep(15500);
  child = launch();
  await once(child.stdout, "data");
  const order = await api("orders/" + receipt.order_id);
  assert.equal(order.status, "ACCEPTED");
  assert.equal(order.total, 343);
  assert.equal(
    (await api("orders/" + receipt.order_id + "/cancel", {})).status,
    "CANCELLED",
  );
  console.log(
    "Recovered checkout and progressed PLACED to ACCEPTED across service restart. Cancellation passed.",
  );
} finally {
  child.kill();
}
