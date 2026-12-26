import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { RequestOptions } from "@modelcontextprotocol/sdk/shared/protocol.js";
import { mcpURL } from "../config.ts";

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
