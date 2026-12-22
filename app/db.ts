import pg from "pg";
import { createHash, randomBytes } from "node:crypto";
export const db = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgresql://localhost:5432/twiggy",
  max: 10,
  connectionTimeoutMillis: 5000,
});
export type DB = pg.PoolClient;
export const secret = () => randomBytes(32).toString("base64url");
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export class Problem extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 409) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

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
export const port = Number(process.env.PORT ?? 8000);
export const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:8000";
export const mcpURL =
  process.env.MCP_BASE_URL ?? "http://127.0.0.1:" + port + "/mcp";
