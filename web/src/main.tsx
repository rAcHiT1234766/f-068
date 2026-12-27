import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/manrope";
import "./styles/index.css";
import "./lib/theme.ts";
import { App } from "./App.tsx";

const playground = new URLSearchParams(location.search).has("mcp");
const Playground = lazy(() => import("./features/mcp/Playground.tsx"));
if (playground) document.title = "MCP playground · Twiggy";
createRoot(document.getElementById("root")!).render(
  playground ? (
    <Suspense
      fallback={<main className="opening">Opening MCP playground…</main>}
    >
      <Playground />
    </Suspense>
  ) : (
    <App />
  ),
);
