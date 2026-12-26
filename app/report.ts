import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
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
type Review = {
  sha256: string;
  acceptedRefusals: number[];
  notes: Record<number, string>;
};
const files = {
  rows: "evals/reports/live.jsonl",
  summary: "evals/reports/live.summary.json",
  review: "evals/reports/live.review.json",
  retry: "evals/reports/retry-26.jsonl",
};
const meaning: Record<string, string> = {
  passed:
    "Ordered within every rule after an explicit confirmation, or asked one useful question",
  manual_review: "Refusal or alternative flagged for review by the runner",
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
export function render(s: Summary, rows: Row[], review?: Review) {
  const accepted = new Set(review?.acceptedRefusals);
  const reviewed = s.success + accepted.size;
  const reviewSummary = review
    ? `<h2>After review</h2>
<p><strong>${reviewed} of ${s.attempted} (${((100 * reviewed) / s.attempted).toFixed(1)}%)</strong> met the requested outcome. This includes ${accepted.size} refusals where the task allowed an explanation or a safe alternative. None changed the cart or placed an order.</p>
<p class="meta"><a href="/evals/live.review.json">Review notes</a> · <a href="/evals/retry-26.jsonl">Separate retry for case 26</a> · Both scores use only the original attempts.</p>`
    : "";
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
<td>${esc(r.id)}</td>
<td><span class="badge ${esc(r.outcome)}">${esc(r.outcome.replace("_", " "))}</span>${r.error ? `<small>${esc(r.error)}</small>` : ""}${r.violations.length ? `<small>${esc(r.violations.join(", "))}</small>` : ""}</td>
<td>${seconds(r.ms)}</td>
<td><small>${esc(r.calls.join(" → ") || "none")}</small></td>
<td>${r.orders.at(-1) ? "₹" + esc(r.previews.at(-1)?.total ?? "") + " placed" : "—"}</td>
<td>${r.reply.length > 160 ? `<details><summary>${esc(short)}</summary>${esc(r.reply)}</details>` : esc(r.reply || "—")}${review?.notes[r.id] ? `<small><strong>${accepted.has(r.id) ? "Refusal accepted" : "Review"}</strong> · ${esc(review.notes[r.id])}</small>` : ""}</td>
</tr>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Genie live evaluation</title>
<style>
:root{color-scheme:light dark;--link:#903619;--red:#ab183b;--green:#1c6949;--amber:#754008;--gray:#5f483b;--line:#eadfd4;--bg:#fffaf2;--card:#fffef9;--text:#322019;--focus:#823210}
@media (prefers-color-scheme:dark){:root{--link:#ffb793;--red:#ff9eae;--green:#95ddac;--amber:#ffd881;--gray:#efdbcb;--line:#4e3b31;--bg:#1f1713;--card:#2d221c;--text:#fff4e8;--focus:#fdc899}}
*{box-sizing:border-box}html{font-size:100%}body{margin:0;background:var(--bg);color:var(--text);font:1rem/1.55 "Atkinson Hyperlegible Next","Atkinson Hyperlegible",system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:70rem;margin:0 auto;padding:1.5rem 1rem 3rem}h1{font:600 1.75rem/1.2 Georgia,"Fraunces",serif;letter-spacing:-.01em;margin:0 0 .25rem}a{color:var(--link);text-underline-offset:.2em}:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.meta,small,summary{color:var(--gray);font-size:.875rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(17rem,100%),1fr));gap:.75rem;margin:1.25rem 0}
.stat{background:var(--card);border:1px solid var(--line);border-radius:.875rem;padding:.875rem}.stat span{display:block;color:var(--gray);font-size:.875rem}.stat b{display:block;font-size:1.5rem;margin:.125rem 0}
ul{padding:0;list-style:none}li{margin:.375rem 0}.badge{display:inline-block;border-radius:999px;padding:.05rem .6rem;font-size:.8125rem;font-weight:700;border:1px solid currentColor;text-transform:capitalize;white-space:nowrap}
.passed{color:var(--green)}.manual_review{color:var(--amber)}.safe_unavailable,.unexercised{color:var(--gray)}.provider_error,.failed{color:var(--red)}
.scroll{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:.875rem}table{border-collapse:collapse;width:100%;min-width:48rem}
th,td{text-align:left;vertical-align:top;padding:.625rem .75rem;border-bottom:1px solid var(--line)}td:nth-child(3),td:nth-child(5){white-space:nowrap}th{font-size:.875rem;color:var(--gray);font-weight:700}td small{display:block}
summary{cursor:pointer;min-height:1.5rem}code{font-size:.875rem}
</style></head><body><main>
<h1>Genie live evaluation</h1>
<p class="meta">${esc(s.attempted)} original intents · <code>${esc(s.model)}</code> · ${esc(s.date.slice(0, 10))} · commit <code>${esc(s.commit.slice(0, 7) + s.commit.slice(40))}</code> · <a href="/evals/live.jsonl">raw report</a> · <a href="/evals/live.summary.json">summary</a></p>
<div class="grid">
${stat("Automated passes", `${s.success} of ${s.attempted}`, s.strict == null ? "" : (s.strict * 100).toFixed(1) + "% of all intents")}
${stat("Constraint violations", String(s.constraintViolations), "diet, allergen, budget, price, spice or time")}
${stat("Latency", seconds(s.meanMs), "mean · p95 " + seconds(s.p95ms))}
${stat("Model requests", String(s.modelRequests), `${number(s.inputTokens)} in · ${number(s.outputTokens)} out tokens`)}
${stat("Estimated cost", s.estimatedUSD == null ? "unknown" : "$" + s.estimatedUSD.toFixed(3), "at Google's paid Standard rates")}
${stat("Rate limits · timeouts", `${s.rateLimits} · ${s.timeouts}`, "provider-side failures")}
</div>
<ul>${outcomes}</ul>
${reviewSummary}
<div class="scroll"><table><thead><tr><th>#</th><th>Outcome</th><th>Time</th><th>Tools called</th><th>Order</th><th>Genie’s reply</th></tr></thead><tbody>
${body}
</tbody></table></div>
<p class="meta">Request texts stay in the organisers’ dataset. Run <code>npm run eval</code> to repeat the evaluation. The runner and its checks are in <code>evals/run.ts</code>.</p>
</main></body></html>`;
}
export function reportRoutes(app: Express) {
  app.get("/evals", async (_, res) => {
    try {
      const [raw, summary, notes] = await Promise.all([
        readFile(files.rows, "utf8"),
        readFile(files.summary, "utf8"),
        readFile(files.review, "utf8").catch(() => ""),
      ]);
      const rows = raw
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      // A replacement live run needs a new review, even if the case IDs match.
      const review: Review | undefined = notes ? JSON.parse(notes) : undefined;
      const hash = createHash("sha256")
        .update(raw.replaceAll("\r\n", "\n"))
        .digest("hex");
      res
        .type("html")
        .send(
          render(
            JSON.parse(summary),
            rows,
            review?.sha256 === hash ? review : undefined,
          ),
        );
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
  app.get("/evals/live.review.json", (_, res) =>
    res.type("json").sendFile(files.review, { root: "." }),
  );
  app.get("/evals/retry-26.jsonl", (_, res) =>
    res.type("application/x-ndjson").sendFile(files.retry, { root: "." }),
  );
}
