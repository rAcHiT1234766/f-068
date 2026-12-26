import pg from "pg";

export const db = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgresql://localhost:5432/twiggy",
  max: 10,
  connectionTimeoutMillis: 5000,
});
export type DB = pg.PoolClient;

export async function tx<T>(run: (c: DB) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const result = await run(c);
    await c.query("COMMIT");
    return result;
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
export const clock = { now: () => new Date() };
