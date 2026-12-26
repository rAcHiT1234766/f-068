import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { StartModel } from "./plan.ts";
import { conversationRoutes } from "./turns.ts";
import express from "express";
import { ZodError, z } from "zod";
import { authRoutes, principal } from "./auth.ts";
import { db, origin, port, Problem, tx } from "./db.ts";
import { discover, run, status } from "./commerce.ts";
import { mcpRoute } from "./mcp.ts";
import { usual } from "./history.ts";
import { reportRoutes } from "./report.ts";
import type { Tool } from "./tools.ts";
const compress = promisify(gzip);
function acceptsGzip(req: express.Request) {
  return (
    req.headers["accept-encoding"] &&
    req.acceptsEncodings("gzip", "identity") === "gzip"
  );
}
export function createApp(model?: StartModel) {
  const app = express();
  app.disable("x-powered-by");
  app.enable("strict routing");
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    if (req.headers.origin && req.headers.origin !== origin)
      throw new Problem("FORBIDDEN", "Invalid Origin.", 403);
    if (
      req.headers.cookie &&
      !req.headers.authorization &&
      req.method !== "GET" &&
      req.path.startsWith("/api/") &&
      req.headers["x-twiggy"] !== "1"
    )
      throw new Problem("FORBIDDEN", "Missing browser request header.", 403);
    next();
  });
  app.use(express.json({ limit: "64kb" }));
  app.get("/health", (_, res) => {
    res.json({ ok: true });
  });
  app.get("/ready", async (_, res) => {
    try {
      const {
        rows: [row],
      } = await db.query(
        "SELECT (SELECT count(*) FROM dishes)=3000 AND (SELECT count(*) FROM restaurants)=120 AND EXISTS(SELECT 1 FROM migrations WHERE id='001') AS ready",
      );
      res.status(row.ready ? 200 : 503).json({
        ...row,
        model: process.env.GEMINI_API_KEY
          ? (process.env.GEMINI_MODEL ?? null)
          : null,
      });
    } catch {
      res.status(503).json({ ready: false });
    }
  });
  mcpRoute(app);
  authRoutes(app);
  conversationRoutes(app, model);
  reportRoutes(app);
  const routes: Record<string, Tool> = {
    "/restaurants": "search_restaurants",
    "/restaurants/:restaurant_id/menu": "get_menu",
    "/cart/items": "add_to_cart",
    "/orders/preview": "preview_order",
    "/orders": "place_order",
    "/orders/:order_id/cancel": "cancel_order",
  };
  for (const [path, name] of Object.entries(routes))
    app.post("/api" + path, async (req, res) => {
      const body = z.record(z.string(), z.unknown()).parse(req.body ?? {});
      res.json(
        await run(
          res.locals.user.owner,
          name,
          { ...body, ...req.params },
          true,
        ),
      );
    });
  app.get("/api/discover", async (req, res) => {
    const body = JSON.stringify(await discover(res.locals.user.owner));
    res.vary("Accept-Encoding").type("json");
    if (body.length >= 1024 && acceptsGzip(req)) {
      const compressed = await compress(body);
      res.set("Content-Encoding", "gzip").send(compressed);
    } else res.send(body);
  });
  app.get("/api/cart", async (_, res) => {
    res.json(await run(res.locals.user.owner, "view_cart", {}, true));
  });
  // A repeat dish from completed orders, re-checked now. Offered only; never ordered.
  app.get("/api/usual", async (_, res) => {
    const owner: string = res.locals.user.owner;
    const {
      rows: [u],
    } = await db.query("SELECT profile FROM users WHERE id=$1", [owner]);
    const item = u.profile.personalization
      ? await usual(owner, (name, args) => run(owner, name, args, true), {})
      : undefined;
    res.json({ item: item ?? null });
  });
  app.get("/api/orders", async (_, res) => {
    const uid = res.locals.user.owner;
    res.json(
      await tx(async (c) => {
        const ids = await c.query(
          "SELECT id FROM orders WHERE owner=$1 ORDER BY placed_at DESC LIMIT 30",
          [uid],
        );
        const orders = [];
        for (const row of ids.rows) orders.push(await status(c, uid, row.id));
        return orders;
      }),
    );
  });
  app.get("/api/orders/:order_id", async (req, res) => {
    res.json(await run(res.locals.user.owner, "track_order", req.params));
  });
  app.get("/api/orders/:order_id/events", async (req, res) => {
    let last = "";
    while (!res.destroyed) {
      const { owner } = await principal(req);
      const o = await run(owner, "track_order", req.params);
      if (!last)
        res.set({
          "Content-Type": "text/event-stream",
          "X-Accel-Buffering": "no",
        });
      if (last !== o.status) res.write("data: " + JSON.stringify(o) + "\n\n");
      if (["DELIVERED", "CANCELLED"].includes(o.status)) break;
      last = o.status;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    res.end();
  });
  app.use("/api", (_, res) => {
    res.status(404).json({ code: "NOT_FOUND" });
  });
  // Only Vite's fingerprinted public files can be reused across sessions.
  // The HTML shell, API and streamed turns keep the no-store default.
  app.get(
    /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css|webp|woff2)$/,
    (req, res, next) => {
      const file = req.path.slice("/assets/".length);
      const text = /\.(js|css)$/.test(file);
      if (text) res.vary("Accept-Encoding");
      const zipped = text && acceptsGzip(req);
      res.sendFile(
        file + (zipped ? ".gz" : ""),
        {
          root: "web/dist/assets",
          headers: {
            "Cache-Control": "public, max-age=31536000, immutable",
            ...(zipped && {
              "Content-Encoding": "gzip",
              "Content-Type": file.endsWith(".js")
                ? "text/javascript"
                : "text/css",
            }),
          },
        },
        (err) => {
          if (err)
            next("status" in err && err.status === 404 ? undefined : err);
        },
      );
    },
  );
  app.use(express.static("web/dist"));
  const errors: express.ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof Problem) {
      if (err.status === 401) res.set("WWW-Authenticate", "Bearer");
      res.status(err.status).json({ code: err.code, message: err.message });
    } else if (err instanceof ZodError || err instanceof SyntaxError) {
      res.status(400).json({
        code: "INVALID_INPUT",
        message: "Check the fields and try again.",
        fields:
          err instanceof ZodError
            ? err.issues.map((i) => i.path.join("."))
            : [],
      });
    } else
      res.status(500).json({
        code: "SERVER_ERROR",
        message: "Refresh to check the latest state.",
      });
  };
  app.use(errors);
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  createApp().listen(port, process.env.HOST ?? "127.0.0.1", () =>
    console.log("Twiggy listening on " + port),
  );
