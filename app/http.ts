import express from "express";
import { ZodError } from "zod";
import { origin, trustProxy } from "./config.ts";
import { Problem } from "./problem.ts";

export function acceptsGzip(req: express.Request) {
  return (
    req.headers["accept-encoding"] &&
    req.acceptsEncodings("gzip", "identity") === "gzip"
  );
}

const counters = new Map<string, { count: number; until: number }>();
export function limit(req: express.Request, max: number) {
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

export function configureRequests(app: express.Express) {
  app.disable("x-powered-by");
  app.enable("strict routing");
  if (trustProxy) app.set("trust proxy", 1);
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
}

export function serveWeb(app: express.Express) {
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
}

export const errors: express.ErrorRequestHandler = (err, req, res, next) => {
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
        err instanceof ZodError ? err.issues.map((i) => i.path.join(".")) : [],
    });
  } else
    res.status(500).json({
      code: "SERVER_ERROR",
      message: "Refresh to check the latest state.",
    });
};
