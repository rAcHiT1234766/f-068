import { createInterface } from "node:readline";
const send = (name: string, args: object) =>
  console.log(JSON.stringify({ name, args }));
let step = 0,
  browse = false,
  message = "";
for await (const row of createInterface({ input: process.stdin })) {
  const value = JSON.parse(row);
  if (step++ === 0) {
    message = value.context.message;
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
    const dish = /^dish: ([^,]+)/.exec(value.context.message)?.[1];
    // An invented argument, like a live model inventing "servings".
    if (message.startsWith("bad args"))
      send("search_restaurants", { servings: 2 });
    else send("search_restaurants", dish ? { query: dish } : {});
  } else if (value.error) {
    send(
      "search_restaurants",
      message === "bad args twice" ? { servings: 3 } : {},
    );
  } else {
    if (
      JSON.stringify(value).includes("confirmation_id") ||
      JSON.stringify(value).includes("description")
    )
      throw Error("Unsafe context");
    if (message === "dish: masala dosa, provider timeout") {
      console.log(JSON.stringify({ error: "PROVIDER_ERROR" }));
      break;
    }
    if (browse) {
      console.log(JSON.stringify({ delta: "Here are the menu matches." }));
      console.log(JSON.stringify({ done: true }));
      break;
    }
    // Like the live model, prefer the best-rated dish offered over the list order.
    const best = value.items.reduce(
      (a: { rating: number }, b: { rating: number }) =>
        b.rating > a.rating ? b : a,
    );
    send("add_to_cart", { dish_id: best.dish_id });
  }
}
