import { pathToFileURL } from "node:url";
import express from "express";
import { db } from "./db.ts";
import { host, port } from "./config.ts";
import { configureRequests, serveWeb, errors } from "./http.ts";
import { authRoutes } from "./auth.ts";
import { commerceRoutes } from "./commerce/routes.ts";
import { conversationRoutes } from "./conversation/routes.ts";
import type { StartModel } from "./conversation/plan.ts";
import { mcpRoute } from "./mcp/server.ts";
import { reportRoutes } from "./report.ts";

export function createApp(model?: StartModel) {
  const app = express();
  configureRequests(app);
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
  commerceRoutes(app);
  serveWeb(app);
  app.use(errors);
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  createApp().listen(port, host, () =>
    console.log("Twiggy listening on " + port),
  );
