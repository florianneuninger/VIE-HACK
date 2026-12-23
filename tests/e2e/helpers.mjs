/** A real server in an empty home, with only the practice agent. */
import { crc32, deflateSync } from "node:zlib";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../..", import.meta.url));

export const freePort = () =>
  new Promise((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

/** What a server needs so that its Claude Code is the stand-in. */
export function claudeStandIn() {
  const home = mkdtempSync(join(tmpdir(), "crowd-claude-"));
  symlinkSync(process.execPath, join(home, "node"));
  writeFileSync(join(home, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${join(root, "tests/e2e/fake-claude.mjs")}" "$@"\n`, { mode: 0o755 });
  return { env: { CROWD_ONLY_PRACTICE: "", HOME: home, PATH: `${home}:/usr/bin:/bin` }, remove: () => rmSync(home, { recursive: true, force: true }) };
}

/** With `like`, starts again what an earlier server left behind: same data, same address. */
export async function startServer({ team = false, env = {}, like } = {}) {
  const home = like?.home ?? mkdtempSync(join(tmpdir(), "crowd-e2e-"));
  const port = like?.port ?? (await freePort());
  const log = [];
  const child = spawn(process.execPath, [join(root, "scripts/start.mjs"), team ? "--team" : "--quiet"], {
    cwd: root,
    env: { ...process.env, CROWD_HOME: home, PORT: String(port), HOST: "127.0.0.1", CROWD_ONLY_PRACTICE: "1", CROWD_PRACTICE_PACE: "0.05", CROWD_PLAIN_PATH: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => log.push(String(chunk)));
  child.stderr.on("data", (chunk) => log.push(String(chunk)));
  const url = `http://localhost:${port}`;
  await until(async () => (await fetch(`${url}/api/health`)).ok, 60_000).catch(() => {
    child.kill("SIGTERM");
    throw new Error(`The server did not start:\n${log.join("")}`);
  });
  return {
    url,
    home,
    port,
    key: () => readFileSync(join(home, "door.key"), "utf8").trim(),
    log: () => log.join(""),
    /** `crash` ends the server itself without a warning, as when the power goes. */
    async stop({ keep = false, crash = false } = {}) {
      if (child.exitCode === null && child.signalCode === null) {
        const over = new Promise((done) => child.once("exit", done));
        if (crash) execFileSync("pkill", ["-KILL", "-P", String(child.pid)]);
        else child.kill("SIGTERM");
        await over;
      }
      if (!keep) rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

export async function until(check, timeout = 15_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((done) => setTimeout(done, 80));
  }
  throw last ?? new Error(`Waited ${timeout} ms for: ${check}`);
}

/** Talks to the server the way the browser does. */
export function client(url) {
  let cookie = "";
  async function send(path, body) {
    const response = await fetch(`${url}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json", origin: url }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error), { code: result.code, status: response.status });
    return result;
  }
  return {
    /** Like the page does it. `picture`: the browser could show it. */
    upload: async (name, bytes, picture = false) => {
      const response = await fetch(`${url}/api/files?name=${encodeURIComponent(name)}${picture ? "&picture=1" : ""}`, { method: "POST", headers: { cookie, "content-type": "application/octet-stream", origin: url }, body: bytes });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error), { code: result.code, status: response.status });
      return result;
    },
    open: (id) => fetch(`${url}/api/files/${id}`, { headers: { cookie } }),
    door: (step, body) => send(`/api/door/${step}`, body),
    do: (name, input = {}) => send(`/api/do/${name}`, input),
    state: () => send("/api/state"),
    cookie: () => cookie,
  };
}

/** A real picture in one colour, `width` by `height`. */
export function picture(width = 40, height = 30) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const frame = Buffer.alloc(8);
    frame.writeUInt32BE(data.length, 0);
    frame.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([255, 107, 44]))]);
  const rows = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A small repository of its own. */
export function makeRepo(files = { "readme.md": "# Demo\n", "app.js": "export const answer = 42;\n" }) {
  const folder = mkdtempSync(join(tmpdir(), "crowd-repo-"));
  const git = (...args) => execFileSync("git", args, { cwd: folder, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" } });
  git("init", "-q", "-b", "main");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  return { folder, git, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

/**
 * Playwright's own browser, or the Chrome that is installed anyway.
 * CROWD_TEST_BROWSER=webkit or firefox runs the same tests in the engine of Safari or in Firefox.
 */
export async function launchBrowser() {
  const { chromium, firefox, webkit } = await import("playwright");
  const other = { firefox, webkit }[process.env.CROWD_TEST_BROWSER];
  if (other) return other.launch();
  return chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
}

/** What does not fit where it is: things that stick out of their box, words squeezed into a column of letters, and words that break in the middle. */
export const misfits = (page) =>
  page.evaluate(() => {
    const bad = new Set();
    const name = (item) => `${item.tagName.toLowerCase()}.${String(item.className?.baseVal ?? item.className).trim().replace(/\s+/g, ".")}`;
    for (const item of document.querySelectorAll("body *")) {
      const style = getComputedStyle(item);
      // Round, but measured with its corners, which stick out while it turns.
      if (item.classList.contains("spinner")) continue;
      if (item.parentElement.closest('svg, [aria-hidden="true"]') || style.visibility === "hidden" || ["absolute", "fixed"].includes(style.position)) continue;
      const box = item.getBoundingClientRect();
      const around = item.parentElement.getBoundingClientRect();
      const frame = getComputedStyle(item.parentElement);
      if (!box.width || !box.height || ["contents", "inline"].includes(frame.display)) continue;
      const over = Math.max(parseFloat(style.marginRight) < 0 ? 0 : box.right - around.right, parseFloat(style.marginLeft) < 0 ? 0 : around.left - box.left);
      if (frame.overflowX === "visible" && over > 1.5) bad.add(`${name(item)} sticks out of ${name(item.parentElement)} by ${Math.round(over)}: ${item.textContent.slice(0, 40)}`);
      const words = [...item.childNodes].filter((node) => node.nodeType === 3 && node.data.trim());
      const text = words.map((node) => node.data).join("").trim();
      if (!text || style.display === "inline" || style.fontSize === "0px") continue;
      if (style.overflowX === "visible" && item.scrollWidth > item.clientWidth + 1) bad.add(`${name(item)} is too narrow for: ${text.slice(0, 40)}`);
      const range = document.createRange();
      const lines = new Set(words.flatMap((node) => (range.selectNodeContents(node), [...range.getClientRects()].map((line) => Math.round(line.top))))).size;
      for (const node of words) {
        for (const { 0: word, index } of node.data.slice(0, 2000).matchAll(/(?<![\p{L}\p{N}/_.-])\p{L}{3,14}(?![\p{L}\p{N}/_.-])/gu)) {
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          if (new Set([...range.getClientRects()].map((part) => Math.round(part.top))).size > 1) bad.add(`${name(item)} breaks the word ${word}`);
        }
      }
      if (text.length > 6 && lines > 2 && item.textContent.length / lines < 5) bad.add(`${name(item)} is a column of letters: ${text.slice(0, 40)}`);
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) bad.add("the page scrolls sideways");
    return [...bad];
  });
