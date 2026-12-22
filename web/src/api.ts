import type { Profile } from "../../app/validation.ts";
import type { Result } from "../../app/tools.ts";
export type Order = Result<"place_order">;
export type Preview = Omit<Result<"preview_order">, "confirmation_id">;
export const defaults: Profile = {
  city: "Bengaluru",
  diet: "veg",
  budget: 500,
  allergens: [],
  address: "",
  lat: null,
  lng: null,
  personalization: true,
};
export const money = (n: number) => "₹" + n.toLocaleString("en-IN");
export async function request<T>(
  path: string,
  data?: unknown,
  method = data === undefined ? "GET" : "POST",
): Promise<T> {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "X-Twiggy": "1", "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const body = await r.json();
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("expired"));
    throw Error(body.message || "Request failed. Try refreshing.");
  }
  return body;
}
export async function chat(
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: Record<string, unknown>) => void,
) {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Twiggy": "1" },
    body: JSON.stringify(body),
    signal,
  });
  if (!r.ok || !r.body) {
    if (r.status === 401) window.dispatchEvent(new Event("expired"));
    throw Error((await r.json()).message || "Refresh to reconnect.");
  }
  let finished = false,
    buffer = "",
    seq = 0,
    id = "";
  const stream = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await stream.read();
    if (done) break;
    buffer += value;
    const rows = buffer.split("\n");
    buffer = rows.pop()!;
    for (const row of rows) {
      if (!row) continue;
      const event = JSON.parse(row);
      if (!id) id = event.turn;
      if (
        !id ||
        event.turn !== id ||
        !Number.isInteger(event.seq) ||
        typeof event.type !== "string"
      )
        throw Error("Unexpected stream data.");
      if (event.seq <= seq) continue;
      if (event.seq !== ++seq)
        throw Error("Stream interrupted. Refresh to check the cart.");
      onEvent(event);
      if (event.type === "done") finished = true;
    }
  }
  if (!finished) throw Error("Connection lost. Refresh to check your basket.");
}
