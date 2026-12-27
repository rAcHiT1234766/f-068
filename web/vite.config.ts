import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { gzipSync } from "node:zlib";
export default defineConfig({
  root: "web",
  plugins: [
    react(),
    {
      name: "precompress-text",
      enforce: "post",
      // Compress after Vite replaces dynamic import preload markers.
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          for (const [fileName, asset] of Object.entries(bundle)) {
            if (!/\.(css|js)$/.test(fileName)) continue;
            this.emitFile({
              type: "asset",
              fileName: fileName + ".gz",
              source: gzipSync(
                asset.type === "chunk" ? asset.code : asset.source,
                {
                  level: 9,
                },
              ),
            });
          }
        },
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/mcp": "http://127.0.0.1:8000",
      "/ready": "http://127.0.0.1:8000",
    },
  },
});
