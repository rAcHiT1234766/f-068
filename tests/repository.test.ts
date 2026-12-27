import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRepository } from "../scripts/check-repo.ts";

test("review packages keep configuration examples and exclude local state", () => {
  const examples = [
    ".env.example",
    ".env.test.example",
    "deploy.env.example",
    "evals/reports/live.jsonl",
  ];
  assert.deepEqual(
    checkRepository(examples, () => ""),
    [],
  );
  for (const file of [
    ".env",
    ".env.test",
    "deploy.env",
    ".local/db-test.env",
    "data/catalogue.zip",
    "web/dist/index.html",
    "evals/runs/debug.jsonl",
  ]) {
    assert.equal(checkRepository([file], () => "").length, 1, file);
  }
});

test("documentation links must resolve with the exact case in Git", () => {
  const files = ["README.md", "docs/guide.md", "docs/screenshots/cart.png"];
  const read = (file: string) =>
    file === "README.md"
      ? "[Guide](docs/guide.md#setup) [Images](docs/screenshots/) [Local](http://127.0.0.1:8000)"
      : "![Cart](screenshots/cart.png) [Home](../README.md)";
  assert.deepEqual(checkRepository(files, read), []);
  const problems = checkRepository(files, () => "[Missing](docs/Guide.md)");
  assert.equal(problems.length, 2);
  assert.match(problems[0], /docs\/Guide\.md/);
});
