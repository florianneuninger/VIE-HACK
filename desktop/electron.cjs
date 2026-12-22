/** Finds the Electron program. npm can skip its download, so this makes up for it. */
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const folder = path.resolve(__dirname, "..", "node_modules", "electron");

function find() {
  try {
    const file = path.join(folder, "dist", fs.readFileSync(path.join(folder, "path.txt"), "utf8").trim());
    return fs.existsSync(file) ? file : null;
  } catch {
    return null;
  }
}

exports.electron = () => {
  if (!fs.existsSync(folder)) {
    console.error("Electron is not installed. Run `npm install` first.");
    process.exit(1);
  }
  if (!find()) {
    console.log("Downloading Electron…");
    spawnSync(process.execPath, [path.join(folder, "install.js")], { cwd: folder, stdio: "inherit" });
  }
  const file = find();
  if (file) return file;
  console.error("Electron could not be downloaded. Check the network, then try again.");
  process.exit(1);
};
