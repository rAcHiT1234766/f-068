import { z } from "zod";
import { pathToFileURL } from "node:url";
import { restaurant, dish } from "../app/validation.ts";
import { db, tx } from "../app/db.ts";
import { dataset } from "./data.ts";
import assert from "node:assert/strict";
export async function seed(sources: unknown[]) {
  const stores = z.array(restaurant).length(120).parse(sources[0]);
  const menu = z.array(dish).length(3000).parse(sources[1]);
  const rids = new Set(stores.map((r) => r.id)),
    dids = new Set(menu.map((d) => d.id));
  for (let n = 1; n <= 120; n++)
    assert(
      rids.has("R" + String(n).padStart(3, "0")),
      "Missing restaurant " + n,
    );
  for (let n = 1; n <= 3000; n++)
    assert(dids.has("D" + String(n).padStart(4, "0")), "Missing dish " + n);
  assert(
    menu.every((d) => rids.has(d.restaurant_id)),
    "Orphan dish",
  );
  assert(
    stores.every(
      (s) => menu.filter((d) => s.id === d.restaurant_id).length === 25,
    ),
    "Expected 25 dishes per restaurant",
  );
  assert(
    stores.every((s) => stores.filter((r) => s.city === r.city).length === 20),
    "Expected 20 restaurants per city",
  );
  await tx(async (c) => {
    for (const [table, rows] of [
      ["restaurants", stores],
      ["dishes", menu],
    ] as const) {
      const updates = Object.keys(rows[0])
        .filter((k) => k !== "id")
        .map((k) => k + "=excluded." + k)
        .join(",");
      await c.query(
        "INSERT INTO " +
          table +
          " SELECT * FROM jsonb_populate_recordset(NULL::" +
          table +
          ",$1::jsonb) ON CONFLICT(id) DO UPDATE SET " +
          updates,
        [JSON.stringify(rows)],
      );
    }
  });
  return {
    restaurants: rids.size,
    open: stores.filter((s) => s.is_open).length,
    dishes: dids.size,
    jain: menu.filter((d) => d.jain_friendly).length,
    zeroSpice: menu.filter((d) => !d.spice_level).length,
    distinctNames: new Set(menu.map((d) => d.restaurant_id + d.name)).size,
    allergens: [...new Set(menu.flatMap((d) => d.allergens))].sort(),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(
      await seed(
        await dataset(
          ["restaurants", "dishes"],
          process.argv.includes("--download"),
        ),
      ),
    );
  } finally {
    await db.end();
  }
}
