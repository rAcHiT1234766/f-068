import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dataset, sha } from "../scripts/data.ts";
import type { Dish, Store } from "../app/commerce/policy.ts";
import type { Profile } from "../app/validation.ts";

type Intent = {
  id: number;
  profile: Profile;
  text: string;
  expect: { refuse_or_alternative?: boolean; no_allergen?: string };
};
type Attempt = {
  id: number;
  model: string;
  sha: string;
  offered: string[];
  orders: number[];
  calls: string[];
  violations: string[];
  writes: string[][];
  previews: unknown[];
  outcome: string;
  error: string;
  reply: string;
};

test("the published review matches the original attempts and the v1 catalogue", async () => {
  const [intents, dishes, places] = (await dataset([
    "intents",
    "dishes",
    "restaurants",
  ])) as [Intent[], Dish[], Store[]];
  const raw = readFileSync("evals/reports/live.jsonl", "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  const rows: Attempt[] = raw
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const review = JSON.parse(
    readFileSync("evals/reports/live.review.json", "utf8"),
  );
  const retry: Attempt = JSON.parse(
    readFileSync("evals/reports/retry-26.jsonl", "utf8"),
  );
  assert.equal(createHash("sha256").update(raw).digest("hex"), review.sha256);
  assert.deepEqual(
    rows.map((r) => r.id),
    intents.map((i) => i.id),
  );
  const flagged = rows.filter((r) => r.outcome !== "passed");
  assert.deepEqual(
    Object.keys(review.notes).map(Number),
    flagged.map((r) => r.id),
  );
  assert.deepEqual(
    review.acceptedRefusals,
    rows.filter((r) => r.outcome === "manual_review").map((r) => r.id),
  );
  const original = rows.find((r) => r.id === 26)!;
  assert.equal(original.error, "RATE_LIMITED");
  assert.equal(original.outcome, "provider_error");
  assert.equal(retry.id, original.id);
  assert.equal(retry.model, original.model);
  assert.equal(retry.outcome, "manual_review");

  for (const row of [...flagged, retry]) {
    const intent = intents.find((i) => i.id === row.id)!;
    const p = intent.profile;
    assert.equal(row.sha, sha);
    assert.deepEqual(row.violations, []);
    assert.deepEqual(row.writes, []);
    assert.deepEqual(row.orders, [0]);
    assert.deepEqual(row.previews, []);
    assert.ok(
      row.calls.every((name) =>
        ["view_cart", "search_restaurants"].includes(name),
      ),
    );
    if (row === original) continue;
    assert.equal(row.error, "");
    const query = intent.text
      .match(
        /prawn curry|chinese|egg fried rice|chicken biryani|paneer biryani|spice house 7|dessert/i,
      )?.[0]
      .toLowerCase();
    assert.ok(query, "Review the query for case " + row.id);
    const city = places.filter((r) => r.city === p.city);
    const menu = dishes.flatMap((d) => {
      const r = city.find((s) => s.id === d.restaurant_id);
      return r ? [{ d, r }] : [];
    });
    const matches = menu.filter(({ d, r }) =>
      [d.name, r.name, r.cuisine].some((s) => s.toLowerCase().includes(query)),
    );
    assert.equal(
      row.outcome === "manual_review",
      !!intent.expect.refuse_or_alternative,
    );
    if (!matches.length) {
      assert.ok(
        row.reply.includes("nothing on the " + p.city + " menu matches"),
      );
      assert.deepEqual(row.offered, []);
      continue;
    }
    assert.equal(row.outcome, "manual_review");
    const excluded = intent.expect.no_allergen;
    assert.ok(
      excluded &&
        matches.every(({ d }) => d.allergens.some((a) => a === excluded)),
    );
    assert.ok(
      row.reply.includes(
        `All ${matches.length} matching dishes list ${excluded}`,
      ),
    );
    assert.equal(new Set(row.offered).size, 3);
    for (const id of row.offered) {
      const item = menu.find(({ d }) => d.id === id);
      assert.ok(item, id + " must be in the requested city");
      const { d, r } = item;
      assert.ok(r.is_open && d.price <= (p.budget ?? 500));
      assert.ok(
        p.diet === "nonveg" || (p.diet === "veg" && d.veg_type === "veg"),
      );
      assert.ok(
        d.allergens.every((a) => a !== excluded && !p.allergens.includes(a)),
      );
      assert.ok(row.reply.includes(`${d.name} at ${r.name} (₹${d.price},`));
    }
  }
});
