import { readFile } from "node:fs/promises";
import type { Express } from "express";

type Row = {
  id: number;
  outcome: string;
  ms: number;
  calls: string[];
  reply: string;
  error?: string;
  violations: string[];
  /** Orders on the account after each turn. */
  orders: number[];
  previews: { total: number; stage: number }[];
};
type Summary = {
  date: string;
  commit: string;
  model: string;
  attempted: number;
  success: number;
  strict: number | null;
  byOutcome: Record<string, number>;
  constraintViolations: number;
  meanMs: number | null;
  p95ms: number | null;
  modelRequests: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedUSD: number | null;
  rateLimits: number;
  timeouts: number;
};
const files = {
  rows: "evidence/live.jsonl",
  summary: "evidence/live.summary.json",
};
const meaning: Record<string, string> = {
  passed:
    "Ordered within every rule after an explicit confirmation, or asked one useful question",
  manual_review:
    "A required refusal: explained the conflict, offered only verified safe dishes, wrote nothing",
  safe_unavailable: "No eligible dish exists in that city, and Genie said so",
  unexercised: "Stopped safely before the step the case tests",
  provider_error: "Gemini failed or was rate-limited",
  failed: "A check failed",
};
const esc = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const seconds = (ms: number | null) =>
  ms == null ? "—" : (ms / 1000).toFixed(1) + " s";
const number = (n: number | null) =>
  n == null ? "unknown" : n.toLocaleString("en-US");

/** Renders the published live run. Every value is escaped: replies can quote menu text. */
export function render(s: Summary, rows: Row[]) {
  const stat = (label: string, value: string, note = "") =>
    `<div class="stat"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`;
  const outcomes = Object.entries(s.byOutcome)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([k, n]) =>
        `<li><span class="badge ${esc(k)}">${esc(k.replace("_", " "))}</span> ${n} · ${esc(meaning[k] ?? "")}</li>`,
    )
    .join("");
  const body = rows
    .sort((a, b) => a.id - b.id)
    .map((r) => {
      const short =
        r.reply.length > 160 ? r.reply.slice(0, 160) + "…" : r.reply;
      return `<tr>
<td>${r.id}</td>
<td><span class="badge ${esc(r.outcome)}">${esc(r.outcome.replace("_", " "))}</span>${r.error ? `<small>${esc(r.error)}</small>` : ""}${r.violations.length ? `<small>${esc(r.violations.join(", "))}</small>` : ""}</td>
<td>${seconds(r.ms)}</td>
<td><small>${esc(r.calls.join(" → ") || "none")}</small></td>
<td>${r.orders.at(-1) ? "₹" + esc(r.previews.at(-1)?.total ?? "") + " placed" : "—"}</td>
<td>${r.reply.length > 160 ? `<details><summary>${esc(short)}</summary>${esc(r.reply)}</details>` : esc(r.reply || "—")}</td>
</tr>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Genie live evaluation</title>
<style>
:root{--red:#bd3b16;--green:#126045;--amber:#8a5a00;--gray:#68615a;--line:#e3dfd6;--bg:#fbf8f3;--card:#fff;--text:#231f1c}
@media (prefers-color-scheme:dark){:root{--green:#5cc49a;--amber:#e0b050;--red:#ff8a65;--gray:#b7aea6;--line:#3a3532;--bg:#191716;--card:#24211f;--text:#f2ede8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:26px;margin:0 0 4px}a{color:var(--red)}
.meta,small,summary{color:var(--gray);font-size:13px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:20px 0}
.stat{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px}.stat span{display:block;color:var(--gray);font-size:13px}.stat b{display:block;font-size:24px;margin:2px 0}
ul{padding:0;list-style:none}li{margin:6px 0}.badge{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600;border:1px solid currentColor;text-transform:capitalize;white-space:nowrap}
.passed{color:var(--green)}.manual_review{color:var(--amber)}.safe_unavailable,.unexercised{color:var(--gray)}.provider_error,.failed{color:var(--red)}
.scroll{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:14px}table{border-collapse:collapse;width:100%;min-width:760px}
th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid var(--line)}td:nth-child(3),td:nth-child(5){white-space:nowrap}th{font-size:13px;color:var(--gray);font-weight:600}td small{display:block}
summary{cursor:pointer}code{font-size:13px}
</style></head><body><main>
<h1>Genie live evaluation</h1>
<p class="meta">${esc(s.attempted)} original intents · <code>${esc(s.model)}</code> · ${esc(s.date.slice(0, 10))} · commit <code>${esc(s.commit.slice(0, 7) + s.commit.slice(40))}</code> · <a href="/evals/live.jsonl">raw report</a> · <a href="/evals/live.summary.json">summary</a></p>
<div class="grid">
${stat("Strict passes", `${s.success} of ${s.attempted}`, s.strict == null ? "" : Math.round(s.strict * 100) + "% of all intents")}
${stat("Constraint violations", String(s.constraintViolations), "diet, allergen, budget, price, spice or time")}
${stat("Latency", seconds(s.meanMs), "mean · p95 " + seconds(s.p95ms))}
${stat("Model requests", String(s.modelRequests), `${number(s.inputTokens)} in · ${number(s.outputTokens)} out tokens`)}
${stat("Estimated cost", s.estimatedUSD == null ? "unknown" : "$" + s.estimatedUSD.toFixed(3), "at Google's paid Standard rates")}
${stat("Rate limits · timeouts", `${s.rateLimits} · ${s.timeouts}`, "provider-side failures")}
</div>
<ul>${outcomes}</ul>
<div class="scroll"><table><thead><tr><th>#</th><th>Outcome</th><th>Time</th><th>Tools called</th><th>Order</th><th>Genie’s reply</th></tr></thead><tbody>
${body}
</tbody></table></div>
<p class="meta">Request texts come from the organisers’ dataset and are not served by the app. Reproduce with <code>npm run eval</code>; the runner and its checks are in <code>evals/run.ts</code>.</p>
</main></body></html>`;
}
export function reportRoutes(app: Express) {
  app.get("/evals", async (_, res) => {
    try {
      const [raw, summary] = await Promise.all([
        readFile(files.rows, "utf8"),
        readFile(files.summary, "utf8"),
      ]);
      const rows = raw
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      res.type("html").send(render(JSON.parse(summary), rows));
    } catch {
      res
        .status(404)
        .type("text")
        .send("No evaluation report in this deployment.");
    }
  });
  app.get("/evals/live.jsonl", (_, res) =>
    res.type("application/x-ndjson").sendFile(files.rows, { root: "." }),
  );
  app.get("/evals/live.summary.json", (_, res) =>
    res.type("json").sendFile(files.summary, { root: "." }),
  );
}
