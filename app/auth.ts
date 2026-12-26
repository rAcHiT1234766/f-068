import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, Response } from "express";
import { z } from "zod";
import { db, tx, type DB } from "./db.ts";
import { origin, enableEvalToken } from "./config.ts";
import { principal, token } from "./credentials.ts";
import { Problem } from "./problem.ts";
import { limit } from "./http.ts";
import { profile, type Profile } from "./validation.ts";
import { invalidate } from "./commerce/cart.ts";
import { run } from "./commerce/service.ts";

const login = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  password: z.string().min(10).max(200),
});
const register = login.extend({ profile });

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

export function authRoutes(app: Express) {
  if (enableEvalToken)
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
