import { spawn, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { db } from "../app/db.ts";
import { port } from "../app/config.ts";
import { createApp } from "../app/main.ts";

async function reachable() {
  try {
    await db.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
const bin = process.env.LOCAL_PG_BIN;
const current = await reachable();
const config = new URL(
  process.env.DATABASE_URL ?? "postgresql://localhost:5432/twiggy",
);
if (
  !current &&
  bin &&
  config.hostname === "127.0.0.1" &&
  existsSync(".pgdata/PG_VERSION")
) {
  const pg = spawn(
    join(bin, process.platform === "win32" ? "postgres.exe" : "postgres"),
    ["-D", resolve(".pgdata"), "-h", "127.0.0.1", "-p", config.port || "5432"],
    { stdio: "inherit", windowsHide: true },
  );
  pg.once("error", () =>
    console.error("Check LOCAL_PG_BIN and the local PostgreSQL installation."),
  );
  process.on("exit", () => {
    if (pg.exitCode === null)
      spawnSync(
        join(bin, process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl"),
        ["stop", "-D", resolve(".pgdata"), "-m", "fast", "-w"],
        { windowsHide: true },
      );
  });
  for (let tries = 0; tries < 40 && pg.exitCode === null; tries++) {
    await sleep(250);
    if (await reachable()) break;
  }
}
if (!(await reachable()))
  throw Error(
    "Start PostgreSQL and check DATABASE_URL in .env. See README.md.",
  );
if (!existsSync("web/dist/index.html")) throw Error("Run npm run build first.");
const app = createApp();
const server = app.listen(port, "127.0.0.1", () =>
  console.log("Twiggy is ready at http://127.0.0.1:" + port),
);
for (const event of ["SIGINT", "SIGTERM"])
  process.on(event, () => {
    server.close();
    server.closeAllConnections();
    void db.end().finally(() => process.exit(0));
  });
