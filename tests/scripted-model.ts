import { createInterface } from "node:readline";
const send = (name: string, args: object) =>
  console.log(JSON.stringify({ name, args }));
let step = 0,
  browse = false;
for await (const row of createInterface({ input: process.stdin })) {
  const value = JSON.parse(row);
  if (step++ === 0) {
    if (
      value.tools.some((t: { name: string }) =>
        ["place_order", "preview_order", "cancel_order"].includes(t.name),
      )
    )
      throw Error("Unsafe model authority");
    if (value.context.message === "approve from tool") {
      send("place_order", { confirmation_id: "invented" });
      continue;
    }
    // Like the live model, only list options unless the service marks an order turn.
    browse = value.context.mode !== "order";
    const dish = /^dish: (.+)$/.exec(value.context.message)?.[1];
    send("search_restaurants", dish ? { query: dish } : {});
  } else {
    if (
      JSON.stringify(value).includes("confirmation_id") ||
      JSON.stringify(value).includes("description")
    )
      throw Error("Unsafe context");
    if (browse) {
      console.log(JSON.stringify({ delta: "Here are the menu matches." }));
      console.log(JSON.stringify({ done: true }));
      break;
    }
    send("add_to_cart", { dish_id: value.items[0].dish_id });
  }
}
