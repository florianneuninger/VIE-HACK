/**
 * Starts Crowd Controll.
 *
 *   npm start            on this computer, for you
 *   npm run serve        for a team, on every network interface
 *   npm run dev          while working on the code
 *   npm run backup -- /some/folder
 *                        a copy of the board and its keys, also while it is running
 *   npm run restore -- /some/folder/crowd-…
 *                        brings such a copy back, while it is not running
 *   npm run new-password -- ada@example.com
 *                        on a team's server: a link for someone who cannot sign in
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const flags = new Set(process.argv.slice(2));
const dev = flags.has("--dev");
const team = flags.has("--team");
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Crowd Controll needs Node.js 22.13 or newer. This is ${process.versions.node}.`);
  process.exit(1);
}

if (process.platform === "win32") {
  console.error("On Windows, Crowd Controll runs inside WSL. Open a WSL terminal (type wsl), clone the project there and start it again.");
  process.exit(1);
}

const home = resolve(process.env.CROWD_HOME?.trim() || join(homedir(), ".crowdcontroll"));
if (flags.has("--backup") || flags.has("--restore")) {
  const { backup, restore } = await import("./backup.mjs");
  process.exit(await (flags.has("--backup") ? backup : restore)(home, process.argv.slice(2).find((word) => !word.startsWith("--"))));
}
const keyFile = join(home, "door.key");
let key;
try {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const probe = join(home, `.try-${process.pid}`);
  writeFileSync(probe, "");
  rmSync(probe);
  if (!existsSync(keyFile)) {
    // Letters and digits that are hard to mix up. Same shape as shortCode() in src/server/crypto.ts.
    const group = () => Array.from({ length: 4 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[randomInt(31)]).join("");
    writeFileSync(keyFile, `${group()}-${group()}-${group()}\n`, { mode: 0o600 });
  }
  key = readFileSync(keyFile, "utf8").trim();
} catch (error) {
  const why = { EACCES: "It belongs to someone else.", EPERM: "It belongs to someone else.", EROFS: "That disk can only be read.", ENOSPC: "The disk is full.", ENOTDIR: "Something in that path is a file.", EEXIST: "There is a file with that name." }[error.code] ?? error.message;
  console.error(`Crowd Controll keeps its data in ${home}, but cannot write there. ${why}`);
  if (error.code !== "ENOSPC") console.error(`Give that folder to the user who starts this (id ${process.getuid()}), or set CROWD_HOME to another one.`);
  process.exit(1);
}

const wish = process.env.HOST?.trim() || (team ? "0.0.0.0" : "127.0.0.1");
// That name can mean one address to whoever listens and another to whoever connects.
const host = wish.toLowerCase() === "localhost" ? "127.0.0.1" : wish;
const runningFile = join(home, "running.json");
const HERE = ["127.0.0.1", "::1"];
const EVERYWHERE = ["0.0.0.0", "::"];

/** How this computer reaches a server that listens on `host`. */
function near(host) {
  if (host === "0.0.0.0") return "127.0.0.1";
  if (host === "::") return "[::1]";
  return host.includes(":") ? `[${host}]` : host;
}

/** The same for people to read and open. */
const shown = (host) => (host === "127.0.0.1" || EVERYWHERE.includes(host) ? "localhost" : near(host));

if (!team && !HERE.includes(host) && !EVERYWHERE.includes(host)) {
  console.error(`Without accounts, Crowd Controll only answers on this computer, not on ${host}.\nLeave HOST out, or start it for a team: npm run serve`);
  process.exit(1);
}

/** Two servers on one board would run every agent twice. */
async function alreadyRunning() {
  try {
    // Older versions did not write down the address.
    const { port, host = "127.0.0.1" } = JSON.parse(readFileSync(runningFile, "utf8"));
    const response = await fetch(`http://${near(host)}:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
    return response.ok && (await response.json()).home === createHash("sha256").update(home).digest("hex").slice(0, 16) ? { port, host } : null;
  } catch {
    return null;
  }
}

// In a checkout the built server sits in .next/standalone. In the container and the desktop app it is right here.
const packed = existsSync(join(root, "server.js"));
const place = packed ? root : join(root, ".next/standalone");
/** After an update the code is newer than the build, and running the old build would hide the update. */
async function buildNeeded() {
  if (packed) return null;
  if (!existsSync(join(place, "server.js")) || !existsSync(join(place, "public/crowd.mjs"))) return "First start: building. This takes up to a minute.";
  const { fingerprint } = await import("./source.mjs");
  const from = existsSync(join(place, "source.hash")) ? readFileSync(join(place, "source.hash"), "utf8") : "";
  return from === fingerprint(root) ? null : "The code has changed: building again. This takes up to a minute.";
}

const other = await alreadyRunning();
if (flags.has("--new-password")) {
  if (!other) {
    console.error(`No server is running with ${home}. Start it first, and set CROWD_HOME here if you set it there.`);
    process.exit(1);
  }
  // Only who may write here can do this. See rescue() in src/server/auth.ts.
  const proof = randomBytes(32).toString("hex");
  const proofFile = join(home, "rescue.key");
  rmSync(proofFile, { force: true });
  writeFileSync(proofFile, proof, { mode: 0o600 });
  try {
    const email = process.argv.slice(2).find((word) => !word.startsWith("--")) ?? "";
    const response = await fetch(`http://${shown(other.host)}:${other.port}/api/door/rescue`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proof, email }) });
    const { link, error } = await response.json();
    if (link) console.log(`\n  Open this link to choose a new password. It works once, for one day.\n\n  ${link}\n`);
    else console.error(error);
    process.exitCode = link ? 0 : 1;
  } finally {
    rmSync(proofFile, { force: true });
  }
  process.exit();
}
if (other) {
  await announce(other);
  if (!process.send) {
    console.log("  It was running already, so nothing new was started.");
    if (!dev && (await buildNeeded())) console.log("  The code is newer than what is running. To switch to it, stop the running one and start again.");
    console.log("");
  }
  process.disconnect?.();
  process.exit(0);
}

/** What is wrong with a port, if anything. */
const trouble = (port) =>
  new Promise((done) => {
    const probe = createServer().once("error", (error) => done(error.code ?? error.message)).once("listening", () => probe.close(() => done(null)));
    probe.listen(port, host);
  }).catch((error) => error.code);
let port = Number(process.env.PORT) || 4310;
if (!process.env.PORT && !team) while ((await trouble(port)) === "EADDRINUSE") port += 1;
const wrong = await trouble(port);
if (wrong) {
  console.error(
    wrong === "EADDRINUSE"
      ? `Port ${port} is already in use. Set another one with PORT=….`
      : wrong === "EACCES"
        ? `Port ${port} is only for the administrator of this computer. Set one above 1023 with PORT=….`
        : `Cannot listen on ${host}, port ${port} (${wrong}). Check HOST and PORT.`,
  );
  process.exit(1);
}

const why = dev ? null : await buildNeeded();
if ((dev || why) && !existsSync(join(root, "node_modules/next/package.json"))) {
  console.error("One step is missing: run npm install here, then start again.");
  process.exit(1);
}
if (dev) await (await import("./bundle.mjs")).bundle();
else {
  if (why) {
    console.log(why);
    const code = await new Promise((done) => spawn(process.execPath, [join(root, "scripts/build.mjs")], { cwd: root, stdio: "inherit" }).on("exit", done));
    if (code !== 0) {
      console.error("\nThe build failed. If you just updated, run npm install first, then try again.");
      process.exit(1);
    }
  }
}

const env = { ...process.env, CROWD_HOME: home, PORT: String(port), HOSTNAME: host, NEXT_TELEMETRY_DISABLED: "1" };
if (team) delete env.CROWD_LOCAL;
else env.CROWD_LOCAL = "1";
const run = dev ? [join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", host, "--port", String(port)] : [join(place, "server.js")];
const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", ...run], { cwd: dev ? root : place, env, stdio: ["inherit", "pipe", "inherit"] });
const end = (name) => {
  child.kill(name);
  setTimeout(() => child.kill("SIGKILL"), 8000).unref();
};
for (const name of ["SIGINT", "SIGTERM"]) process.on(name, () => end(name));
// Started by the desktop app: when that is gone, so is the reason to run.
process.on("disconnect", () => end("SIGTERM"));
child.on("exit", (code) => {
  rmSync(runningFile, { force: true });
  process.exit(code ?? 0);
});

let ready = false;
child.stdout.on("data", (chunk) => {
  if (dev) process.stdout.write(chunk);
  if (ready || !/ready/i.test(String(chunk))) return;
  ready = true;
  writeFileSync(runningFile, JSON.stringify({ port, host, pid: process.pid }));
  void announce({ port, host }, () => child.exitCode !== null || child.signalCode !== null);
});

/** Says where to go, once the server answers. If it ends before that, it has said why, and this says nothing. */
async function announce({ port, host }, ended = () => false) {
  const address = (team && process.env.CROWD_URL?.replace(/\/+$/, "")) || `http://${shown(host)}:${port}`;
  const ask = () =>
    fetch(`http://${near(host)}:${port}/api/door/status`, { signal: AbortSignal.timeout(2000) })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
  let status = await ask();
  // A slow computer may need a moment. After that the address is worth more than certainty.
  for (const end = Date.now() + 15_000; !status && Date.now() < end; status = await ask()) {
    if (ended()) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  if (ended()) return;
  status ??= { needsSetup: true };
  const open = team && !status.needsSetup ? address : `${address}/enter?key=${key}`;
  process.send?.({ url: open });
  if (process.send) return;
  console.log(`\n  Crowd Controll is running.\n\n  ${team && status.needsSetup ? "Set up your team" : "Open"}  ${open}\n`);
  if (!team && !flags.has("--quiet") && process.stdout.isTTY) {
    const opener = process.platform === "darwin" ? ["open", open] : process.platform === "win32" ? ["cmd", "/c", "start", "", open] : ["xdg-open", open];
    spawn(opener[0], opener.slice(1), { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
}
