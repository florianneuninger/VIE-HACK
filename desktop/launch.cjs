// `npm run desktop`: make sure the Electron binary is downloaded, then start the app.
// npm can skip Electron's install script, which leaves the package without its binary.
"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const electronDir = path.join(root, "node_modules", "electron");

function binaryPath() {
  try {
    const relative = fs.readFileSync(path.join(electronDir, "path.txt"), "utf8").trim();
    const full = path.join(electronDir, "dist", relative);
    return fs.existsSync(full) ? full : null;
  } catch {
    return null;
  }
}

if (!fs.existsSync(electronDir)) {
  console.error("Electron is not installed. Run `npm install` first.");
  process.exit(1);
}

let bin = binaryPath();
if (!bin) {
  console.log("Downloading Electron (first run only)…");
  const result = spawnSync(process.execPath, [path.join(electronDir, "install.js")], { cwd: electronDir, stdio: "inherit" });
  bin = result.status === 0 ? binaryPath() : null;
  if (!bin) {
    console.error("Electron could not be downloaded. Check the network, then run `npm run desktop` again.");
    process.exit(1);
  }
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(bin, [root, ...process.argv.slice(2)], { stdio: "inherit", env });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
