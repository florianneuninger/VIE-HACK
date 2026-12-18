// Desktop shell. Starts the local Next.js server from this checkout with the
// system node, then opens the workspace in a window. Everything stays on
// 127.0.0.1. State lives in ~/.vie/vie-hack, the same place `npm run dev` uses.
"use strict";

/** Product name. Keep in step with src/product.ts and package.json productName. */
const PRODUCT = "Crowd Controll";

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const DEV = process.env.VIE_DESKTOP_DEV === "1" || process.argv.includes("--dev");
const REBUILD = process.argv.includes("--rebuild");
const REPO_ROOT = resolveRepoRoot();
const VIE_HOME = path.join(os.homedir(), ".vie", "vie-hack");
const LOG_DIR = path.join(VIE_HOME, "logs");
const LOG_PATH = path.join(LOG_DIR, "desktop-server.log");
const START_TIMEOUT_MS = DEV ? 240_000 : 90_000;
const TAIL_LINES = 40;

let serverChild = null;
let serverPort = null;
let mainWindow = null;
let loadingWindow = null;
let quitting = false;
const tail = [];

/** The repository this app runs from. `electron .` passes it as the app path. */
function resolveRepoRoot() {
  if (process.env.VIE_REPO_ROOT && process.env.VIE_REPO_ROOT.length > 0) return process.env.VIE_REPO_ROOT;
  // A packaged .app carries the checkout path next to its main script.
  const baked = path.join(__dirname, "repo-root.json");
  try {
    const value = JSON.parse(fs.readFileSync(baked, "utf8")).repoRoot;
    if (typeof value === "string" && fs.existsSync(path.join(value, "package.json"))) return value;
  } catch {
    // No baked path: running from the checkout.
  }
  return path.resolve(__dirname, "..");
}

// ---------------------------------------------------------------- environment

const FALLBACK_DIRS = [
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  "/usr/local/bin",
  path.join(os.homedir(), ".local", "bin"),
  path.join(os.homedir(), ".npm-global", "bin"),
  path.join(os.homedir(), ".volta", "bin"),
  path.join(os.homedir(), ".bun", "bin"),
  "/usr/bin",
  "/bin",
  "/usr/sbin",
  "/sbin",
];

/** A Finder launch gets a bare PATH. Ask the login shell for the real one. */
function loginShellPath() {
  const shellBin = process.env.SHELL && fs.existsSync(process.env.SHELL) ? process.env.SHELL : "/bin/zsh";
  const marker = "__VIE_PATH__";
  for (const flags of [["-ilc"], ["-lc"]]) {
    try {
      const out = execFileSync(shellBin, [...flags, `printf '${marker}%s${marker}' "$PATH"`], {
        encoding: "utf8",
        timeout: 5000,
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, TERM: "dumb" },
      });
      const match = out.match(new RegExp(`${marker}(.*)${marker}`));
      if (match && match[1]) return match[1];
    } catch {
      // Try the next form, then fall back.
    }
  }
  return "";
}

function fullPath() {
  const seen = new Set();
  const dirs = [];
  const add = (value) => {
    for (const dir of (value || "").split(path.delimiter)) {
      if (dir && !seen.has(dir)) {
        seen.add(dir);
        dirs.push(dir);
      }
    }
  };
  add(loginShellPath());
  add(process.env.PATH);
  add(FALLBACK_DIRS.join(path.delimiter));
  // nvm keeps node outside the default dirs.
  const nvm = path.join(os.homedir(), ".nvm", "versions", "node");
  try {
    const versions = fs.readdirSync(nvm).sort().reverse();
    for (const version of versions) add(path.join(nvm, version, "bin"));
  } catch {
    // No nvm.
  }
  return dirs.join(path.delimiter);
}

function nodeVersionOk(bin) {
  try {
    const out = execFileSync(bin, ["-v"], { encoding: "utf8", timeout: 5000 }).trim();
    const [major, minor] = out.replace(/^v/, "").split(".").map(Number);
    return { ok: major > 22 || (major === 22 && minor >= 6), version: out };
  } catch {
    return { ok: false, version: null };
  }
}

/** The system node, version 22.6 or newer. Electron's own node is not used. */
function findNode(searchPath) {
  const tried = [];
  for (const dir of searchPath.split(path.delimiter)) {
    const candidate = path.join(dir, "node");
    if (!fs.existsSync(candidate)) continue;
    const check = nodeVersionOk(candidate);
    if (check.ok) return candidate;
    tried.push(`${candidate} (${check.version ?? "did not run"})`);
  }
  throw new Error(
    tried.length > 0
      ? `Node.js 22.6 or newer is required. Found: ${tried.join(", ")}.`
      : "Node.js 22.6 or newer is required, and no node was found on PATH. Install it from https://nodejs.org.",
  );
}

function onPath(searchPath, name) {
  return searchPath.split(path.delimiter).some((dir) => dir && fs.existsSync(path.join(dir, name)));
}

function serverEnv(searchPath, port) {
  const env = { ...process.env, PATH: searchPath, VIE_REPO_ROOT: REPO_ROOT, PORT: String(port) };
  // The desktop is the local tool. These switch the server to the published copy.
  for (const key of ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "CURSOR_APP_ID", "VERCEL", "ELECTRON_RUN_AS_NODE"]) {
    delete env[key];
  }
  env.NODE_ENV = DEV ? "development" : "production";
  env.NEXT_TELEMETRY_DISABLED = "1";
  return env;
}

// ---------------------------------------------------------------- logging

function openLog() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const stream = fs.createWriteStream(LOG_PATH, { flags: "a" });
  stream.write(`\n=== ${new Date().toISOString()} desktop start (${DEV ? "dev" : "production"}) in ${REPO_ROOT}\n`);
  return stream;
}

const log = openLog();

function record(text) {
  log.write(text);
  for (const line of String(text).split(/\r?\n/)) {
    if (line.trim().length === 0) continue;
    tail.push(line);
    if (tail.length > TAIL_LINES) tail.shift();
  }
}

// ---------------------------------------------------------------- build

function newestMtime(target) {
  let newest = 0;
  const walk = (entry) => {
    let stat;
    try {
      stat = fs.statSync(entry);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(entry)) {
        if (child === "node_modules" || child.startsWith(".")) continue;
        walk(path.join(entry, child));
      }
    } else if (stat.mtimeMs > newest) {
      newest = stat.mtimeMs;
    }
  };
  walk(target);
  return newest;
}

/** True when there is no production build, or the sources changed after it. */
function needsBuild() {
  const buildId = path.join(REPO_ROOT, ".next", "BUILD_ID");
  if (REBUILD || !fs.existsSync(buildId)) return true;
  const built = fs.statSync(buildId).mtimeMs;
  const sources = ["app", "src", "brand", "public", "cursor", "package.json", "next.config.ts", "package-lock.json"];
  return sources.some((name) => newestMtime(path.join(REPO_ROOT, name)) > built);
}

function run(nodeBin, args, env, label) {
  return new Promise((resolve, reject) => {
    record(`\n$ ${label}\n`);
    const child = spawn(nodeBin, args, { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => record(chunk.toString()));
    child.stderr.on("data", (chunk) => record(chunk.toString()));
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${label} failed with exit code ${code}.`))));
  });
}

async function prepare(nodeBin, env) {
  const nextBin = path.join(REPO_ROOT, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(nextBin)) {
    throw new Error(`Dependencies are missing. Run \`npm install\` in ${REPO_ROOT}, then start the app again.`);
  }
  if (!fs.existsSync(path.join(REPO_ROOT, "dist", "mcp.mjs"))) {
    showLoading("Building the agent tools…");
    await run(nodeBin, ["scripts/build-mcp.mjs"], env, "node scripts/build-mcp.mjs");
  }
  if (!DEV && needsBuild()) {
    showLoading("Building the workspace. The first start takes about a minute…");
    await run(nodeBin, ["scripts/build-mcp.mjs"], env, "node scripts/build-mcp.mjs");
    await run(nodeBin, [nextBin, "build"], { ...env, NODE_ENV: "production" }, "next build");
  }
  return nextBin;
}

// ---------------------------------------------------------------- server

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function startServer(nodeBin, nextBin, env, port) {
  const args = [nextBin, DEV ? "dev" : "start", "--hostname", "127.0.0.1", "--port", String(port)];
  record(`\n$ node ${args.join(" ")}\n`);
  const child = spawn(nodeBin, args, {
    cwd: REPO_ROOT,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => record(chunk.toString()));
  child.stderr.on("data", (chunk) => record(chunk.toString()));
  child.on("exit", (code, signal) => {
    record(`\nserver exited (code ${code}, signal ${signal})\n`);
    // Only the server this window depends on counts. A server stopped on purpose does not.
    if (serverChild !== child) return;
    serverChild = null;
    if (!quitting) void failed(new Error(`The workspace server stopped (exit code ${code ?? signal}).`));
  });
  return child;
}

function ping(port) {
  return new Promise((resolve) => {
    const request = http.get(
      { host: "127.0.0.1", port, path: "/api/control-plane/session", timeout: 4000 },
      (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      },
    );
    request.on("error", () => resolve(false));
    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(port) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!serverChild) throw new Error("The workspace server stopped while starting.");
    if (await ping(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`The workspace server did not answer within ${Math.round(START_TIMEOUT_MS / 1000)} seconds.`);
}

function stopServer() {
  const child = serverChild;
  serverChild = null;
  if (!child || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // Already gone.
    }
  }
  const timer = setTimeout(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }, 3000);
  timer.unref();
}

// ---------------------------------------------------------------- windows

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function page(body) {
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8"><title>${PRODUCT}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font: 14px/1.5 -apple-system, "Instrument Sans", system-ui, sans-serif; background: #f4f4f5; color: #1a1c21; display: flex; align-items: center; justify-content: center; height: 100vh; -webkit-app-region: drag; }
  @media (prefers-color-scheme: dark) { body { background: #17181b; color: #ececee; } .card { background: #1f2024 !important; border-color: #ffffff1f !important; } pre { background: #00000040 !important; } }
  .card { background: #fff; border: 1px solid #1a1c211a; border-radius: 16px; padding: 28px 32px; max-width: 640px; width: calc(100% - 64px); }
  h1 { font-size: 17px; font-weight: 500; letter-spacing: -0.01em; margin: 0 0 6px; }
  p { margin: 0; color: #8a8f95; }
  pre { margin: 16px 0 0; padding: 12px; background: #eaeaec; border-radius: 12px; font-size: 11px; max-height: 260px; overflow: auto; white-space: pre-wrap; -webkit-app-region: no-drag; user-select: text; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #1e4a55; margin-right: 8px; animation: pulse 1.2s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.25; } }
</style></head><body><div class="card">${body}</div></body></html>`)}`;
}

function showLoading(message) {
  const html = page(`<h1><span class="dot"></span>${escapeHtml(message)}</h1><p>The workspace runs on this computer, at 127.0.0.1.</p>`);
  if (!loadingWindow || loadingWindow.isDestroyed()) {
    loadingWindow = new BrowserWindow({
      width: 520,
      height: 220,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      title: PRODUCT,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    loadingWindow.once("ready-to-show", () => loadingWindow && !loadingWindow.isDestroyed() && loadingWindow.show());
  }
  void loadingWindow.loadURL(html);
}

function closeLoading() {
  if (loadingWindow && !loadingWindow.isDestroyed()) loadingWindow.close();
  loadingWindow = null;
}

function serverOrigin() {
  return `http://127.0.0.1:${serverPort}`;
}

function isOwnUrl(url) {
  try {
    return serverPort !== null && new URL(url).origin === serverOrigin();
  } catch {
    return false;
  }
}

function openOutside(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
      void shell.openExternal(parsed.toString());
    }
  } catch {
    // Not a URL.
  }
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    show: false,
    title: PRODUCT,
    ...(process.platform !== "darwin" ? { icon: path.join(__dirname, "icon.png") } : {}),
    backgroundColor: "#f4f4f5",
    ...(process.platform === "darwin" ? { titleBarStyle: "hidden", trafficLightPosition: { x: 16, y: 16 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [`--vie-version=${app.getVersion()}`],
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOwnUrl(url)) {
      void win.loadURL(url);
    } else {
      openOutside(url);
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!isOwnUrl(url)) {
      event.preventDefault();
      openOutside(url);
    }
  });
  win.webContents.on("did-finish-load", () => {
    const url = win.webContents.getURL();
    if (!isOwnUrl(url)) return;
    void win.webContents
      .executeJavaScript("typeof window.vie === 'object' && typeof window.vie.pickFolder === 'function'")
      .then((bridge) => record(`\nloaded: ${url} (bridge ${bridge ? "ready" : "missing"})\n`))
      .catch(() => record(`\nloaded: ${url}\n`));
  });
  win.webContents.on("did-fail-load", (_event, code, description, url) => {
    if (code !== -3) record(`\nload failed: ${url} (${code} ${description})\n`);
  });
  win.webContents.on("console-message", (event) => {
    if (event.level === "error") record(`renderer error: ${event.message}\n`);
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    record(`\nrenderer gone: ${details.reason}\n`);
    if (!quitting && details.reason !== "clean-exit") void win.loadURL(`${serverOrigin()}/workspace`);
  });
  win.once("ready-to-show", () => {
    closeLoading();
    win.show();
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });
  void win.loadURL(`${serverOrigin()}/workspace`);
  return win;
}

function navigate(pathname) {
  if (serverPort === null) return;
  if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createMainWindow();
  void mainWindow.loadURL(`${serverOrigin()}${pathname}`);
  mainWindow.show();
  mainWindow.focus();
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { label: "Setup…", accelerator: "Cmd+,", click: () => navigate("/workspace/setup") },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        { label: "Projects", accelerator: "CmdOrCtrl+Shift+P", click: () => navigate("/workspace") },
        { label: "Setup…", accelerator: isMac ? undefined : "Ctrl+,", click: () => navigate("/workspace/setup") },
        { type: "separator" },
        { label: "Open server log", click: () => void shell.openPath(LOG_PATH) },
        { label: "Open data folder", click: () => void shell.openPath(VIE_HOME) },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload", label: "Reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- bridge

function fromOwnPage(event) {
  const url = event.senderFrame?.url ?? event.sender.getURL();
  return isOwnUrl(url);
}

function registerBridge() {
  ipcMain.handle("vie:pickFolder", async (event) => {
    if (!fromOwnPage(event)) return null;
    const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const result = await dialog.showOpenDialog(owner, {
      title: "Choose a git checkout",
      buttonLabel: "Add project",
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });
  ipcMain.handle("vie:revealPath", async (event, target) => {
    if (!fromOwnPage(event) || typeof target !== "string" || !path.isAbsolute(target)) return;
    if (fs.existsSync(target)) shell.showItemInFolder(target);
  });
  ipcMain.handle("vie:openExternal", async (event, url) => {
    if (!fromOwnPage(event) || typeof url !== "string") return;
    openOutside(url);
  });
}

// ---------------------------------------------------------------- lifecycle

let failing = false;

async function failed(error) {
  if (failing || quitting) return;
  failing = true;
  record(`\nerror: ${error.message}\n`);
  closeLoading();
  const lines = tail.slice(-TAIL_LINES).join("\n");
  const html = page(
    `<h1>The workspace could not start</h1><p>${escapeHtml(error.message)}</p><pre>${escapeHtml(lines || "No server output.")}</pre><p style="margin-top:12px">Full log: ${escapeHtml(LOG_PATH)}</p>`,
  );
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : new BrowserWindow({ width: 760, height: 560, title: PRODUCT, webPreferences: { sandbox: true, contextIsolation: true } });
  mainWindow = win;
  await win.loadURL(html);
  win.show();
  const choice = await dialog.showMessageBox(win, {
    type: "error",
    message: "The workspace could not start.",
    detail: error.message,
    buttons: ["Try again", "Open log", "Quit"],
    defaultId: 0,
    cancelId: 2,
  });
  failing = false;
  if (choice.response === 0) {
    stopServer();
    await boot();
  } else if (choice.response === 1) {
    await shell.openPath(LOG_PATH);
    quitting = true;
    app.quit();
  } else {
    quitting = true;
    app.quit();
  }
}

async function boot() {
  try {
    showLoading(DEV ? "Starting the workspace in development mode…" : "Starting the workspace…");
    const searchPath = fullPath();
    const nodeBin = findNode(searchPath);
    record(`node: ${nodeBin}\n`);
    record(`on PATH: ${["git", "claude", "codex", "grok"].map((name) => `${name} ${onPath(searchPath, name) ? "yes" : "no"}`).join(", ")}\n`);
    const port = await freePort();
    const env = serverEnv(searchPath, port);
    const nextBin = await prepare(nodeBin, env);
    showLoading(DEV ? "Starting the workspace in development mode…" : "Starting the workspace…");
    serverChild = startServer(nodeBin, nextBin, env, port);
    await waitForServer(port);
    serverPort = port;
    record(`\nready: ${serverOrigin()}/workspace\n`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(`${serverOrigin()}/workspace`);
      closeLoading();
    } else {
      mainWindow = createMainWindow();
    }
  } catch (error) {
    await failed(error instanceof Error ? error : new Error(String(error)));
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName(PRODUCT);
  app.on("second-instance", () => {
    const win = mainWindow ?? loadingWindow;
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    const dockIcon = path.join(__dirname, "icon.png");
    if (process.platform === "darwin" && app.dock && fs.existsSync(dockIcon)) app.dock.setIcon(dockIcon);
    buildMenu();
    registerBridge();
    void boot();
    app.on("activate", () => {
      if (serverPort !== null && BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    quitting = true;
    stopServer();
  });

  process.on("exit", () => stopServer());
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      quitting = true;
      stopServer();
      app.quit();
    });
  }
}
