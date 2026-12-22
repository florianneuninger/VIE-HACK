/**
 * `npm run desktop:pack`: makes "Crowd Controll.app" in dist-desktop/. It carries its own server and needs nothing installed
 * but the coding agents. `-- --install` also copies it to ~/Applications.
 * It is signed for this computer only. To hand it to others, sign and notarize it with a developer account.
 */
"use strict";

const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { electron } = require("./electron.cjs");

const NAME = "Crowd Controll";
const root = path.resolve(__dirname, "..");
const target = path.join(root, "dist-desktop", `${NAME}.app`);

if (process.platform !== "darwin") {
  console.error("This makes a macOS app. On other systems use `npm run desktop`.");
  process.exit(1);
}
const source = path.resolve(electron(), "..", "..", "..");
const { status } = spawnSync(process.execPath, [path.join(root, "scripts", "build.mjs")], { cwd: root, stdio: "inherit" });
if (status !== 0) process.exit(status ?? 1);

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
// -c clones on APFS, so the copy is instant and takes no extra space.
const copy = (from, to) => execFileSync("cp", ["-Rc", from, to]);
copy(source, target);

const resources = path.join(target, "Contents", "Resources");
fs.rmSync(path.join(resources, "default_app.asar"), { force: true });
const shell = path.join(resources, "app");
fs.mkdirSync(shell);
for (const file of ["main.cjs", "preload.cjs", "where.html", "where.js"]) fs.copyFileSync(path.join(__dirname, file), path.join(shell, file));
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
fs.writeFileSync(path.join(shell, "package.json"), JSON.stringify({ name: "crowd-controll", productName: NAME, version, main: "main.cjs" }));
copy(path.join(root, ".next", "standalone"), path.join(resources, "server"));

// The icon, in every size macOS asks for.
const icons = fs.mkdtempSync(path.join(os.tmpdir(), "crowd-icons-"));
const set = path.join(icons, "icon.iconset");
fs.mkdirSync(set);
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) execFileSync("sips", ["-z", `${size * scale}`, `${size * scale}`, path.join(__dirname, "icon.png"), "--out", path.join(set, `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`)], { stdio: "ignore" });
}
execFileSync("iconutil", ["-c", "icns", set, "-o", path.join(resources, "electron.icns")]);
fs.rmSync(icons, { recursive: true });

const plist = path.join(target, "Contents", "Info.plist");
for (const [key, value] of [["CFBundleName", NAME], ["CFBundleDisplayName", NAME], ["CFBundleIdentifier", "ai.imploa.crowd-controll"], ["CFBundleShortVersionString", version], ["CFBundleVersion", version], ["CFBundleIconFile", "electron.icns"]]) {
  execFileSync("plutil", ["-replace", key, "-string", value, plist]);
}
// Changing the bundle breaks Electron's signature.
execFileSync("codesign", ["--force", "--deep", "--sign", "-", target], { stdio: "inherit" });
console.log(`\nMade ${target}`);

if (process.argv.includes("--install")) {
  const installed = path.join(os.homedir(), "Applications", `${NAME}.app`);
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  fs.rmSync(installed, { recursive: true, force: true });
  copy(target, installed);
  console.log(`Installed ${installed}`);
}
