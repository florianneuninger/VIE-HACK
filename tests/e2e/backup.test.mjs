/** A copy made while people work, brought back on an empty server. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { client, root, startServer, until } from "./helpers.mjs";

test("a backup made while agents work holds everything, and brings it back", { timeout: 90_000 }, async () => {
  const safe = mkdtempSync(join(tmpdir(), "crowd-backup-"));
  const server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1" } });
  let again;
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    const { agentId } = await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text: "Tidy up the notes" });
    await until(async () => (await me.state()).agents[0].state === "ready");

    // Writing all the time while the copy is made.
    let busy = true;
    let written = 0;
    const writing = (async () => {
      for (; busy; written += 1) await me.do("addTask", { projectId, title: `Task ${written}` });
    })();
    const before = written;
    const status = await new Promise((done) => spawn(process.execPath, [join(root, "scripts/start.mjs"), "--backup", safe], { env: { ...process.env, CROWD_HOME: server.home }, stdio: "ignore" }).on("exit", done));
    const during = written - before;
    busy = false;
    await writing;
    assert.equal(status, 0);
    assert.ok(during > 5, `${during} tasks were written meanwhile`);
    const [folder] = readdirSync(safe);
    assert.deepEqual(readdirSync(join(safe, folder)).sort(), ["crowd.db", "door.key", ...(existsSync(join(server.home, "secret.key")) ? ["secret.key"] : [])]);
    assert.equal(statSync(join(safe, folder)).mode & 0o777, 0o700);
    assert.equal(statSync(join(safe, folder, "crowd.db")).mode & 0o777, 0o600);
    const { items } = await me.do("conversation", { agentId });
    await server.stop();

    // An empty server gets it back, as the README says.
    const home = mkdtempSync(join(tmpdir(), "crowd-e2e-"));
    const restored = spawnSync(process.execPath, [join(root, "scripts/start.mjs"), "--restore", join(safe, folder)], { env: { ...process.env, CROWD_HOME: home }, encoding: "utf8" });
    assert.equal(restored.status, 0, restored.stderr);
    assert.match(restored.stdout, /The board is back/);
    assert.doesNotMatch(restored.stdout, /What was here before/);
    again = await startServer({ team: true, like: { home, port: server.port }, env: { CROWD_AGENTS_ON_SERVER: "1" } });
    const back = client(again.url);
    await back.door("in", { email: "ada@example.com", password: "a long password" });
    const state = await back.state();
    assert.equal(state.team.name, "Lab");
    assert.ok(state.tasks.length >= 4);
    assert.deepEqual((await back.do("conversation", { agentId })).items, items);
    // The code of unmerged work is not part of it. The agent says so instead of failing oddly.
    await assert.rejects(back.do("changes", { agentId }), (error) => /gone|not there|folder/i.test(error.message));
  } finally {
    await server.stop();
    await again?.stop();
    rmSync(safe, { recursive: true, force: true });
  }
});

test("a backup that cannot be made says why and leaves nothing half done", () => {
  const empty = mkdtempSync(join(tmpdir(), "crowd-backup-"));
  const command = (home, ...words) => spawnSync(process.execPath, [join(root, "scripts/start.mjs"), "--backup", ...words], { env: { ...process.env, CROWD_HOME: home }, encoding: "utf8" });
  try {
    const none = command(join(empty, "nothing"), empty);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /There is no board in/);
    assert.equal(existsSync(join(empty, "nothing")), false);
    new DatabaseSync(join(empty, "crowd.db")).close();
    assert.match(command(empty).stderr, /Say where to/);
    const refused = command(empty, "/dev/null/x");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /No backup was made/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("bringing a backup back never costs anybody anything", { timeout: 60_000 }, async () => {
  const safe = mkdtempSync(join(tmpdir(), "crowd-backup-"));
  let server = await startServer({ team: true });
  const command = (what, ...words) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, "scripts/start.mjs"), what, ...words], { env: { ...process.env, CROWD_HOME: server.home }, encoding: "utf8" });
    assert.doesNotMatch(stderr, /^\s+at /m);
    return { status, said: stdout + stderr };
  };
  const team = async () => {
    const one = client(server.url);
    await one.door("in", { email: "ada@example.com", password: "a long password" });
    return (await one.state()).team.name;
  };
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Before", email: "ada@example.com", password: "a long password" });
    assert.equal(command("--backup", safe).status, 0);
    const good = join(safe, readdirSync(safe)[0]);
    await me.do("renameTeam", { name: "After" });

    for (const [words, says] of [
      [[], /Say which one/],
      [[join(safe, "nothing")], /There is no backup in/],
      [[safe], new RegExp(`Pick one of the backups in there:\\n  ${good}`)],
      [[server.home], /That is the board itself/],
      // Whoever forgets to stop the server first does not end up with half of each.
      [[good], /still running with that board\. Stop it first/],
    ]) {
      const { status, said } = command("--restore", ...words);
      assert.equal(status, 1, said);
      assert.match(said, says);
    }
    assert.equal(await team(), "After");
    await server.stop({ keep: true });

    const bad = join(safe, "bad");
    mkdirSync(bad);
    writeFileSync(join(bad, "crowd.db"), "This is not a database. ".repeat(100));
    assert.match(command("--restore", bad).said, /Nothing was changed\. The backup in .* cannot be used: file is not a database/);

    const { status, said } = command("--restore", good);
    assert.equal(status, 0, said);
    const aside = /What was here before is in (\S+)\. It can be brought back/.exec(said)[1];
    server = await startServer({ team: true, like: server });
    assert.equal(await team(), "Before");
    await server.stop({ keep: true });
    // It was the wrong one after all.
    assert.equal(command("--restore", aside).status, 0);
    server = await startServer({ team: true, like: server });
    assert.equal(await team(), "After");
    await server.stop({ keep: true });
    // What the server puts aside before an update is a single file.
    const single = join(server.home, "crowd.db.before-9");
    copyFileSync(join(good, "crowd.db"), single);
    assert.equal(command("--restore", single).status, 0);
    server = await startServer({ team: true, like: server });
    assert.equal(await team(), "Before");
    await server.stop({ keep: true });
    // The board itself is broken, which is what a backup is for.
    writeFileSync(join(server.home, "crowd.db"), "Something went very wrong. ".repeat(100));
    assert.equal(command("--restore", good).status, 0);
    server = await startServer({ team: true, like: server });
    assert.equal(await team(), "Before");
    assert.deepEqual(readdirSync(server.home).filter((name) => name.endsWith(".new")), []);
    assert.equal(statSync(join(server.home, "crowd.db")).mode & 0o777, 0o600);
  } finally {
    await server.stop();
    rmSync(safe, { recursive: true, force: true });
  }
});

/** Takes back what each version added to the one before. A new version needs a new line here. */
const UNDO = ["drop table results; alter table computers drop column git", "alter table computers drop column removed_at", "drop table chores; alter table projects drop column root", "drop table attachments", "alter table projects drop column run", "alter table agents drop column effort; alter table agents drop column planning"];

test("a database from any earlier version is brought up to date, with a copy of how it was", { timeout: 120_000 }, async () => {
  let server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const file = join(server.home, "crowd.db");
    const look = (path) => {
      const database = new DatabaseSync(path, { readOnly: true });
      const { user_version: version } = database.prepare("pragma user_version").get();
      const names = database.prepare("select name from people").all().map((row) => row.name);
      database.close();
      return { version, names };
    };
    const latest = look(file).version;
    assert.equal(latest, UNDO.length + 1, "what does the newest version add?");
    for (let from = latest - 1; from >= 1; from -= 1) {
      await server.stop({ keep: true });
      const old = new DatabaseSync(file);
      for (const undo of UNDO.slice(from - 1).reverse()) old.exec(undo);
      old.exec(`pragma user_version = ${from}`);
      old.close();
      server = await startServer({ like: server });
      const state = await me.state();
      assert.deepEqual([state.me.name, state.computers.length], ["Ada", 1], `from ${from}`);
      const [now, before] = [look(file), look(`${file}.before-${latest}`)];
      assert.deepEqual([now.version, now.names], [latest, ["Ada"]]);
      assert.deepEqual([before.version, before.names], [from, ["Ada"]]);
      assert.equal(statSync(`${file}.before-${latest}`).mode & 0o777, 0o600);
    }
  } finally {
    await server.stop();
  }
});
