import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, Response, Request } from "express";
import { z } from "zod";
import {
  clock,
  db,
  digest,
  origin,
  Problem,
  secret,
  tx,
  type DB,
} from "./db.ts";
import { profile, type Profile } from "./validation.ts";
import { invalidate, run } from "./commerce.ts";
const login = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  password: z.string().min(10).max(200),
});
const register = login.extend({ profile });
const unauth = () => new Problem("UNAUTHORIZED", "Please sign in again.", 401);
const authHeader = /^Bearer ([A-Za-z0-9_-]{43})$/i;
function passwordHash(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    argon2(
      "argon2id",
      {
        message: password,
        nonce: Buffer.from(salt, "hex"),
        memory: 65536,
        passes: 3,
        parallelism: 1,
        tagLength: 32,
      },
      (err, hash) => (err ? reject(err) : resolve(hash)),
    ),
  );
}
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
async function account(
  c: DB,
  p: Profile,
  email?: string,
  hash?: string,
): Promise<string> {
  const {
    rows: [row],
  } = await c.query(
    "INSERT INTO users (profile,email,password_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id",
    [p, email, hash],
  );
  if (!row) throw new Problem("EMAIL_TAKEN", "Try signing in with this email.");
  await c.query("INSERT INTO carts(owner) VALUES ($1)", [row.id]);
  await c.query("INSERT INTO conversations(owner) VALUES ($1)", [row.id]);
  return row.id;
}
async function signIn(res: Response, id: string) {
  const raw = await tx((c) => token(c, id, "browser"));
  res.cookie("twiggy", raw, {
    httpOnly: true,
    sameSite: "strict",
    secure: origin.startsWith("https:"),
    maxAge: 86400000,
  });
  res.json({ ok: true });
}
const counters = new Map<string, { count: number; until: number }>();
export function limit(req: Request, max: number) {
  const key = req.path + req.ip;
  const now = Date.now();
  if (counters.size > 5000)
    for (const [k, v] of counters) if (v.until <= now) counters.delete(k);
  const prev = counters.get(key);
  if (!prev || prev.until <= now)
    counters.set(key, { count: 1, until: now + 60000 });
  else if (++prev.count > max)
    throw new Problem("RATE_LIMITED", "Try again in a minute.", 429);
}
export function authRoutes(app: Express) {
  if (process.env.ENABLE_EVAL_TOKEN !== "false")
    app.post("/api/eval/token", async (req, res) => {
      limit(req, 150);
      const p = profile.parse(req.body);
      res.json({
        token: await tx(async (c) => token(c, await account(c, p), "eval")),
      });
    });
  app.post("/api/auth/signup", async (req, res) => {
    limit(req, 12);
    const a = register.parse(req.body),
      salt = randomBytes(16).toString("hex");
    const hash =
      salt + ":" + (await passwordHash(a.password, salt)).toString("hex");
    await signIn(res, await tx((c) => account(c, a.profile, a.email, hash)));
  });
  app.post("/api/auth/login", async (req, res) => {
    limit(req, 20);
    const a = login.parse(req.body);
    const {
      rows: [u],
    } = await db.query("SELECT id,password_hash FROM users WHERE email=$1", [
      a.email,
    ]);
    const [salt, hash] = (
      u?.password_hash ?? "0".repeat(32) + ":" + "0".repeat(64)
    ).split(":");
    if (
      !timingSafeEqual(
        await passwordHash(a.password, salt),
        Buffer.from(hash, "hex"),
      ) ||
      !u
    )
      throw new Problem("INVALID_LOGIN", "Check your email and password.", 401);
    await signIn(res, u.id);
  });
  app.use("/api", async (req, res, next) => {
    res.locals.user = await principal(req);
    next();
  });
  app.post("/api/auth/logout", async (req, res) => {
    await db.query(
      "UPDATE sessions SET revoked=true WHERE digest=$1 OR (owner=$2 AND kind='internal')",
      [res.locals.user.digest, res.locals.user.owner],
    );
    res.clearCookie("twiggy").json({ ok: true });
  });
  app.get("/api/profile", async (req, res) => {
    const {
      rows: [u],
    } = await db.query("SELECT profile FROM users WHERE id=$1", [
      res.locals.user.owner,
    ]);
    res.json(u.profile);
  });
  app.put("/api/profile", async (req, res) => {
    const owner = res.locals.user.owner,
      p = profile.parse(req.body);
    await tx(async (c) => {
      await c.query(
        "UPDATE users SET profile=$2,version=version+1 WHERE id=$1",
        [owner, p],
      );
      await c.query("UPDATE carts SET version=version+1 WHERE owner=$1", [
        owner,
      ]);
      await invalidate(c, owner);
      await c.query(
        "UPDATE conversations SET state=jsonb_strip_nulls(jsonb_build_object('rules',state->'rules')), revision=revision+1,busy_until=NULL WHERE owner=$1",
        [owner],
      );
    });
    res.json({ profile: p, cart: await run(owner, "view_cart", {}) });
  });
}
