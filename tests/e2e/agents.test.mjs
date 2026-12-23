/** Agents that speak the Agent Client Protocol, with the real board tools behind them. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { claudeStandIn, client, makeRepo, picture, root, startServer, until } from "./helpers.mjs";

let server;
let me;
let computerId;
let projectId;
let harness;
const agent = async (id) => (await me.state()).agents.find((item) => item.id === id);
const inState = (id, state) =>
  until(async () => {
    const row = await agent(id);
    assert.equal(row?.state, state, row?.error);
    return row;
  });
const start = (text, more = {}) => me.do("start", { projectId, computerId, harness, leash: "normal", text, ...more });
const items = async (agentId) => (await me.do("conversation", { agentId })).items;
const texts = async (agentId) => (await items(agentId)).filter((item) => item.kind === "agent").map((item) => item.text);

before(async () => {
  server = await startServer();
  me = client(server.url);
  await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
  const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
  computerId = computer.id;
  projectId = (await me.do("addSample", { computerId })).id;
  await me.do("addHarness", { label: "Stand-in", command: ["acp:", process.execPath, join(root, "tests/e2e/fake-acp.mjs")] });
  await me.do("addHarness", { label: "Broken", command: ["acp:", process.execPath, join(root, "tests/e2e/fake-acp.mjs"), "--broken"] });
  harness = (await until(async () => (await me.state()).computers[0].harnesses.find((item) => item.label === "Stand-in" && item.available))).id;
});
after(() => server?.stop());

test("it gets the instructions once, a model, and remembers the conversation", async () => {
  const { agentId } = await start("first", { model: "big" });
  await inState(agentId, "ready");
  assert.match((await texts(agentId)).at(-1), /model big, with instructions, new\. You said: first/);
  await me.do("say", { agentId, text: "second" });
  await until(async () => /without instructions, new\. You said: second/.test((await texts(agentId)).at(-1)));
  await me.do("discard", { agentId });
});

test("it uses the board through its own tools", async () => {
  const { agentId } = await start("board please");
  await inState(agentId, "ready");
  assert.match((await texts(agentId))[0], /^8 tools on tide-clock/);
  assert.ok((await me.state()).tasks.some((task) => task.title === "Found on the way"));
  await me.do("discard", { agentId });
});

test("a question ends its turn, and the answer starts the next one", async () => {
  const { agentId } = await start("ask-person");
  const row = await inState(agentId, "asking");
  assert.equal(row.ask.title, "Tabs or spaces?");
  await until(async () => (await agent(agentId)).ask.later);
  await new Promise((done) => setTimeout(done, 300));
  await me.do("answer", { agentId, askId: row.ask.id, answer: { answers: { answer: ["Tabs"] } } });
  await inState(agentId, "ready");
  assert.match((await texts(agentId)).at(-1), /Tabs or spaces\?\n→ Tabs/);
  await me.do("discard", { agentId });
});

test("it edits freely in its own copy, asks before commands, and stays inside", async () => {
  const { agentId } = await start("write, escape and run");
  const row = await inState(agentId, "asking");
  assert.equal(row.ask.title, "Run a command");
  assert.equal(row.ask.detail, "npm test");
  await me.do("answer", { agentId, askId: row.ask.id, answer: { option: "a" } });
  const done = await inState(agentId, "ready");
  assert.deepEqual(done.changes, { files: 1, added: 1, removed: 0 });
  const all = await items(agentId);
  assert.equal(all.find((item) => item.step === "run").output, "all green");
  assert.ok(all.some((item) => /refused: Stay inside/.test(item.text ?? "")));
  assert.equal(existsSync(join(server.home, "work", "tide-clock", "outside.txt")), false);
  await me.do("discard", { agentId });
});

test("on a short leash even a quiet write has to ask", async () => {
  const { agentId } = await start("write", { leash: "short" });
  const row = await inState(agentId, "asking");
  assert.match(row.ask.detail, /^hello\.txt\n\n\+ hello/);
  await me.do("answer", { agentId, askId: row.ask.id, answer: { option: "no", note: "Not now" } });
  const done = await inState(agentId, "ready");
  assert.equal(done.changes.files, 0);
  assert.match((await items(agentId)).find((item) => item.step === "edit").output, /Not now/);
  await me.do("discard", { agentId });
});

test("it stops when told, and a broken one says so", async () => {
  const { agentId } = await start("slow");
  await inState(agentId, "working");
  await new Promise((done) => setTimeout(done, 400));
  await me.do("stop", { agentId });
  await inState(agentId, "stopped");
  await me.do("discard", { agentId });
  const broken = (await me.state()).computers[0].harnesses.find((item) => item.label === "Broken").id;
  const other = await start("hello", { harness: broken });
  await inState(other.agentId, "failed");
  assert.ok((await items(other.agentId)).some((item) => item.tone === "bad" && item.text.length > 10));
  await me.do("discard", { agentId: other.agentId });
});

test("its program crashed between two messages: the next one just works", async () => {
  const { agentId } = await start("fall over");
  await inState(agentId, "ready");
  await new Promise((done) => setTimeout(done, 600));
  await me.do("say", { agentId, text: "still there?" });
  await until(async () => /still there\?/.test((await texts(agentId)).at(-1)));
  await inState(agentId, "ready");
  assert.ok(!(await items(agentId)).some((item) => item.tone === "bad"));
  await me.do("discard", { agentId });
});

test("changed pictures can be looked at, before and after, and nothing else", async () => {
  const [was, is] = [picture(40, 30), picture(80, 60)];
  const repo = makeRepo({ "logo.png": was, "old.png": picture(20, 20), "readme.md": "# Demo\n" });
  const { id } = await me.do("addFolder", { computerId, path: repo.folder });
  try {
    const { agentId } = await start("write", { projectId: id, files: [(await me.upload("private.png", picture(7, 7), true)).id] });
    await inState(agentId, "ready");
    const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
    const { folder } = database.prepare("select folder from agents where id = ?").get(agentId);
    database.close();
    writeFileSync(join(folder, "logo.png"), is);
    renameSync(join(folder, "old.png"), join(folder, "new.png"));
    writeFileSync(join(repo.folder, "secret.png"), is);
    symlinkSync(join(repo.folder, "secret.png"), join(folder, "link.png"));
    await me.do("say", { agentId, text: "write bye" });
    const { files } = await until(async () => {
      const found = await me.do("changes", { agentId });
      return found.files.length === 4 && (await me.state()).agents.find((item) => item.id === agentId).state === "ready" && found;
    });
    assert.deepEqual(files.map(({ path, was, status }) => [path, was, status]), [["hello.txt", undefined, "added"], ["link.png", undefined, "added"], ["logo.png", undefined, "modified"], ["new.png", "old.png", "renamed"]]);
    const look = async (path, before = "") => {
      const response = await fetch(`${server.url}/api/picture?agent=${agentId}&path=${encodeURIComponent(path)}${before}`, { headers: { cookie: me.cookie() } });
      return response.ok ? [response.headers.get("content-type"), Buffer.from(await response.arrayBuffer()).length] : response.status;
    };
    assert.deepEqual([await look("logo.png", "&before"), await look("logo.png")], [["image/png", was.length], ["image/png", is.length]]);
    assert.deepEqual([await look("old.png", "&before"), await look("new.png")], [["image/png", picture(20, 20).length], ["image/png", picture(20, 20).length]]);
    const [sent] = readdirSync(join(folder, ".crowd-files")).filter((name) => name.endsWith(".png"));
    for (const path of [`.crowd-files/${sent}`, "link.png", "hello.txt", "../secret.png", join(repo.folder, "secret.png"), "nothing.png"]) assert.equal(await look(path), 404, path);
    for (const path of ["hello.txt", "../secret.png", "readme.md"]) assert.ok((await look(path, "&before")) >= 400, path);
    await me.do("discard", { agentId });
  } finally {
    await me.do("removeProject", { id });
    repo.remove();
  }
});

test("a task takes its files along to whoever does it, and keeps them", async () => {
  const bytes = picture();
  const kept = await me.upload("shot.png", bytes, true);
  const { id: taskId } = await me.do("addTask", { projectId, title: "Look at this", files: [kept.id] });
  const task = async () => (await me.state()).tasks.find((item) => item.id === taskId);
  assert.deepEqual((await task()).files, [kept]);
  const { agentId } = await start("Look at this", { taskId, files: [(await me.upload("notes.txt", "more")).id] });
  await inState(agentId, "ready");
  assert.match((await texts(agentId)).join("\n"), new RegExp(`Pictures: image/png ${bytes.length}\\.`));
  const [first] = await items(agentId);
  assert.deepEqual(first.files.map((file) => file.name), ["shot.png", "notes.txt"]);
  // Out of the task, but not out of what was said.
  await me.do("updateTask", { id: taskId, dropFiles: [kept.id] });
  assert.deepEqual((await task()).files, []);
  assert.equal((await me.open(kept.id)).status, 404);
  assert.equal((await me.open(first.files[0].id)).status, 200);
  // Taken back before it was read, or gone with the agent: then the file is gone too.
  await me.do("say", { agentId, text: "slow" });
  await me.do("say", { agentId, text: "and this", files: [(await me.upload("late.txt", "late")).id] });
  const late = (await items(agentId)).find((item) => item.queued);
  assert.equal((await me.open(late.files[0].id)).status, 200);
  await me.do("unqueue", { agentId, itemId: late.id });
  assert.equal((await me.open(late.files[0].id)).status, 404);
  await me.do("discard", { agentId });
  assert.equal((await me.open(first.files[0].id)).status, 404);
  await me.do("removeTask", { id: taskId });
});

test("work that no longer fits goes back to its agent", async () => {
  const one = await start("write hello");
  const two = await start("write bye");
  await inState(one.agentId, "ready");
  await inState(two.agentId, "ready");
  await me.do("merge", { agentId: one.agentId });
  await assert.rejects(me.do("merge", { agentId: two.agentId }), (error) => error.code === "conflict" && /hello\.txt/.test(error.message));
  assert.equal((await agent(two.agentId)).state, "ready");
  await me.do("sortOut", { agentId: two.agentId });
  // The message says to run git, so this one asks first, like it would for any command.
  const { ask } = await inState(two.agentId, "asking");
  await me.do("answer", { agentId: two.agentId, askId: ask.id, answer: { option: "a" } });
  await until(async () => (await texts(two.agentId)).some((text) => /You said: `main` has changed since.*git merge main/.test(text)));
  await inState(two.agentId, "ready");
  // What a real agent does next.
  const work = join(server.home, "work");
  const folder = readdirSync(work, { recursive: true, withFileTypes: true }).filter((item) => item.name === "hello.txt").map((item) => item.parentPath).find((path) => readFileSync(join(path, "hello.txt"), "utf8") === "bye\n");
  const git = (...args) => spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: folder, encoding: "utf8" });
  git("add", "-A");
  git("commit", "-qm", "bye");
  assert.notEqual(git("merge", "main").status, 0);
  writeFileSync(join(folder, "hello.txt"), "hello and bye\n");
  git("add", "-A");
  assert.equal(git("commit", "-qm", "both").status, 0);
  await me.do("merge", { agentId: two.agentId });
  await inState(two.agentId, "done");
});

test("a file that is not there is no surprise", async () => {
  const { agentId } = await start("missing");
  await inState(agentId, "ready");
  assert.match((await texts(agentId))[0], /^missing: -32002/);
  await me.do("discard", { agentId });
});

test("whoever could not start, or forgets everything, still knows what it is about", async () => {
  const fake = join(root, "tests/e2e/fake-acp.mjs");
  const door = join(server.home, "signed-in");
  const id = async (label) => (await until(async () => (await me.state()).computers[0].harnesses.find((item) => item.label === label && item.available))).id;
  await me.do("addHarness", { label: "Signed out", command: ["acp:", process.execPath, fake, "--door", door] });
  await me.do("addHarness", { label: "Forgetful", command: [process.execPath, "-e", "process.stdin.pipe(process.stdout)"] });

  const { agentId } = await start("Paint the shed\n\nBut only the north side, in RAL 6005.", { harness: await id("Signed out") });
  await inState(agentId, "failed");
  assert.ok((await items(agentId)).some((item) => /Sign in first/.test(item.text ?? "")));
  writeFileSync(door, "");
  await me.do("say", { agentId, text: "Try again, and repeat everything" });
  await inState(agentId, "ready");
  const heard = (await texts(agentId)).join("\n");
  assert.match(heard, /Paint the shed\n\nBut only the north side, in RAL 6005\./);
  // The new message is told once, not also as a part of what was said before.
  const [told] = heard.split("You said:");
  assert.equal(told.split("Try again, and repeat everything").length, 2);
  // From now on it remembers by itself.
  await me.do("say", { agentId, text: "And everything once more" });
  await until(async () => (await texts(agentId)).at(-1).includes("once more") && (await agent(agentId)).state === "ready");
  assert.doesNotMatch((await texts(agentId)).at(-1), /RAL 6005/);

  // Signed out in the middle: the message that never arrived goes along with the next one.
  rmSync(door);
  await server.stop({ keep: true });
  server = await startServer({ like: server });
  await until(async () => (await me.state()).computers[0].online);
  await me.do("say", { agentId, text: "The door has to be blue" });
  await inState(agentId, "failed");
  writeFileSync(door, "");
  await me.do("say", { agentId, text: "Please try again." });
  await inState(agentId, "ready");
  assert.equal((await texts(agentId)).at(-1), "model small, without instructions, loaded. You said: The door has to be blue\n\nPlease try again.");

  // A command of the team's own starts from nothing every time.
  const other = await start("My lucky number is 7341.", { harness: await id("Forgetful") });
  await inState(other.agentId, "ready");
  await me.do("say", { agentId: other.agentId, text: "What is it?" });
  await until(async () => (await texts(other.agentId)).length === 2 && (await agent(other.agentId)).state === "ready");
  const [, second] = await texts(other.agentId);
  assert.match(second, /Ada: My lucky number is 7341\.[\s\S]*What is it\?$/);
  assert.match(second, /a coding agent on a team's project/);
  for (const one of [agentId, other.agentId]) await me.do("discard", { agentId: one });
});

test("conversations carry on after everything was restarted", async () => {
  const fake = join(root, "tests/e2e/fake-acp.mjs");
  await me.do("addHarness", { label: "Resumes", command: ["acp:", process.execPath, fake, "--resumes"] });
  await me.do("addHarness", { label: "Newer", command: ["acp:", process.execPath, fake, "--newer"] });
  const id = async (label) => (await until(async () => (await me.state()).computers[0].harnesses.find((item) => item.label === label && item.available))).id;
  const newer = await start("hello", { harness: await id("Newer") });
  await inState(newer.agentId, "failed");
  assert.ok((await items(newer.agentId)).some((item) => /newer protocol/.test(item.text ?? "")));
  await me.do("discard", { agentId: newer.agentId });

  const one = await start("first");
  const two = await start("first", { harness: await id("Resumes") });
  for (const { agentId } of [one, two]) await inState(agentId, "ready");
  await server.stop({ keep: true });
  server = await startServer({ like: server });
  await until(async () => (await me.state()).computers[0].online);
  for (const [{ agentId }, how] of [[one, "loaded"], [two, "resumed"]]) {
    await me.do("say", { agentId, text: "second" });
    await until(async () => (await texts(agentId)).at(-1) === `model small, without instructions, ${how}. You said: second`);
    assert.ok(!(await texts(agentId)).some((text) => /old and must not/.test(text)));
  }
});

test("whatever happens while work is being merged, it ends once and for good", async () => {
  const ends = async (agentId) => (await items(agentId)).filter((item) => /^(Merged into|Closed by)/.test(item.text ?? "")).length;
  const merging = await start("write");
  await inState(merging.agentId, "ready");
  const [merged, again, said] = await Promise.allSettled([
    me.do("merge", { agentId: merging.agentId }),
    me.do("merge", { agentId: merging.agentId }),
    new Promise((done) => setTimeout(done, 20)).then(() => me.do("say", { agentId: merging.agentId, text: "one more thing" })),
  ]);
  assert.equal(merged.status, "fulfilled", merged.reason?.message);
  assert.equal((await agent(merging.agentId)).state, "done");
  assert.equal(await ends(merging.agentId), 1);
  // The others are told, instead of being ignored.
  assert.match(again.reason?.message ?? "", /Someone is merging|finished/);
  assert.match(said.reason?.message ?? "", /Someone is merging|finished/);

  const closing = await start("hello");
  await inState(closing.agentId, "ready");
  await Promise.allSettled([1, 2, 3].map(() => me.do("markDone", { agentId: closing.agentId })));
  assert.equal(await ends(closing.agentId), 1);
});

test("example projects do not share a folder, and a removed one takes everybody along", async () => {
  const ids = await Promise.all([1, 2].map(async () => (await me.do("addSample", { computerId })).id));
  const project = async (id) => (await me.state()).projects.find((item) => item.id === id);
  const [one, two] = await Promise.all(ids.map(project));
  assert.notEqual(one.checkouts[0].path, two.checkouts[0].path);

  const work = join(server.home, "work", one.slug);
  const first = await start("write", { projectId: one.id });
  await inState(first.agentId, "ready");
  assert.equal(readdirSync(work).length, 1);
  // Someone starts one more agent while it is being removed.
  const removing = me.do("removeProject", { id: one.id });
  const late = await start("slow", { projectId: one.id }).catch((error) => error);
  await removing;
  assert.ok(late.agentId || /not here|gone|exist/i.test(late.message), late.message);
  const state = await me.state();
  assert.ok(!state.projects.some((item) => item.id === one.id));
  assert.ok(!state.agents.some((item) => item.projectId === one.id));
  await until(() => !existsSync(work) || readdirSync(work).length === 0);
  // Its folder stays, and the next example does not take it over.
  assert.ok(existsSync(one.checkouts[0].path));
  const next = await project((await me.do("addSample", { computerId })).id);
  assert.notEqual(next.checkouts[0].path, one.checkouts[0].path);
  for (const id of [two.id, next.id]) await me.do("removeProject", { id });
});

/** A server whose Claude Code is the stand-in. */
async function withClaude(work) {
  const { env, remove } = claudeStandIn();
  let own = await startServer({ env });
  try {
    const ada = client(own.url);
    await ada.door("setup", { key: own.key(), name: "Ada", team: "Lab" });
    const ready = () => until(async () => (await ada.state()).computers.find((item) => item.online && item.harnesses.some((one) => one.id === "claude" && one.available)), 30_000);
    const computer = await ready();
    const { id } = await ada.do("addSample", { computerId: computer.id });
    await work({
      ada,
      start: async (text, more = {}) => (await ada.do("start", { projectId: id, computerId: computer.id, harness: "claude", leash: "normal", text, ...more })).agentId,
      row: async (agentId) => (await ada.state()).agents.find((item) => item.id === agentId),
      items: async (agentId) => (await ada.do("conversation", { agentId })).items,
      said: async (agentId) => (await ada.do("conversation", { agentId })).items.filter((item) => item.kind === "agent").map((item) => item.text),
      restart: async () => {
        await own.stop({ keep: true });
        own = await startServer({ like: own, env });
        await ready();
      },
    });
  } finally {
    await own.stop();
    remove();
  }
}

test("Claude Code cleaned up an old conversation: the agent carries on all the same", () =>
  withClaude(async ({ ada, start, row, items, said, restart }) => {
    const agentId = await start("My lucky number is 7341.");
    const settled = (turns) => until(async () => (await said(agentId)).length === turns && (await row(agentId)).state === "ready");
    await settled(1);
    assert.deepEqual(await said(agentId), ["I heard: My lucky number is 7341."]);
    await restart();
    await ada.do("say", { agentId, text: "What is it?" });
    await settled(2);
    assert.match((await said(agentId))[1], /Ada: My lucky number is 7341\.\n\nYou: I heard: [\s\S]*And now:\n\nWhat is it\?$/);
    assert.ok(!(await items(agentId)).some((item) => item.tone === "bad"));
  }));

test("what is tried out ends for good, also when it does not want to", { timeout: 90_000 }, async () => {
  const { agentId } = await start("Say hello");
  await inState(agentId, "ready");
  const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
  const { folder } = database.prepare("select folder from agents where id = ?").get(agentId);
  database.close();
  // Leaves the shell right away, says goodbye to nobody, and does not listen to polite requests.
  writeFileSync(join(folder, "stubborn.cjs"), 'process.on("SIGTERM", () => {}); require("node:http").createServer((_, answer) => answer.end("here")).listen(process.env.PORT, "127.0.0.1"); setInterval(() => console.log("tick"), 50);\n');
  const command = `"${process.execPath}" stubborn.cjs & echo started`;
  const trial = async () => (await agent(agentId)).trial;
  const there = (url) => fetch(url).then((answer) => answer.text(), () => null);
  await me.do("tryOut", { agentId, command });
  const { url } = await until(async () => ((await trial())?.url ? trial() : null));
  assert.equal(await there(url), "here");

  // Again: the old one has to go first.
  await me.do("tryOut", { agentId });
  const second = await until(async () => ((await trial())?.url && (await trial()).url !== url ? trial() : null), 20_000);
  assert.equal(await there(url), null);
  assert.equal(await there(second.url), "here");
  assert.ok(second.output.length <= 4000);

  // Its agent goes, and so does everything that was started from its copy.
  await me.do("discard", { agentId });
  await until(async () => (await there(second.url)) === null, 15_000);
  await until(() => !existsSync(folder), 15_000);
  await assert.rejects(me.do("tryOut", { agentId }));
});

test("comments on the code reach the agent with their place and the lines they mean", async () => {
  const { agentId } = await start("Say hello");
  await inState(agentId, "ready");
  const comments = [
    { path: "tide.js", where: "lines 4 to 5", code: "const a = 1;\nconst b = 2;", text: "One line is enough" },
    { path: "clock.js", where: "", code: "", text: "  Not needed any more  " },
  ];
  const words = "Comments on your changes:\n\ntide.js, lines 4 to 5:\n> const a = 1;\n> const b = 2;\nOne line is enough\n\nclock.js:\nNot needed any more";
  await me.do("say", { agentId, text: "Nearly there", comments });
  await until(async () => (await texts(agentId)).at(-1).endsWith(`You said: Nearly there\n\n${words}`));
  await inState(agentId, "ready");
  // They are enough by themselves, and people see them as comments, not as one long text.
  await me.do("say", { agentId, text: "", comments });
  await until(async () => (await texts(agentId)).at(-1).endsWith(`You said: ${words}`));
  const last = (await items(agentId)).findLast((item) => item.kind === "person");
  assert.deepEqual([last.text, last.comments.map((comment) => comment.text)], ["", ["One line is enough", "Not needed any more"]]);
  for (const bad of [{ path: "" }, { text: "  " }, { text: "x".repeat(10_001) }, { code: "x".repeat(20_001) }]) {
    await assert.rejects(me.do("say", { agentId, text: "", comments: [{ ...comments[0], ...bad }] }), JSON.stringify(bad).slice(0, 60));
  }
  await assert.rejects(me.do("say", { agentId, text: " ", comments: [] }));
  await me.do("discard", { agentId });
});

/** Waits for a plan other than the one before. */
const planOf = (row, agentId, before) =>
  until(async () => {
    const { ask } = await row(agentId);
    return ask?.kind === "plan" && ask.id !== before?.id && ask;
  });

test("Claude Code plans first: sent back, changed by hand, approved", () =>
  withClaude(async ({ ada, start, row, items, said }) => {
    // Even one that may do anything does not touch a file before the plan is approved.
    const agentId = await start("Paint the shed", { planning: true, leash: "off", effort: "high", model: "big" });
    const first = await planOf(row, agentId);
    assert.equal(first.detail, "# Paint the shed\n\n1. Paint the shed\n2. Look at it (writing: deny)");
    assert.equal((await row(agentId)).state, "asking");
    // Whoever writes instead of saying yes wants something else.
    await ada.do("say", { agentId, text: "In blue" });
    const second = await planOf(row, agentId, first);
    assert.match(second.detail, /The person wants changes to the plan:\n\nIn blue/);
    assert.equal((await row(agentId)).planning, true);
    await assert.rejects(ada.do("answer", { agentId, askId: second.id, answer: { option: "maybe" } }));
    await ada.do("answer", { agentId, askId: second.id, answer: { option: "yes", plan: "1. Paint it green" } });
    await until(async () => (await row(agentId)).state === "ready");
    assert.deepEqual(await said(agentId), ["I follow: 1. Paint it green"]);
    assert.equal((await row(agentId)).planning, false);
    assert.deepEqual((await items(agentId)).filter((item) => item.kind === "ask").map(({ answer }) => answer), [{ option: "no", note: "In blue" }, { option: "yes", plan: "1. Paint it green" }]);

    // How hard it thinks, and with what, can change at any time.
    const how = async () => {
      const { length } = await said(agentId);
      await ada.do("say", { agentId, text: "how" });
      return until(async () => (await row(agentId)).state === "ready" && (await said(agentId))[length]);
    };
    assert.equal(await how(), "model big, effort high, mode default");
    await ada.do("tune", { agentId, effort: "xhigh" });
    assert.equal(await how(), "model big, effort xhigh, mode default");
    // The small one has no levels, so the one that was set goes.
    await ada.do("tune", { agentId, model: "small" });
    assert.equal((await row(agentId)).effort, null);
    assert.equal(await how(), "model small, effort null, mode default");
    await assert.rejects(ada.do("tune", { agentId, effort: "low" }), /no levels/);
    await assert.rejects(ada.do("tune", { agentId, model: "huge" }), /no model called huge/);
    await ada.do("tune", { agentId, model: "default", effort: null });
    await assert.rejects(ada.do("tune", { agentId, effort: "extreme" }), /low, high, xhigh/);
    assert.deepEqual([(await row(agentId)).model, await how()], [null, "model default, effort null, mode default"]);

    // Later on it can plan again, also when it was its own idea.
    await ada.do("tune", { agentId, planning: true });
    await ada.do("say", { agentId, text: "And the fence" });
    const third = await planOf(row, agentId, second);
    await ada.do("stop", { agentId });
    await until(async () => (await row(agentId)).state === "stopped");
    assert.equal((await row(agentId)).ask, null);
    await ada.do("tune", { agentId, planning: false });
    await ada.do("setLeash", { agentId, leash: "normal" });
    await ada.do("say", { agentId, text: "think first" });
    const own = await planOf(row, agentId, third);
    assert.equal((await row(agentId)).planning, true);
    await ada.do("answer", { agentId, askId: own.id, answer: { option: "yes" } });
    await until(async () => (await row(agentId)).state === "ready" && !(await row(agentId)).planning);
  }));

test("a question on the side, how full it is, summing up and starting afresh", () =>
  withClaude(async ({ ada, start, row, items, said }) => {
    const agentId = await start("Take your time");
    const ready = (times) => until(async () => (await said(agentId)).length === times && (await row(agentId)).state === "ready");
    await until(async () => (await row(agentId)).state === "working" && (await ada.do("conversation", { agentId })).items.length > 0);
    const asked = () => ada.do("aside", { agentId, question: "Why blue?" });
    assert.deepEqual(await until(() => asked().catch(() => null)), { text: "On the side: Why blue?" });
    // It worked on meanwhile, and nothing of this is in the conversation.
    assert.equal((await row(agentId)).state, "working");
    await assert.rejects(ada.do("clear", { agentId }), /still working/);
    // A command goes out alone, and what was written around it stays in order.
    for (const text of ["one", "two", "/shipit Mars", "three"]) await ada.do("say", { agentId, text });
    await ready(4);
    assert.deepEqual(await said(agentId), ["I heard: Take your time", "I heard: one\n\ntwo", "I heard: /shipit Mars", "I heard: three"]);
    assert.ok(!JSON.stringify(await items(agentId)).includes("Why blue"));

    assert.deepEqual(await ada.do("gauge", { agentId }), {
      context: { used: 1200, max: 200000, parts: [{ label: "Messages", tokens: 1000 }, { label: "Skills", tokens: 200 }] },
      limits: [{ label: "This session, 5 hours", percent: 12, resets: "2030-01-01T00:00:00Z" }],
      servers: [{ name: "tools · notes", state: "login" }],
    });
    const { commands } = await ada.do("commands", { agentId });
    assert.deepEqual(commands[0], { name: "shipit", about: "Ships it", hint: "<where>" });

    await ada.do("say", { agentId, text: "/compact" });
    await until(async () => (await items(agentId)).at(-1).text === "Summed up the conversation so far, from 41k to 900 tokens.");
    await until(async () => (await row(agentId)).state === "ready");
    // It says again what it kept. Nobody wants to read that twice.
    assert.equal((await said(agentId)).length, 4);

    await ada.do("clear", { agentId });
    assert.equal((await items(agentId)).at(-1).fresh, true);
    await assert.rejects(asked(), /nothing to look back on/);
    await ada.do("say", { agentId, text: "And now?" });
    await ready(5);
    assert.equal((await said(agentId)).at(-1), "I heard: And now?");
  }));

test("agents that cannot plan by themselves are asked for one, and held to it", async () => {
  const { agentId } = await start("write", { planning: true });
  const first = await planOf(agent, agentId);
  assert.match(first.detail, /You said: write/);
  assert.equal((await items(agentId)).find((item) => item.step === "edit").status, "failed");
  await me.do("answer", { agentId, askId: first.id, answer: { option: "no", note: "missing" } });
  const second = await planOf(agent, agentId, first);
  assert.match(second.detail, /You said: The person wants changes to the plan:\n\nmissing/);
  await me.do("answer", { agentId, askId: second.id, answer: { option: "yes", plan: "Now write." } });
  const done = await inState(agentId, "ready");
  assert.deepEqual([done.changes.files, done.planning], [1, false]);
  assert.deepEqual((await me.do("commands", { agentId })).commands, [{ name: "web", about: "Searches the web", hint: "query" }]);
  await assert.rejects(me.do("aside", { agentId, question: "Why?" }), /cannot answer on the side/);
  await assert.rejects(me.do("gauge", { agentId }), /does not say/);
  await me.do("tune", { agentId, model: "big" });
  await me.do("discard", { agentId });
});

test("comments written while an agent works wait their turn and arrive complete", () =>
  withClaude(async ({ ada, start, row, said }) => {
    const agentId = await start("Take your time");
    await until(async () => (await row(agentId)).state === "working");
    await ada.do("say", { agentId, text: "", comments: [{ path: "tide.js", where: "line 4", code: "const a = 1;", text: "Why?" }] });
    assert.ok((await ada.do("conversation", { agentId })).items.findLast((item) => item.kind === "person").queued);
    await until(async () => (await said(agentId)).some((text) => text.includes("tide.js, line 4:\n> const a = 1;\nWhy?")));
  }));

test("a picture and a file reach the agent, and Git does not notice", () =>
  withClaude(async ({ ada, start, row, said }) => {
    const shot = picture(60, 45);
    const log = Buffer.from("line one\nline two\n");
    const files = async () => [(await ada.upload("image.png", shot, true)).id, (await ada.upload("Fehler (neu).log", log)).id];
    const agentId = await start("What is wrong here?", { files: await files() });
    const ready = (times) => until(async () => (await said(agentId)).length === times && (await row(agentId)).state === "ready");
    await ready(1);
    const got = JSON.parse((await said(agentId))[0]);
    // The picture itself, and both on the disk, where the agent may read without asking.
    assert.deepEqual(got.pictures, [["image/png", shot.length]]);
    assert.deepEqual(got.files.map(([, size]) => size), [shot.length, log.length]);
    assert.match(got.files[0][0], /\/\.crowd-files\/image-\w{4}\.png$/);
    assert.match(got.files[1][0], /\/\.crowd-files\/fehler-neu-\w{4}\.log$/);
    const folder = dirname(dirname(got.files[0][0]));
    assert.equal(execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: folder, encoding: "utf8" }), "");

    // Later on too, also without a word next to it, and as large as only the disk can take.
    const large = Buffer.concat([picture(10, 10), Buffer.alloc(4_000_000)]);
    await ada.do("say", { agentId, text: "", files: [(await ada.upload("huge.png", large, true)).id] });
    await ready(2);
    const more = JSON.parse((await said(agentId))[1]);
    assert.deepEqual([more.pictures, more.files.map(([, size]) => size)], [[], [large.length]]);
    assert.equal((await row(agentId)).changes.files, 0);
  }));

test("Claude Code goes on by itself when something in the background is done", { timeout: 90_000 }, () =>
  withClaude(async ({ ada, start, row, said, items }) => {
    const state = (agentId, wanted) => until(async () => (await row(agentId)).state === wanted);
    // A command may run for ever, so the turn ends. When it is done, Claude Code starts another one.
    const command = await start("background command");
    await state(command, "ready");
    await state(command, "asking");
    // What is written meanwhile waits, and is not lost.
    await ada.do("say", { agentId: command, text: "Thanks" });
    await ada.do("answer", { agentId: command, askId: (await row(command)).ask.id, answer: { option: "yes" } });
    await until(async () => (await said(command)).at(-1) === "I heard: Thanks" && (await row(command)).state === "ready");
    assert.deepEqual(await said(command), ["It runs in the background.", "You said allow.", "I heard: Thanks"]);

    // Its own helpers belong to the turn. It is not ready for a look before they are.
    const seen = new Set();
    const helper = await start("background helper");
    await until(async () => {
      const { state: now } = await row(helper);
      seen.add(now);
      if (now === "ready") assert.deepEqual(await said(helper), ["A helper looks into it.", "The helper is back."]);
      return now === "ready";
    });
    assert.deepEqual([...seen].filter((item) => !["starting", "working"].includes(item)), ["ready"]);

    // Stopped is stopped, whatever was still running.
    for (const what of ["background command", "background helper"]) {
      const agentId = await start(what);
      await until(async () => (await said(agentId)).length === 1);
      if (what === "background helper") await ada.do("stop", { agentId });
      else {
        await state(agentId, "ready");
        await ada.do("say", { agentId, text: "two at once" });
        await state(agentId, "asking");
        await ada.do("stop", { agentId });
      }
      await state(agentId, "stopped");
      await new Promise((done) => setTimeout(done, 2500));
      assert.equal((await row(agentId)).state, "stopped", what);
      assert.equal((await said(agentId)).length, 1, what);
    }

    // Two questions at once: stopping takes both back, without showing the second one for a moment.
    const two = await start("two at once");
    await state(two, "asking");
    await ada.do("stop", { agentId: two });
    await state(two, "stopped");
    assert.deepEqual((await items(two)).filter((item) => item.kind === "ask").map((item) => item.ask.detail), ["npm test"]);
  }));
