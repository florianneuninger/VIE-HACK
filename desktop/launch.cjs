/** `npm run desktop`: gets Electron and a build if they are missing, then opens the app from this checkout. */
"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { electron } = require("./electron.cjs");

const root = path.resolve(__dirname, "..");
if (!fs.existsSync(path.join(root, ".next", "standalone", "scripts", "start.mjs"))) {
  console.log("First start: building. This takes about a minute.");
  const { status } = spawnSync(process.execPath, [path.join(root, "scripts", "build.mjs")], { cwd: root, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron(), [root, ...process.argv.slice(2)], { stdio: "inherit", env });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
