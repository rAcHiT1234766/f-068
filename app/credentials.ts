import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { clock, db, tx, type DB } from "./db.ts";
import { Problem } from "./problem.ts";

export const secret = () => randomBytes(32).toString("base64url");
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");

const unauth = () => new Problem("UNAUTHORIZED", "Please sign in again.", 401);
const authHeader = /^Bearer ([A-Za-z0-9_-]{43})$/i;

export async function token(
  c: DB,
  owner: string,
  kind: "browser" | "eval" | "internal",
) {
  const raw = secret();
  await c.query(
    "INSERT INTO sessions (owner,digest,kind,expires_at) VALUES ($1,$2,$3,$4)",
    [
      owner,
      digest(raw),
      kind,
      new Date(
        +clock.now() +
          (kind === "internal" ? 120 : kind === "eval" ? 10800 : 86400) * 1000,
      ),
    ],
  );
  return raw;
}

export function issueInternalToken(owner: string) {
  return tx((c) => token(c, owner, "internal"));
}

export async function revokeInternalToken(owner: string, raw: string) {
  await db.query(
    "DELETE FROM sessions WHERE owner=$1 AND kind='internal' AND digest=$2",
    [owner, digest(raw)],
  );
}

export async function principal(req: Request, mcp = false) {
  const auth = req.headers.authorization;
  const raw = auth
    ? authHeader.exec(auth)?.[1]
    : mcp
      ? undefined
      : req.headers.cookie
          ?.split(/; */)
          .find((s) => s.startsWith("twiggy="))
          ?.slice(7);
  if (!raw) throw unauth();
  const {
    rows: [s],
  } = await db.query(
    "SELECT owner,kind,digest FROM sessions WHERE digest=$1 AND NOT revoked AND expires_at>$2",
    [digest(raw), clock.now()],
  );
  if (
    !s ||
    !(auth ? (mcp ? ["internal", "eval"] : ["eval"]) : ["browser"]).includes(
      s.kind,
    )
  )
    throw unauth();
  return s as { owner: string; kind: string; digest: string };
}
