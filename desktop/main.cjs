/**
 * The desktop app. A window on Crowd Controll that either runs its own server on this computer,
 * or opens a team's server and, if asked to, lets this computer run agents for it.
 */
"use strict";

const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const NAME = "Crowd Controll";
const LOCAL = "local";
// Packed, the server travels along. In a checkout it is the last build.
const SERVER = [path.join(process.resourcesPath, "server"), path.join(__dirname, "..", ".next", "standalone")].find((folder) => fs.existsSync(path.join(folder, "server.js")));

app.setName(NAME);
if (process.env.CROWD_DESKTOP_DATA) app.setPath("userData", process.env.CROWD_DESKTOP_DATA);

let win = null;
/** The only page that may talk to this process. */
let origin = null;
let local = null;
let link = null;
let quitting = false;
let working = 0;

// ------------------------------------------------------------------ what it remembers

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
function settings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
  } catch {
    return {};
  }
}
function remember(patch) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify({ ...settings(), ...patch }, null, 2));
}

// ------------------------------------------------------------------ programs it runs

/** Electron doubles as Node, so nobody has to install it. */
function node(args, env = {}) {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let said = "";
  const keep = (chunk) => (said = (said + chunk).slice(-4000));
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.said = () => said.trim();
  return child;
}

function startLocal() {
  if (local) return local.address;
  if (!SERVER) return Promise.reject(new Error("The server is missing. Run `npm run build` first."));
  const child = node([path.join(SERVER, "scripts", "start.mjs"), "--quiet"]);
  const mine = { child, address: null };
  mine.address = new Promise((done, fail) => {
    child.once("message", (message) => done(message.url));
    child.once("error", fail);
    child.once("exit", (code) => {
      // A server that was running already is just as good, and stays when this app closes.
      if (local === mine) local = code === 0 ? local : null;
      fail(new Error(child.said() || `The server stopped (code ${code}).`));
      if (code !== 0 && !quitting && origin?.startsWith("http://localhost")) void trouble(new Error(child.said() || "The server stopped."));
    });
  });
  local = mine;
  return mine.address;
}

const linkHome = (address) => path.join(os.homedir(), ".crowdcontroll", "teams", new URL(address).host.replace(/[^\w.-]/g, "-"));

/** Keeps this computer connected to a team's server while the app is open. */
function connect(address, code) {
  link?.child.kill();
  const home = linkHome(address);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const child = node([path.join(SERVER, "public", "crowd.mjs"), "connect", ...(code ? [address, code] : [])], { CROWD_HOME: home });
  const mine = { child };
  link = mine;
  return new Promise((done, fail) => {
    child.stdout.on("data", (chunk) => /Connected\./.test(String(chunk)) && done());
    child.once("exit", (exit) => {
      if (link === mine) link = null;
      fail(new Error(child.said() || `It stopped (code ${exit}).`));
    });
  });
}

// ------------------------------------------------------------------ the window

function show() {
  if (win) return win;
  const { bounds } = settings();
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    ...bounds,
    minWidth: 420,
    minHeight: 560,
    title: NAME,
    backgroundColor: "#f3f3f4",
    show: false,
    ...(process.platform === "darwin" ? { titleBarStyle: "hidden", trafficLightPosition: { x: 18, y: 18 } } : { icon: path.join(__dirname, "icon.png"), autoHideMenuBar: true }),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.once("ready-to-show", () => win?.show());
  win.on("close", () => remember({ bounds: win.getNormalBounds() }));
  win.on("closed", () => (win = null));
  const outside = (url) => /^https?:/.test(url) && void shell.openExternal(url);
  win.webContents.setWindowOpenHandler(({ url }) => (outside(url), { action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (origin && new URL(url).origin === origin) return;
    event.preventDefault();
    outside(url);
  });
  return win;
}

async function open(address) {
  origin = new URL(address).origin;
  await show().loadURL(address);
}

function ask(problem = "") {
  origin = null;
  return show().loadFile(path.join(__dirname, "where.html"), { query: { problem, team: settings().team ?? "" } });
}

async function trouble(error) {
  if (quitting) return;
  await ask(error.message.split("\n").slice(-6).join("\n"));
}

async function go(where) {
  try {
    if (where === LOCAL) await open(await startLocal());
    else {
      const url = new URL(/^https?:\/\//.test(where) ? where : `https://${where}`);
      if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("That address is not encrypted. It has to start with https://.");
      const answer = await fetch(`${url.origin}/api/health`, { signal: AbortSignal.timeout(10_000) }).then((response) => response.json(), () => null);
      if (!answer?.ok) throw new Error(`There is no Crowd Controll at ${url.host}.`);
      remember({ team: url.origin });
      await open(url.origin);
      if (fs.existsSync(path.join(linkHome(url.origin), "link.json"))) connect(url.origin).catch(() => {});
      where = url.origin;
    }
    remember({ where });
  } catch (error) {
    // A page that was replaced while it loaded is not a problem.
    if (error.code !== "ERR_ABORTED") await trouble(error);
  }
}

// ------------------------------------------------------------------ what the page may ask for

const fromPage = (event) => event.senderFrame === win?.webContents.mainFrame && origin !== null && new URL(event.senderFrame.url).origin === origin;
const fromStart = (event) => event.senderFrame === win?.webContents.mainFrame && event.senderFrame.url.startsWith("file:");

ipcMain.handle("crowd:go", (event, where) => (fromStart(event) ? go(String(where)) : undefined));
ipcMain.on("crowd:status", (event, status) => {
  if (!fromPage(event)) return;
  working = Number(status?.working) || 0;
  app.setBadgeCount(Number(status?.turns) || 0);
});
ipcMain.on("crowd:notify", (event, note) => {
  if (!fromPage(event) || win.isFocused()) return;
  const notification = new Notification({ title: String(note?.title ?? NAME).slice(0, 100), body: String(note?.body ?? "").slice(0, 300) });
  notification.on("click", () => {
    show().show();
    if (typeof note?.path === "string" && note.path.startsWith("/")) win.webContents.send("crowd:open", note.path);
  });
  notification.show();
});
ipcMain.handle("crowd:connect", async (event, code) => {
  if (!fromPage(event) || !/^[\w-]{4,40}$/.test(String(code))) throw new Error("Not allowed.");
  const { response } = await dialog.showMessageBox(win, {
    type: "question",
    message: `Let ${new URL(origin).host} run agents on this computer?`,
    detail: "They work with your files and your logins, and only you can start them unless you share this computer. It stays connected while this app is open.",
    buttons: ["Connect", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return false;
  await connect(origin, String(code));
  return true;
});

// ------------------------------------------------------------------ menu, start, end

function menu() {
  const mac = process.platform === "darwin";
  const places = [
    { label: "On This Computer", click: () => void go(LOCAL) },
    { label: "Team Server…", click: () => void ask() },
  ];
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [...places, { type: "separator" }, mac ? { role: "close" } : { role: "quit" }] },
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }, ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }])] },
    { role: "windowMenu" },
  ]);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win?.isMinimized()) win.restore();
    show().show();
    win.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(menu());
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => answer(contents === win?.webContents && permission === "clipboard-sanitized-write"));
    const { where } = settings();
    void (where ? go(where) : ask());
  });
  app.on("activate", () => {
    if (!win) void (settings().where ? go(settings().where) : ask());
  });
  app.on("window-all-closed", () => {
    // On a Mac the agents carry on without a window, like in any other app.
    if (process.platform !== "darwin") app.quit();
  });
  app.on("before-quit", (event) => {
    if (quitting) return;
    if (working > 0 && (local || link)) {
      const choice = dialog.showMessageBoxSync({
        type: "warning",
        message: working === 1 ? "An agent is still working." : `${working} agents are still working.`,
        detail: "They stop when you quit. Their work so far is kept.",
        buttons: ["Quit", "Keep Working"],
        defaultId: 1,
        cancelId: 1,
      });
      if (choice === 1) return event.preventDefault();
    }
    quitting = true;
    const children = [local?.child, link?.child].filter((child) => child && child.exitCode === null);
    if (children.length === 0) return;
    event.preventDefault();
    const over = Promise.all(children.map((child) => new Promise((done) => child.once("exit", done))));
    for (const child of children) child.kill("SIGTERM");
    void Promise.race([over, new Promise((done) => setTimeout(done, 5000))]).then(() => app.exit(0));
  });
}
