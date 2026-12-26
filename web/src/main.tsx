import { createRoot } from "react-dom/client";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/manrope";
import "./styles/index.css";
import "./lib/theme.ts";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
