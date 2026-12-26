import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { Express } from "express";
import { z } from "zod";
import { principal } from "../credentials.ts";
import { db } from "../db.ts";
import { acceptsGzip } from "../http.ts";
import { usual } from "./history.ts";
import { listOrders } from "./orders.ts";
import { discover, run } from "./service.ts";
import type { Tool } from "./tools.ts";

const compress = promisify(gzip);

export function commerceRoutes(app: Express) {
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
    res.json(await listOrders(res.locals.user.owner));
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
}
