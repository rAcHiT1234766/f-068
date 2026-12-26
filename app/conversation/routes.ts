import { randomUUID } from "node:crypto";
import type { Express, Response } from "express";
import { limit } from "../http.ts";
import { runTurn } from "./engine.ts";
import { turn } from "./input.ts";
import type { StartModel } from "./plan.ts";
import { beginTurn, readConversation } from "./session.ts";
import type { Emit } from "./state.ts";

function eventWriter(res: Response): Emit {
  const turn = randomUUID();
  let seq = 0;
  res.set({
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  return (type, data = {}) => {
    if (!res.destroyed)
      res.write(JSON.stringify({ ...data, type, turn, seq: ++seq }) + "\n");
  };
}

export function conversationRoutes(app: Express, model?: StartModel) {
  app.get("/api/conversation", async (_, res) => {
    res.json(await readConversation(res.locals.user.owner));
  });
  app.post("/api/chat", async (req, res) => {
    limit(req, 90);
    const owner: string = res.locals.user.owner;

    const input = turn.parse(req.body);
    const session = await beginTurn(owner, input);
    const emit = eventWriter(res);
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    const timeout = setTimeout(() => abort.abort(), 50000);

    try {
      await runTurn(owner, input, session, emit, abort.signal, model);
    } finally {
      clearTimeout(timeout);
      res.end();
    }
  });
}
