export const port = Number(process.env.PORT ?? 8000);
export const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:8000";
export const mcpURL =
  process.env.MCP_BASE_URL ?? "http://127.0.0.1:" + port + "/mcp";

export const host = process.env.HOST ?? "127.0.0.1";
export const trustProxy = process.env.TRUST_PROXY === "1";
export const enableEvalToken = process.env.ENABLE_EVAL_TOKEN !== "false";
