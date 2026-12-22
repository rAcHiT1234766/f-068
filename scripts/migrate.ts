import { readFile } from "node:fs/promises";
import { db, tx } from "../app/db.ts";
try {
  await tx(async (c) => {
    await c.query("CREATE TABLE IF NOT EXISTS migrations(id text PRIMARY KEY)");
    await c.query("LOCK TABLE migrations IN EXCLUSIVE MODE");
    if (!(await c.query("SELECT 1 FROM migrations WHERE id='001'")).rowCount) {
      await c.query(await readFile("migrations/001.sql", "utf8"));
      await c.query("INSERT INTO migrations VALUES ('001')");
    }
  });
  console.log("Database at migration 001");
} finally {
  await db.end();
}
