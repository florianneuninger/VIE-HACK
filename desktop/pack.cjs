// `npm run desktop:pack`: make a double-clickable "Crowd Controll.app" in dist-desktop/.
// The app holds only the Electron shell. It runs the workspace from this checkout,
// so keep the checkout where it is, and run `npm install` here first.
// `npm run desktop:pack -- --install` also copies it to ~/Applications.
"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const NAME = "Crowd Controll";
const BUNDLE_ID = "ai.imploa.crowd-controll";
const root = path.resolve(__dirname, "..");
const electronDir = path.join(root, "node_modules", "electron");
const source = path.join(electronDir, "dist", "Electron.app");
const outDir = path.join(root, "dist-desktop");
const target = path.join(outDir, `${NAME}.app`);

if (process.platform !== "darwin") {
  console.error("desktop:pack builds a macOS .app. On other systems use `npm run desktop`.");
  process.exit(1);
}
if (!fs.existsSync(source)) {
  console.log("Downloading Electron…");
  execFileSync(process.execPath, [path.join(electronDir, "install.js")], { cwd: electronDir, stdio: "inherit" });
}

fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
// -c clones on APFS, so the copy is instant and takes no extra space.
execFileSync("cp", ["-Rc", source, target]);

const contents = path.join(target, "Contents");
const resources = path.join(contents, "Resources");
fs.rmSync(path.join(resources, "default_app.asar"), { force: true });

const appDir = path.join(resources, "app");
fs.mkdirSync(appDir, { recursive: true });
for (const file of ["main.cjs", "preload.cjs", "icon.png"]) {
  fs.copyFileSync(path.join(__dirname, file), path.join(appDir, file));
}
// The Crowd Controll icon replaces Electron's own.
fs.copyFileSync(path.join(__dirname, "icon.icns"), path.join(resources, "electron.icns"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
fs.writeFileSync(
  path.join(appDir, "package.json"),
  `${JSON.stringify({ name: pkg.name, productName: NAME, version: pkg.version, main: "main.cjs" }, null, 2)}\n`,
);
fs.writeFileSync(path.join(appDir, "repo-root.json"), `${JSON.stringify({ repoRoot: root }, null, 2)}\n`);

const plist = path.join(contents, "Info.plist");
const set = (key, value) => execFileSync("/usr/libexec/PlistBuddy", ["-c", `Set :${key} ${value}`, plist]);
set("CFBundleName", NAME);
try {
  set("CFBundleDisplayName", NAME);
} catch {
  execFileSync("/usr/libexec/PlistBuddy", ["-c", `Add :CFBundleDisplayName string ${NAME}`, plist]);
}
set("CFBundleIdentifier", BUNDLE_ID);
set("CFBundleShortVersionString", pkg.version);
try {
  set("CFBundleIconFile", "electron.icns");
} catch {
  execFileSync("/usr/libexec/PlistBuddy", ["-c", "Add :CFBundleIconFile string electron.icns", plist]);
}

// Editing the bundle breaks Electron's signature. Sign it again for this machine.
execFileSync("codesign", ["--force", "--deep", "--sign", "-", target], { stdio: "inherit" });

console.log(`Built ${target}`);
console.log(`It runs the workspace from ${root}.`);

if (process.argv.includes("--install")) {
  const apps = path.join(os.homedir(), "Applications");
  fs.mkdirSync(apps, { recursive: true });
  const installed = path.join(apps, `${NAME}.app`);
  fs.rmSync(installed, { recursive: true, force: true });
  execFileSync("cp", ["-Rc", target, installed]);
  console.log(`Installed ${installed}`);
}
