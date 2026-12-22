/** What someone reads when the start goes wrong. It should say what to do, and never be a stack trace. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { client, freePort, root, until } from "./helpers.mjs";

const base = mkdtempSync(join(tmpdir(), "crowd-start-"));
after(() => {
  chmodSync(join(base, "locked"), 0o700);
  rmSync(base, { recursive: true, force: true });
});

function start(env = {}, { script = join(root, "scripts/start.mjs"), args = [], node = [] } = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [...node, script, ...args], { encoding: "utf8", timeout: 20_000, env: { ...process.env, CROWD_HOME: join(base, "home"), CROWD_ONLY_PRACTICE: "1", ...env } });
  assert.equal(status, 1, stdout + stderr);
  assert.doesNotMatch(stderr, /^\s+at /m);
  assert.doesNotMatch(stdout, /is running/);
  return stderr;
}

test("a data folder that cannot be used", () => {
  mkdirSync(join(base, "locked"), { mode: 0o500 });
  // The administrator may write everywhere.
  if (process.getuid() !== 0) assert.match(start({ CROWD_HOME: join(base, "locked") }), /cannot write there\. It belongs to someone else\.\nGive that folder to the user who starts this \(id \d+\), or set CROWD_HOME/);
  writeFileSync(join(base, "file"), "");
  assert.match(start({ CROWD_HOME: join(base, "file") }), /There is a file with that name/);
  assert.match(start({ CROWD_HOME: join(base, "file/inside") }), /Something in that path is a file/);
});

test("whatever address it listens on, it says one that opens, and is found again", { timeout: 60_000 }, async () => {
  const own = Object.values(networkInterfaces()).flat().find((item) => item.family === "IPv4" && !item.internal)?.address;
  const six = Object.values(networkInterfaces()).flat().some((item) => item.address === "::1");
  // Without accounts, nobody else may use it. An address for others would open nothing.
  assert.match(start({ HOST: "192.0.2.1" }, { args: ["--quiet"] }), /only answers on this computer, not on 192\.0\.2\.1\.\nLeave HOST out, or start it for a team/);
  for (const [host, mode] of [[own, "--team"], ["0.0.0.0", "--quiet"], ["localhost", "--quiet"], six && ["::1", "--quiet"], six && ["::", "--team"]].filter((item) => item && item[0])) {
    const home = mkdtempSync(join(base, "host-"));
    const env = { ...process.env, CROWD_HOME: home, HOST: host, PORT: String(await freePort()), CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1", CROWD_AGENTS_ON_SERVER: "1" };
    const child = spawn(process.execPath, [join(root, "scripts/start.mjs"), mode], { env, stdio: ["ignore", "pipe", "pipe"] });
    const over = new Promise((done) => child.once("exit", done));
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (said += chunk));
    try {
      await until(() => /http:\/\/\S+\/enter/.test(said));
      const url = /http:\/\/\S+/.exec(said)[0];
      assert.equal((await fetch(url)).status, 200, `${host}: ${url}`);
      // Two of them on the same data would run every agent twice. A second start only says where the first one is.
      const again = spawnSync(process.execPath, [join(root, "scripts/start.mjs"), mode], { encoding: "utf8", timeout: 20_000, env });
      assert.match(again.stdout, /It was running already/, `${host}: ${again.stdout}${again.stderr}`);
      assert.ok(again.stdout.includes(url), host);
      // The part that runs agents finds it too.
      const me = client(new URL(url).origin);
      await me.door("setup", { key: new URL(url).searchParams.get("key"), name: "Ada", team: "Lab", ...(mode === "--team" ? { email: "ada@example.com", password: "a long password" } : {}) });
      await until(async () => (await me.state()).computers.some((item) => item.online));
    } finally {
      child.kill("SIGTERM");
      await over;
    }
  }
});

test("a database that cannot be used", async () => {
  const home = join(base, "data");
  mkdirSync(home);
  const file = join(home, "crowd.db");
  const env = { CROWD_HOME: home, HOST: "127.0.0.1", PORT: String(await freePort()) };
  writeFileSync(file, "This is not a database. ".repeat(100));
  const broken = start(env, { args: ["--quiet"] });
  assert.match(broken, /Cannot open .*crowd\.db: file is not a database\.\nNothing in it was changed\. If you have a backup, the readme says how/);
  assert.match(readFileSync(file, "utf8"), /^This is not a database/);

  // An update that fails halfway: here, because what it adds is there already.
  rmSync(file);
  const database = new DatabaseSync(file);
  database.exec("create table computers (id text, git integer); pragma user_version = 1");
  database.close();
  assert.match(start(env, { args: ["--quiet"] }), /Cannot open .*: duplicate column name: git\.\nNothing in it was changed\. How it was before the update is in .*crowd\.db\.before-\d+\./);

  const newer = new DatabaseSync(file);
  newer.exec("pragma user_version = 999");
  newer.close();
  assert.match(start(env, { args: ["--quiet"] }), /was written by a newer Crowd Controll\. Update this one, or go back to a backup from before\./);
});

test("a port or an address that cannot be used", async () => {
  const taken = createServer();
  await new Promise((done) => taken.listen(0, "127.0.0.1", done));
  const { port } = taken.address();
  assert.match(start({ PORT: String(port) }), new RegExp(`Port ${port} is already in use\\. Set another one with PORT=`));
  taken.close();
  assert.match(start({ PORT: "99999" }), /Cannot listen on 127\.0\.0\.1, port 99999/);
  assert.match(start({ HOST: "203.0.113.7", PORT: String(port) }, { args: ["--team"] }), /Cannot listen on 203\.0\.113\.7, port \d+ \(EADDRNOTAVAIL\)\. Check HOST and PORT\./);
});

test("a fresh copy without npm install", () => {
  const copy = join(base, "copy");
  for (const name of ["scripts", "package.json", "src", "app"]) cpSync(join(root, name), join(copy, name), { recursive: true });
  for (const args of [[], ["--dev"]]) assert.match(start({}, { script: join(copy, "scripts/start.mjs"), args }), /run npm install here, then start again/);
});

test("a Node.js that is too old, here and on a computer that connects", () => {
  const node = ["--import", `data:text/javascript,Object.defineProperty(process,"versions",{value:{...process.versions,node:"20.19.0"}})`];
  assert.match(start({}, { node }), /needs Node\.js 22\.13 or newer\. This is 20\.19\.0/);
  assert.match(start({}, { node, script: join(root, "public/crowd.mjs"), args: ["connect", "https://crowd.example.com", "AB12-CD34"] }), /needs Node\.js 22\.13 or newer\. This is 20\.19\.0\.\nGet a new one from https:\/\/nodejs\.org/);
});
