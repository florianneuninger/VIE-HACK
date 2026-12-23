import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { client, makeRepo, root, startServer, until } from "./helpers.mjs";

let server;
let owner;
const computer = async (who = owner) => (await who.state()).computers.find((item) => item.isServer);
const agent = async (id, who = owner) => (await who.state()).agents.find((item) => item.id === id);
const inState = (id, state, who = owner) =>
  until(async () => {
    const row = await agent(id, who);
    assert.equal(row?.state, state);
    return row;
  });

before(async () => {
  server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1" } });
  owner = client(server.url);
});
after(() => server?.stop());

test("setting up needs the key from the terminal", async () => {
  assert.equal((await owner.door("status")).needsSetup, true);
  const input = { name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" };
  await assert.rejects(owner.door("setup", { ...input, key: "NOPE-NOPE-NOPE" }), { code: "bad_key" });
  await owner.door("setup", { ...input, key: server.key() });
  const state = await owner.state();
  assert.equal(state.me.role, "owner");
  assert.equal(state.team.name, "Lab");
  await assert.rejects(client(server.url).door("setup", { ...input, key: server.key() }));
});

test("nobody gets in without an account, and other websites cannot act", async () => {
  await assert.rejects(client(server.url).state(), { status: 401 });
  const response = await fetch(`${server.url}/api/do/renameTeam`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: owner.cookie(), origin: "https://evil.example" },
    body: JSON.stringify({ name: "Taken" }),
  });
  assert.equal(response.status, 403);
  assert.equal((await fetch(`${server.url}/api/runner/stream`)).status, 401);
  assert.equal((await fetch(`${server.url}/api/tools/read_board`, { method: "POST", body: "{}" })).status, 401);
});

let sample;
test("the sample project is ready to work on", async () => {
  const { id } = await until(computer);
  await until(async () => (await computer()).online && (await computer()).harnesses.some((item) => item.id === "practice"));
  sample = (await owner.do("addSample", { computerId: id })).id;
  const state = await owner.state();
  assert.equal(state.projects.find((item) => item.id === sample).checkouts[0].state, "ready");
  assert.equal(state.tasks.length, 3);
});

test("an agent asks, edits, runs the tests, and its work is merged", async () => {
  const { id: computerId } = await computer();
  const task = (await owner.state()).tasks.find((item) => item.number === 1);
  const { agentId } = await owner.do("start", { projectId: sample, computerId, harness: "practice", leash: "normal", taskId: task.id, text: task.title });
  const asking = await inState(agentId, "asking");
  assert.equal(asking.ask.kind, "question");
  await owner.do("answer", { agentId, askId: asking.ask.id, answer: { answers: { format: ["in 2 h 14 min"] } } });
  const second = await until(async () => {
    const row = await agent(agentId);
    return row.ask?.kind === "permission" && row;
  });
  assert.equal(second.ask.detail, "node --test");
  await assert.rejects(owner.do("answer", { agentId, askId: asking.ask.id, answer: { option: "yes" } }), { code: "answered" });
  await owner.do("answer", { agentId, askId: second.ask.id, answer: { option: "yes" } });
  const done = await inState(agentId, "ready");
  assert.equal(done.changes.files, 3);
  assert.match(done.branch, /^[a-z-]+\/show-the-time-left/);

  const { files } = await owner.do("changes", { agentId });
  assert.deepEqual(files.map((file) => file.path).sort(), ["clock.js", "test/tide.test.js", "tide.js"]);
  assert.match(files.find((file) => file.path === "tide.js").patch, /\+export function timeLeft/);

  const { items } = await owner.do("conversation", { agentId });
  assert.equal(items[0].kind, "person");
  const test = items.find((item) => item.kind === "step" && item.step === "run");
  assert.equal(test.status, "ok", test.output);

  await owner.do("merge", { agentId });
  await inState(agentId, "done");
  const repo = (await owner.state()).projects.find((item) => item.id === sample).checkouts[0].path;
  assert.match(readFileSync(join(repo, "tide.js"), "utf8"), /timeLeft/);
  assert.equal(existsSync(join(server.home, "work", "tide-clock", done.branch.replaceAll("/", "-"))), false);
  assert.equal((await owner.state()).tasks.find((item) => item.id === task.id).done, true);
});

test("two agents on one file: a person decides", async () => {
  const { id: computerId } = await computer();
  const start = (text) => owner.do("start", { projectId: sample, computerId, harness: "practice", leash: "off", text });
  const one = await start("Reject times that do not exist");
  const two = await start("Say how long until high tide");
  const ask = await inState(two.agentId, "asking");
  await owner.do("answer", { agentId: two.agentId, askId: ask.ask.id, answer: { answers: { format: ["02:14"] } } });
  await inState(one.agentId, "ready");
  await inState(two.agentId, "ready");
  // The second one found its work already there and only touched nothing or the tests.
  const { overlaps } = await owner.state();
  if (overlaps.length > 0) {
    await owner.do("settle", { projectId: sample, paths: [overlaps[0].path], keep: one.agentId });
    const state = await owner.state();
    assert.equal(state.locks[0].agentId, one.agentId);
    await inState(two.agentId, "ready");
  }
  await owner.do("discard", { agentId: two.agentId });
  await owner.do("discard", { agentId: one.agentId });
  assert.equal((await owner.state()).overlaps.length, 0);
});

test("a message waits its turn, and stopping works", async () => {
  const { id: computerId } = await computer();
  const { agentId } = await owner.do("start", { projectId: sample, computerId, harness: "practice", leash: "normal", text: "Show how long until high tide" });
  await inState(agentId, "asking");
  await owner.do("say", { agentId, text: "Also write a readme" });
  assert.equal((await owner.do("conversation", { agentId })).items.at(-1).queued, true);
  await owner.do("sendNow", { agentId });
  const row = await inState(agentId, "ready");
  assert.equal(row.ask, null);
  const { items } = await owner.do("conversation", { agentId });
  assert.ok(items.some((item) => item.kind === "agent" && /README/.test(item.text)));
  await owner.do("say", { agentId, text: "Show how long until high tide" });
  await inState(agentId, "asking");
  await owner.do("stop", { agentId });
  await inState(agentId, "stopped");
  await owner.do("discard", { agentId });
});

let member;
test("teammates join through a link and see the board, not private conversations", async () => {
  const { link } = await owner.do("invite", { role: "member" });
  const code = link.split("/").at(-1);
  member = client(server.url);
  assert.equal((await member.door(`invite?code=${code}`)).role, "member");
  await member.door("join", { code, name: "Grace", email: "grace@example.com", password: "another long one" });
  await assert.rejects(client(server.url).door("join", { code, name: "Eve", email: "eve@example.com", password: "another long one" }));

  const { id: computerId } = await computer();
  const { agentId } = await owner.do("start", { projectId: sample, computerId, harness: "practice", leash: "off", text: "Write a readme" });
  await inState(agentId, "ready");
  const seen = await agent(agentId, member);
  assert.equal(seen.state, "ready");
  await assert.rejects(member.do("conversation", { agentId }), { status: 403 });
  await assert.rejects(member.do("say", { agentId, text: "hi" }), { status: 403 });
  await assert.rejects(member.do("discard", { agentId }), { status: 403 });
  await owner.do("setOpen", { agentId, open: true });
  assert.ok((await member.do("conversation", { agentId })).items.length > 0);
  await assert.rejects(member.do("invite", { role: "admin" }), { status: 403 });
  await assert.rejects(member.do("browse", { computerId, path: null }), { status: 403 });
  await owner.do("discard", { agentId });
});

test("a teammate links a computer of their own and works there", async () => {
  const home = mkdtempSync(join(tmpdir(), "crowd-laptop-"));
  const { code } = await member.do("linkCode");
  const log = [];
  const laptop = spawn(process.execPath, [join(root, "public/crowd.mjs"), "connect", server.url, code], {
    env: { ...process.env, CROWD_HOME: home, CROWD_ONLY_PRACTICE: "1", CROWD_PRACTICE_PACE: "0.05", CROWD_PLAIN_PATH: "1" },
  });
  laptop.stdout.on("data", (chunk) => log.push(String(chunk)));
  laptop.stderr.on("data", (chunk) => log.push(String(chunk)));
  const repo = makeRepo();
  try {
    const mine = await until(async () => {
      const row = (await member.state()).computers.find((item) => !item.isServer);
      assert.ok(row?.online && row.harnesses.length > 0, log.join(""));
      return row;
    });
    // A code works once, and of many only the last few do.
    const redeem = async (text) => (await fetch(`${server.url}/api/runner/link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: text, name: "x" }) })).status;
    const codes = [];
    for (let count = 0; count < 6; count += 1) codes.push((await member.do("linkCode")).code);
    assert.equal(await redeem(code), 403);
    assert.equal(await redeem(codes[0]), 403);
    await assert.rejects(member.do("start", { projectId: sample, computerId: mine.id, harness: "practice", leash: "off", text: "x" }), { code: "no_folder" });
    const { id: projectId } = await member.do("addFolder", { computerId: mine.id, path: repo.folder });
    await assert.rejects(owner.do("start", { projectId, computerId: mine.id, harness: "practice", leash: "off", text: "x" }), { status: 403 });
    await assert.rejects(owner.do("browse", { computerId: mine.id, path: "/" }), { status: 403 });

    const { agentId } = await member.do("start", { projectId, computerId: mine.id, harness: "practice", leash: "off", text: "Leave a note" });
    await inState(agentId, "ready", member);

    // The line drops and comes back: nothing is lost, and the project folder itself was never touched.
    assert.equal(repo.git("status", "--porcelain").trim(), "");
    writeFileSync(join(repo.folder, "app.js"), "export const answer = 43;\n");
    await member.do("merge", { agentId });
    assert.match(repo.git("log", "--oneline", "-3"), /Leave a note/);
    assert.equal(readFileSync(join(repo.folder, "app.js"), "utf8"), "export const answer = 43;\n");

    laptop.kill("SIGTERM");
    await until(async () => !(await member.state()).computers.find((item) => item.id === mine.id).online);
    await assert.rejects(member.do("start", { projectId, computerId: mine.id, harness: "practice", leash: "off", text: "x" }), { code: "offline" });
  } finally {
    laptop.kill("SIGKILL");
    repo.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("agents use the board through their own tools", async () => {
  const { id: computerId } = await computer();
  // The token an agent gets, taken from a program that only prints its environment.
  await owner.do("addHarness", { label: "Printer", command: ["sh", "-c", "cat > /dev/null; echo $CROWD_AGENT_TOKEN"] });
  const harness = await until(async () => (await computer()).harnesses.find((item) => item.label === "Printer" && item.available));
  const { agentId } = await owner.do("start", { projectId: sample, computerId, harness: harness.id, leash: "off", text: "Print the token" });
  await inState(agentId, "ready");
  const token = (await owner.do("conversation", { agentId })).items.find((item) => item.kind === "agent").text.trim();
  const tool = async (name, input = {}) => {
    const response = await fetch(`${server.url}/api/tools/${name}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(input) });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    return body;
  };
  const board = await tool("read_board");
  assert.equal(board.project.name, "tide-clock");
  const { added } = await tool("add_tasks", { tasks: [{ title: "Draw a tide curve" }, { title: "Colour the curve", after: ["Draw a tide curve"] }] });
  assert.equal(added.length, 2);
  const tasks = (await owner.state()).tasks;
  assert.deepEqual(tasks.find((item) => item.title === "Colour the curve").needs, [tasks.find((item) => item.title === "Draw a tide curve").id]);
  assert.deepEqual((await tool("claim_files", { paths: ["./tide.js"] })).claimed, ["tide.js"]);
  await assert.rejects(tool("claim_files", { paths: ["../secret"] }));
  // A model that gets a call wrong hears what is wrong with it, instead of a shrug.
  for (const [name, input, says] of [
    ["add_tasks", {}, /does not fit add_tasks\. tasks: /],
    ["add_tasks", { tasks: [{ name: "No title" }] }, /tasks\.0\.title: /],
    ["update_task", { number: "one" }, /number: /],
    ["claim_files", { paths: "tide.js" }, /paths: /],
    ["message_agent", { to: 7, text: null }, /to: /],
    ["ask_person", [], /The input: /],
    ["ask_person", { question: "  " }, /Write the question/],
    ["constructor", {}, /no tool called constructor/],
  ]) await assert.rejects(tool(name, input), says, name);
  await tool("ask_person", { question: "Blue or green?", options: ["Blue", "Green"] });
  assert.equal((await agent(agentId)).ask.title, "Blue or green?");
  // This program cannot plan, but the rule is the same for all of them.
  await assert.rejects(owner.do("tune", { agentId, planning: true }), /cannot show a plan first/);
  const planning = (yes) => {
    const database = new DatabaseSync(join(server.home, "crowd.db"));
    database.prepare("update agents set planning = ? where id = ?").run(yes, agentId);
    database.close();
  };
  planning(1);
  await assert.rejects(tool("start_helper", { task: "Write a readme" }), /You are planning/);
  planning(0);
  const { started } = await tool("start_helper", { task: "Write a readme", harness: "practice" });
  await until(async () => (await owner.state()).agents.some((item) => item.name === started && item.parentId === agentId && item.state === "ready"));
  await owner.do("discard", { agentId });
  await assert.rejects(tool("read_board"));
});

test("an owner who forgot the password gets back in from the server itself, and nobody else does", async () => {
  const other = await startServer({ team: true });
  try {
    const owner = client(other.url);
    await owner.door("setup", { key: other.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const command = (...words) => {
      const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, "scripts/start.mjs"), "--new-password", ...words], { env: { ...process.env, CROWD_HOME: other.home }, encoding: "utf8" });
      return { status, said: stdout + stderr };
    };
    // Over the network there is nothing to guess: without the command there is no secret, not even an empty one.
    for (const proof of [" ", "0".repeat(64), other.key()]) {
      await assert.rejects(client(other.url).door("rescue", { proof, email: "ada@example.com" }), { status: 403 });
    }
    const lost = command("eve@example.com");
    assert.equal(lost.status, 1);
    assert.match(lost.said, /Nobody here uses that email. These accounts exist: ada@example.com/);
    const { status, said } = command("Ada@example.com");
    assert.equal(status, 0, said);
    const [, link, code] = /(http\S+\/join\/(\S+))/.exec(said);
    assert.ok(link.startsWith(other.url), link);
    assert.equal(existsSync(join(other.home, "rescue.key")), false);
    await client(other.url).door("join", { code, password: "another long one" });
    // The old session and the old password are gone, and the link worked once.
    await assert.rejects(owner.state(), { status: 401 });
    await assert.rejects(client(other.url).door("in", { email: "ada@example.com", password: "a long password" }), { status: 401 });
    await assert.rejects(client(other.url).door("join", { code, password: "a third long one" }), { status: 404 });
    const back = client(other.url);
    await back.door("in", { email: "ada@example.com", password: "another long one" });
    assert.equal((await back.state()).people[0].role, "owner");
  } finally {
    await other.stop();
  }
  assert.match(spawnSync(process.execPath, [join(root, "scripts/start.mjs"), "--new-password", "ada@example.com"], { env: { ...process.env, CROWD_HOME: other.home }, encoding: "utf8" }).stderr, /No server is running/);
  rmSync(other.home, { recursive: true, force: true });
});

test("a stranger can neither keep guessing nor use up the tries of others", async () => {
  const other = await startServer({ team: true });
  try {
    const ada = client(other.url);
    await ada.door("setup", { key: other.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const from = (address) => ({ "content-type": "application/json", "x-forwarded-for": address });
    const signIn = async (address, email, password) => (await fetch(`${other.url}/api/door/in`, { method: "POST", headers: from(address), body: JSON.stringify({ email, password }) })).status;
    const guess = () => signIn("9.9.9.9", "ada@example.com", "wrong wrong");
    for (let at = 0; at < 10; at += 1) assert.equal(await guess(), 401);
    assert.equal(await guess(), 429);
    // Flooding it with made-up addresses once emptied the counters, and the guessing could go on.
    for (let at = 0; at < 5200; at += 100) await Promise.all(Array.from({ length: 100 }, (_, more) => signIn("9.9.9.9", `x${at + more}@example.com`, "nope")));
    assert.equal(await guess(), 429);
    assert.equal(await signIn("1.2.3.4", "ada@example.com", "a long password"), 200, "the real Ada, somewhere else, gets in");
    // The same for invitations.
    const code = (await ada.do("invite", { role: "member" })).link.split("/").pop();
    const look = async (address, what) => (await fetch(`${other.url}/api/door/invite?code=${what}`, { headers: from(address) })).status;
    for (let at = 0; at < 100; at += 1) assert.equal(await look("9.9.9.9", `nope${at}`), 404);
    assert.equal(await look("9.9.9.9", code), 429);
    assert.equal(await look("1.2.3.4", code), 200);
  } finally {
    await other.stop();
  }
});

test("a project's main branch has to be a branch", async () => {
  const project = (await owner.state()).projects[0];
  for (const defaultBranch of ["+refs/heads/a:refs/heads/b", "--upload-pack=touch x", "a b"]) {
    await assert.rejects(owner.do("updateProject", { id: project.id, defaultBranch }), { status: 400, message: /is not a name for a branch/ });
  }
  await owner.do("updateProject", { id: project.id, defaultBranch: "feature/größe" });
  assert.equal((await owner.state()).projects[0].defaultBranch, "feature/größe");
  await owner.do("updateProject", { id: project.id, defaultBranch: project.defaultBranch });
});

test("nobody can fill the memory by sending too much", async () => {
  const huge = JSON.stringify({ email: "a".repeat(5 * 1024 * 1024) });
  const post = async (path, body, headers = {}) => (await fetch(`${server.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body, duplex: "half" })).status;
  for (const path of ["/api/door/in", "/api/door/setup", "/api/runner/link"]) {
    assert.equal(await post(path, huge), 413, path);
    // Without saying how long it is.
    const parts = new ReadableStream({ start: (to) => (to.enqueue(new TextEncoder().encode(huge)), to.close()) });
    assert.equal(await post(path, parts), 413, `${path}, in parts`);
    assert.equal(await post(path, "{not json"), 400, path);
    assert.equal(await post(path, "[1]"), 400, path);
  }
  assert.equal(await post("/api/do/renameTeam", huge, { cookie: owner.cookie() }), 413);
  // Long but reasonable text still works.
  const project = (await owner.state()).projects[0];
  const { id } = await owner.do("addTask", { projectId: project.id, title: "Long", notes: "ä".repeat(20_000) });
  await owner.do("removeTask", { id });
});

test("a refused request does not hold up the next one in the same connection", { timeout: 60_000 }, async () => {
  // Behind a proxy, the next one belongs to somebody else.
  const send = (path, size, { headers = [], parts = false } = {}) =>
    new Promise((done) => {
      const socket = connect(server.port, "127.0.0.1");
      const over = (how) => (socket.destroy(), clearTimeout(timer), done(how));
      const timer = setTimeout(() => over("stuck"), 3000);
      let got = "";
      socket.on("data", (chunk) => {
        got += chunk;
        if (/HTTP\/1\.1 200/.test(got)) over(got.match(/HTTP\/1\.1 (\d+)/)[1]);
      });
      socket.on("error", (error) => over(error.code));
      socket.on("close", () => over("closed"));
      const text = Buffer.from(JSON.stringify({ email: "a".repeat(size) }));
      const head = [`POST ${path} HTTP/1.1`, `Host: localhost:${server.port}`, "Content-Type: application/json", ...headers];
      if (parts) {
        socket.write([...head, "Transfer-Encoding: chunked", "", `${text.length.toString(16)}`, ""].join("\r\n"));
        socket.write(text);
        socket.write("\r\n0\r\n\r\n");
      } else {
        socket.write([...head, `Content-Length: ${text.length}`, "", ""].join("\r\n"));
        socket.write(text);
      }
      socket.write(`GET /api/health HTTP/1.1\r\nHost: localhost:${server.port}\r\n\r\n`);
    });
  const mine = [`Cookie: ${owner.cookie()}`, `Origin: ${server.url}`];
  for (const size of [100_000, 1_500_000, 6_000_000]) {
    for (const parts of [false, true]) {
      const what = `${size}${parts ? " in parts" : ""}`;
      assert.equal(await send("/api/door/in", size, { parts }), "413", what);
      assert.equal(await send("/api/runner/report", size, { parts }), "401", what);
      assert.equal(await send("/api/do/renameTeam", size, { parts, headers: ["Origin: http://evil.example"] }), "403", what);
      assert.equal(await send("/api/health", size, { parts }), "405", what);
    }
  }
  assert.equal(await send("/api/do/renameTeam", 6_000_000, { parts: true, headers: mine }), "413");
  // Nobody has to listen to the end of it, though.
  assert.notEqual(await send("/api/door/in", 60_000_000), "stuck");
});

test("signing in, resetting a password, and leaving", async () => {
  const again = client(server.url);
  await assert.rejects(again.door("in", { email: "grace@example.com", password: "wrong" }), { status: 401 });
  await again.door("in", { email: "Grace@Example.com", password: "another long one" });
  const grace = (await owner.state()).people.find((item) => item.name === "Grace");
  const { link } = await owner.do("resetLink", { personId: grace.id });
  await client(server.url).door("join", { code: link.split("/").at(-1), password: "a brand new one" });
  await assert.rejects(again.state(), { status: 401 });
  await again.door("in", { email: "grace@example.com", password: "a brand new one" });
  await owner.do("removePerson", { personId: grace.id });
  await assert.rejects(again.state(), { status: 401 });
  await assert.rejects(again.door("in", { email: "grace@example.com", password: "a brand new one" }), { status: 401 });
});
