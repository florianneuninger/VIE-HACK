/** Project folders get moved, renamed and copied. The work of an agent belongs to the repository it came from. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { client, makeRepo, startServer, until } from "./helpers.mjs";

let server, me, computerId, settings;
/** Exactly the folders that were made here. */
const folders = [];
const git = (folder, ...args) => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const agent = async (id) => (await me.state()).agents.find((item) => item.id === id);
const said = async (agentId) => (await me.do("conversation", { agentId })).items.map((item) => item.text ?? "").join("\n");
/** Where an agent works, from the server's own books. */
const copy = (id) => {
  const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
  const row = database.prepare("select folder, branch from agents where id = ?").get(id);
  database.close();
  return row;
};
const add = async (path) => (await me.do("addFolder", { computerId, path })).id;
/** An agent that changed something and waits for a decision. */
const worked = async (projectId, text) => {
  const { agentId } = await me.do("start", { projectId, computerId, harness: "practice", leash: "off", text });
  await until(async () => (await agent(agentId)).state === "ready");
  return agentId;
};
const repo = () => {
  const { folder } = makeRepo();
  folders.push(folder);
  return folder;
};

before(async () => {
  // Stands in for a Git server somewhere else.
  const elsewhere = repo();
  settings = join(mkdtempSync(join(tmpdir(), "crowd-gitconfig-")), "config");
  folders.push(dirname(settings));
  writeFileSync(settings, `[url "${elsewhere}"]\n\tinsteadOf = https://git.example.com/team/far.git\n`);
  server = await startServer({ env: { CROWD_PRACTICE_PACE: "0.1", GIT_CONFIG_GLOBAL: settings } });
  me = client(server.url);
  await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
  ({ id: computerId } = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0)));
});
after(async () => {
  await server.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

test("a second copy of the same project: each agent's work goes where it came from", { timeout: 60_000 }, async () => {
  const first = repo();
  const second = repo();
  for (const folder of [first, second]) git(folder, "remote", "add", "origin", "https://github.com/example/twice.git");
  const projectId = await add(first);
  const early = await worked(projectId, "Tidy up the notes");
  assert.equal(await add(second), projectId);
  const late = await worked(projectId, "Tidy up the other notes");
  const tips = [first, second].map((folder) => git(folder, "rev-parse", "main"));

  await me.do("merge", { agentId: early });
  assert.notEqual(git(first, "rev-parse", "main"), tips[0], "the first copy has the work");
  assert.equal(git(second, "rev-parse", "main"), tips[1], "the second copy was left alone");
  assert.equal(git(first, "worktree", "list").split("\n").length, 1);
  assert.equal(git(first, "branch", "--list", "crowd/*"), "");

  await me.do("merge", { agentId: late });
  assert.notEqual(git(second, "rev-parse", "main"), tips[1]);
});

for (const [name, origin] of [["on GitHub", "https://github.com/example/moved.git"], ["only on this computer", null]]) {
  test(`a project ${name} is moved while an agent has work in it: adding it again brings it all back`, { timeout: 60_000 }, async () => {
    const before = repo();
    if (origin) git(before, "remote", "add", "origin", origin);
    const projectId = await add(before);
    const agentId = await worked(projectId, "Tidy up the notes");
    const { files } = await me.do("changes", { agentId });
    assert.ok(files.length > 0);
    const other = await worked(projectId, "Tidy up the other notes");

    const moved = `${before}-elsewhere`;
    renameSync(before, moved);
    folders.push(moved);
    // Until then it says what is wrong, and what to do.
    const lost = /The project folder .* is gone from this computer\. If it was moved or renamed, add it again from its new place\./;
    await assert.rejects(me.do("merge", { agentId }), lost);
    const { agentId: next } = await me.do("start", { projectId, computerId, harness: "practice", leash: "off", text: "More" });
    await until(async () => (await agent(next)).state === "failed");
    assert.match(await said(next), lost);
    // Closing one now must not lose anything, nor claim more than is true.
    const { folder, branch } = copy(other);
    await me.do("markDone", { agentId: other });
    assert.match(await said(other), /Its last changes are not on the branch yet\. They are still in/);
    assert.ok(existsSync(folder));

    assert.equal(await add(moved), projectId);
    assert.deepEqual((await me.do("changes", { agentId })).files, files);
    const tip = git(moved, "rev-parse", "main");
    await me.do("merge", { agentId });
    assert.notEqual(git(moved, "rev-parse", "main"), tip);
    assert.ok(readFileSync(join(moved, files[0].path), "utf8").length > 0);
    // What was closed in between is safe on its branch now, and its folder is gone.
    await until(async () => /Its last changes are on the branch .* now\./.test(await said(other)));
    assert.ok(Number(git(moved, "rev-list", "--count", `main..${branch}`)) > 0);
    assert.equal(existsSync(folder), false);
    // The agent that could not start does so now.
    await me.do("say", { agentId: next, text: "Again, please" });
    await until(async () => (await agent(next)).state === "ready");
  });
}

test("a folder copied by hand does not take the agents of the original along", { timeout: 60_000 }, async () => {
  const original = repo();
  const projectId = await add(original);
  const agentId = await worked(projectId, "Tidy up the notes");
  const second = `${original}-copy`;
  cpSync(original, second, { recursive: true });
  folders.push(second);
  assert.notEqual(await add(second), projectId);
  const tip = git(second, "rev-parse", "main");
  await me.do("merge", { agentId });
  assert.equal(git(second, "rev-parse", "main"), tip);
  assert.notEqual(git(original, "rev-parse", "main"), tip);
});

test("a copy that was made here and then deleted is simply made again", { timeout: 60_000 }, async () => {
  const { id: projectId } = await me.do("addRepo", { computerId, url: "https://git.example.com/team/far.git" });
  const place = async () => (await me.state()).projects.find((item) => item.id === projectId).checkouts[0];
  const { path } = await until(async () => (await place())?.state === "ready" && place());
  assert.equal(dirname(path), join(realpathSync(server.home), "projects"));
  rmSync(path, { recursive: true });
  await worked(projectId, "Tidy up the notes");
  assert.ok(existsSync(join(path, ".git")));
  assert.equal((await place()).path, path);
});
