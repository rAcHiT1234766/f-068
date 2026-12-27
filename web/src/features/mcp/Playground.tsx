import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  Play,
} from "lucide-react";
import type { Tool } from "../../../../app/commerce/tools.ts";
import { Logo } from "../../components/ui/Brand.tsx";
import { Action } from "../../components/ui/Action.tsx";
import {
  endpoint,
  examples,
  Expired,
  names,
  startSandbox,
  type Sandbox,
} from "./sandbox.ts";
import "./playground.css";

const help: Record<Tool, string> = {
  search_restaurants:
    "Find spicy vegetarian dishes under ₹300 with delivery in 30 minutes.",
  get_menu:
    "List dishes from a restaurant. Try a restaurant ID from your search.",
  add_to_cart: "Add a dish from your search to the sandbox cart.",
  view_cart: "Check the basket, delivery fees and remaining budget.",
  preview_order: "Review the exact total before placing a simulated order.",
  place_order: "Run preview_order first to fill in the confirmation ID.",
  track_order: "Place a simulated order first to fill in its order ID.",
  cancel_order:
    "Cancel a simulated order before the kitchen starts preparing it.",
};
const pretty = (data: unknown) => JSON.stringify(data, null, 2);

function CopyButton({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (status !== "Copied") return;
    const timer = setTimeout(() => setStatus(""), 2200);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <>
      <button
        className="quiet"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("Copied");
          } catch {
            setStatus("manual");
          }
        }}
      >
        {status === "Copied" ? (
          <Check size={16} aria-hidden />
        ) : (
          <Copy size={16} aria-hidden />
        )}
        <span aria-live="polite">{status === "Copied" ? status : label}</span>
      </button>
      {status === "manual" && (
        <label className="field">
          Select and copy manually
          <input readOnly value={value} onFocus={(e) => e.target.select()} />
        </label>
      )}
    </>
  );
}

export default function Playground() {
  const [sandbox, connect] = useState<Sandbox>();
  const [session, reset] = useState(0);
  const [pending, wait] = useState(false);
  const [error, fail] = useState("");
  function expire() {
    connect(undefined);
    reset((n) => n + 1);
    fail("The token expired. Generate a new token to start another sandbox.");
  }
  useEffect(() => {
    if (!sandbox) return;
    const timer = setTimeout(expire, 3 * 3600000);
    return () => clearTimeout(timer);
  }, [sandbox]);
  async function generate() {
    wait(true);
    fail("");
    try {
      connect(await startSandbox());
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="mcp">
      <header>
        <Logo />
        <a href="/">
          <ArrowLeft size={16} aria-hidden /> Back to Twiggy
        </a>
      </header>
      <h1>MCP playground</h1>
      <p>
        Try Twiggy’s ordering tools here or connect your own MCP client. The
        sandbox has a separate cart and simulates every order.
      </p>
      <section className="mcp-access" aria-label="Connection">
        <div>
          <h2>Server endpoint</h2>
          <code>{endpoint}</code>
          <CopyButton value={endpoint} label="Copy endpoint" />
        </div>
        <div>
          <h2>Sandbox token</h2>
          <span role="status">
            {sandbox
              ? `Connected · ${sandbox.tools.length} tools · Valid for 3 hours`
              : "Bengaluru · Vegetarian · ₹500 · No peanuts"}
          </span>
          {sandbox ? (
            <CopyButton value={sandbox.token} label="Copy token" />
          ) : (
            <Action className="primary" disabled={pending} onClick={generate}>
              <KeyRound size={16} aria-hidden />
              {pending ? "Connecting…" : "Generate sandbox token"}
            </Action>
          )}
        </div>
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        <details>
          <summary>
            <ChevronDown size={16} aria-hidden /> Connect an external client
          </summary>
          <ol>
            <li>
              Choose <strong>Streamable HTTP</strong> in your client and paste
              the server endpoint.
            </li>
            <li>
              Generate a token and copy it into the bearer token field. For a
              custom header, use{" "}
              <code>Authorization: Bearer &lt;token&gt;</code>.
            </li>
            <li>
              Connect, list tools and run <code>search_restaurants</code>. This
              client and the playground share the sandbox cart.
            </li>
          </ol>
          <p>
            Keep the token private. It expires after three hours. Reloading
            clears the playground’s copy.
          </p>
        </details>
      </section>
      <Tools key={session} sandbox={sandbox} expired={expire} />
    </main>
  );
}

function Tools({
  sandbox,
  expired,
}: {
  sandbox?: Sandbox;
  expired: () => void;
}) {
  const [name, select] = useState<Tool>("search_restaurants");
  const [drafts, edit] = useState<Partial<Record<Tool, string>>>({});
  const [pending, wait] = useState(false);
  const [error, fail] = useState("");
  const [result, show] = useState<{ body: string; ms: number }>();
  const [preview, review] = useState<{ id: string; question: string }>();
  const [order, track] = useState("");
  const definition = sandbox?.tools.find((tool) => tool.name === name);
  const sample =
    name === "place_order"
      ? { confirmation_id: preview?.id ?? "" }
      : name === "track_order" || name === "cancel_order"
        ? { ...examples[name], order_id: order }
        : examples[name];
  const input = drafts[name] ?? pretty(sample);
  function choose(tool: Tool) {
    select(tool);
    fail("");
    show(undefined);
  }
  async function run() {
    if (!sandbox || pending) return;
    fail("");
    show(undefined);
    let args;
    try {
      args = JSON.parse(input);
    } catch {
      fail("Enter valid JSON. Use double quotes around keys and text.");
      return;
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      fail("Enter a JSON object with curly braces.");
      return;
    }
    if (
      name === "place_order" &&
      (!preview || args.confirmation_id !== preview.id)
    ) {
      fail("Run preview_order and use its latest confirmation ID.");
      return;
    }
    if ((name === "cancel_order" || name === "track_order") && !args.order_id) {
      fail("Enter an order ID or run place_order first.");
      return;
    }
    wait(true);
    const start = performance.now();
    try {
      const data = await sandbox.call(name, args);
      if (name === "preview_order") {
        review({
          id: String(data.confirmation_id),
          question: String(data.question),
        });
        edit({ ...drafts, place_order: undefined });
      }
      if (name === "add_to_cart" || name === "place_order") review(undefined);
      if (name === "place_order") {
        track(String(data.order_id));
        edit({
          ...drafts,
          place_order: undefined,
          track_order: undefined,
          cancel_order: undefined,
        });
      }
      show({ body: pretty(data), ms: Math.round(performance.now() - start) });
    } catch (err) {
      if (err instanceof Expired) expired();
      else fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="mcp-tools" aria-label="Tool playground">
      <div className="mcp-list">
        <h2>
          Tools <span>{names.length}</span>
        </h2>
        {names.map((tool) => (
          <Action
            key={tool}
            disabled={pending}
            aria-pressed={name === tool}
            onClick={() => choose(tool)}
          >
            <code>{tool}</code>
            {name === tool && <Check size={16} aria-hidden />}
          </Action>
        ))}
      </div>
      <div className="mcp-editor">
        <label className="field mcp-chooser">
          Tool
          <select
            value={name}
            disabled={pending}
            onChange={(e) => choose(e.target.value as Tool)}
          >
            {names.map((tool) => (
              <option key={tool}>{tool}</option>
            ))}
          </select>
        </label>
        <h2>
          <code>{name}</code>
        </h2>
        <p>
          {name === "place_order" && preview ? preview.question : help[name]}
        </p>
        <div className="mcp-caption">
          <label htmlFor="mcp-input">Arguments (JSON)</label>
          <button
            className="text"
            disabled={pending}
            onClick={() => {
              edit({ ...drafts, [name]: undefined });
              choose(name);
            }}
          >
            Reset example
          </button>
        </div>
        <textarea
          id="mcp-input"
          rows={6}
          spellCheck={false}
          autoComplete="off"
          readOnly={pending}
          value={input}
          onChange={(e) => {
            edit({ ...drafts, [name]: e.target.value });
            fail("");
            show(undefined);
          }}
        />
        <div className="mcp-run">
          <Action
            className={name === "cancel_order" ? "quiet mcp-cancel" : "primary"}
            onClick={run}
            disabled={!sandbox || pending}
            reason={!sandbox ? "Generate a sandbox token first." : undefined}
          >
            <Play size={16} aria-hidden />
            {pending
              ? "Running…"
              : name === "place_order"
                ? "Confirm simulated order"
                : name === "cancel_order"
                  ? "Cancel simulated order"
                  : "Run tool"}
          </Action>
          {!sandbox && (
            <small>Generate a sandbox token above to run tools.</small>
          )}
          {definition && (
            <details className="mcp-schema" key={name}>
              <summary>Input schema</summary>
              <p>{definition.description}</p>
              <pre tabIndex={0}>{pretty(definition.inputSchema)}</pre>
            </details>
          )}
        </div>
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        <div className="mcp-caption">
          <h3>Response</h3>
          <span role="status">
            {result && "Success · " + result.ms + " ms"}
          </span>
        </div>
        {result ? (
          <pre tabIndex={0} aria-label="Tool response">
            {result.body}
          </pre>
        ) : (
          <p>
            {pending
              ? "Waiting for the server…"
              : "Run a tool to see its JSON response."}
          </p>
        )}
      </div>
    </section>
  );
}
