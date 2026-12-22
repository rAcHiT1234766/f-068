import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { RequestOptions } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { Express } from "express";
import { principal } from "./auth.ts";
import { Problem, mcpURL } from "./db.ts";
import { input, output, descriptions, type Tool } from "./tools.ts";
import { run } from "./commerce.ts";
export function mcpRoute(app: Express) {
  app.all("/mcp", async (req, res) => {
    const { owner } = await principal(req, true);
    if (req.method !== "POST") {
      res.status(405).set("Allow", "POST").end();
      return;
    }
    const server = new McpServer({ name: "Twiggy", version: "1.0.0" });
    for (const name of Object.keys(input) as Tool[]) {
      server.registerTool(
        name,
        {
          description: descriptions[name],
          inputSchema: input[name],
          outputSchema: output[name],
        },
        async (args: unknown) => {
          try {
            const result = await run(owner, name, args);
            return {
              content: [
                { type: "text" as const, text: JSON.stringify(result) },
              ],
              structuredContent: result,
            };
          } catch (e) {
            const error =
              e instanceof Problem
                ? { code: e.code, message: e.message }
                : {
                    code: "TOOL_ERROR",
                    message: "Refresh the cart and check the request.",
                  };
            return {
              isError: true,
              content: [{ type: "text" as const, text: JSON.stringify(error) }],
            };
          }
        },
      );
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
}
export async function connect(
  raw: string,
  url = mcpURL,
  options?: RequestOptions,
) {
  const client = new Client({ name: "Genie", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: "Bearer " + raw } },
    }),
    options,
  );
  return client;
}
