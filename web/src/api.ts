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

const fixes: Record<string, string> = {
  RATE_LIMITED:
    "Too many requests. Wait a minute before trying again, or browse the menu.",
  TURN_CONFLICT:
    "Another request is still finishing. Refresh to check your cart before sending anything else.",
  PROVIDER_ERROR:
    "Genie couldn’t finish the reply. Try again or browse the menu.",
  INTERRUPTED:
    "The reply was interrupted. Check your cart and orders before trying again.",
  INVALID_LOGIN:
    "The email and password don’t match. Check the address and re-enter your password.",
  EMAIL_TAKEN:
    "This email already has an account. Choose Sign in or use another email.",
  INVALID_RANGE:
    "These spice levels conflict. Remove the current spice limit before choosing a different range.",
  RESTAURANT_CONFLICT:
    "Your cart has dishes from another restaurant. Finish that order or remove its dishes before switching.",
  CART_CHANGED:
    "Your cart changed. Open Cart and check the latest quantities before trying again.",
  CONFIRMATION_EXPIRED:
    "The price hold expired. Open Cart and choose Review order to check the new total.",
  PREVIEW_LOST: "Open Cart and choose Review order to get a new total.",
  CONFIRMATION_INVALID:
    "This confirmation is no longer valid. Check Orders before reviewing your cart again.",
  CANCELLATION_WINDOW_CLOSED:
    "The cancellation period has ended. Open Orders to check the delivery status.",
};
export function explain(code: unknown, fallback: string) {
  return typeof code === "string" && Object.hasOwn(fixes, code)
    ? fixes[code]
    : fallback;
}
export function cartIssue(code: string, over: number) {
  switch (code) {
    case "BUDGET_EXCEEDED":
      return (
        "Your cart is " +
        money(over) +
        " over budget. Reduce a quantity or remove a dish."
      );
    case "CITY_MISMATCH":
      return "Your delivery city changed. Remove dishes from the previous city or correct your delivery city in Preferences.";
    case "ALLERGEN_CONFLICT":
      return "An item conflicts with your allergen exclusions. Remove it and choose a matching dish from the menu.";
    case "DIET_CONFLICT":
      return "Remove dishes that don’t match your selected diet.";
    case "RESTAURANT_CLOSED":
      return "This restaurant is closed. Remove its dishes and choose an open restaurant.";
    case "SPICE_CONFLICT":
      return "Remove dishes outside your selected spice range.";
    case "ETA_CONFLICT":
      return "Remove dishes that take longer than your delivery limit.";
    default:
      return "Remove dishes that no longer match your order limits, then review the cart again.";
  }
}
async function connect(url: string, init: RequestInit) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (init.signal?.reason?.name === "TimeoutError")
      throw Error(
        "The connection timed out. Check for updates before trying again.",
      );
    if (init.signal?.aborted) throw init.signal.reason ?? error;
    throw Error(
      url === "/api/chat"
        ? "Connection lost. Check your cart and orders before sending another request."
        : "Connection lost. Check your internet connection and try again.",
    );
  }
}
export async function request<T>(
  path: string,
  data?: unknown,
  method = data === undefined ? "GET" : "POST",
): Promise<T> {
  const r = await connect("/api/" + path, {
    method,
    headers: { "X-Twiggy": "1", "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  const body = await r.json().catch(() => {
    throw Error(
      "The server didn’t respond correctly. Refresh to check the latest changes.",
    );
  });
  if (!r.ok) {
    if (r.status === 401 && path !== "auth/login")
      window.dispatchEvent(new Event("expired"));
    if (body.code === "INVALID_INPUT" && body.fields?.includes("email"))
      throw Error("Enter a complete email address, such as name@example.com.");
    throw Error(
      explain(body.code, body.message || "Refresh the page and try again."),
    );
  }
  return body;
}
export async function chat(
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: Record<string, unknown>) => void,
) {
  const r = await connect("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Twiggy": "1" },
    body: JSON.stringify(body),
    signal,
  });
  if (!r.ok || !r.body) {
    if (r.status === 401) window.dispatchEvent(new Event("expired"));
    const body = await r.json().catch(() => ({}));
    throw Error(
      explain(
        body.code,
        body.message || "Refresh to reconnect and check the latest cart.",
      ),
    );
  }
  let finished = false,
    buffer = "",
    seq = 0,
    id = "";
  const stream = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await stream.read().catch((error) => {
      if (signal.aborted) throw signal.reason ?? error;
      throw Error(
        "Connection lost. Refresh and check Orders before submitting again.",
      );
    });
    if (done) break;
    buffer += value;
    const rows = buffer.split("\n");
    buffer = rows.pop()!;
    for (const row of rows) {
      if (!row) continue;
      let event;
      try {
        event = JSON.parse(row);
      } catch {
        throw Error(
          "The response was incomplete. Refresh and check your cart.",
        );
      }
      if (!id) id = event?.turn;
      if (
        !id ||
        !event ||
        finished ||
        event.turn !== id ||
        !Number.isInteger(event.seq) ||
        typeof event.type !== "string"
      )
        throw Error(
          "The response was incomplete. Refresh and check your cart.",
        );
      if (event.seq <= seq) continue;
      if (event.seq !== ++seq)
        throw Error("Stream interrupted. Refresh to check the cart.");
      onEvent(event);
      if (event.type === "done") finished = true;
    }
  }
  if (!finished)
    throw Error(
      "Connection lost. Check your cart and orders before sending another request.",
    );
}
