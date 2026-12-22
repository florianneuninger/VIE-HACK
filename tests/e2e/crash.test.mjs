/** Laptops run out of battery and servers get killed. Nothing may hang or get lost. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { client, makeRepo, root, startServer, until } from "./helpers.mjs";

const slow = { CROWD_PRACTICE_PACE: "4" };
let server, me, laptop, projectId, computerId;
const home = mkdtempSync(join(tmpdir(), "crowd-laptop-"));
const repo = makeRepo();

const connect = (...args) => {
  laptop = spawn(process.execPath, [join(root, "public/crowd.mjs"), "connect", ...args], {
    env: { ...process.env, CROWD_HOME: home, CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1", ...slow },
    stdio: "ignore",
  });
};
const agent = async (id) => (await me.state()).agents.find((item) => item.id === id);
const texts = async (agentId) => (await me.do("conversation", { agentId })).items.map((item) => item.text ?? "").join("\n");
const online = (is) => until(async () => (await me.state()).computers[0]?.online === is);
const start = async (text) => {
  const { agentId } = await me.do("start", { projectId, computerId, harness: "practice", leash: "off", text });
  await until(async () => (await agent(agentId)).state === "working");
  return agentId;
};

before(async () => {
  server = await startServer({ team: true });
  me = client(server.url);
  await me.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
  connect(server.url, (await me.do("linkCode")).code);
  ({ id: computerId } = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0)));
  ({ id: projectId } = await me.do("addFolder", { computerId, path: repo.folder }));
});
after(async () => {
  // A test that failed halfway may have left it switched off.
  if (laptop.exitCode === null && laptop.signalCode === null) {
    const over = new Promise((done) => laptop.once("exit", done));
    laptop.kill("SIGTERM");
    await over;
  }
  await server.stop();
  repo.remove();
  rmSync(home, { recursive: true, force: true });
});

test("a laptop dies: its agents wait, and carry on with what was said meanwhile", { timeout: 60_000 }, async () => {
  const alone = await start("Tidy up the notes");
  const told = await start("Tidy up more notes");
  assert.equal((await agent(told)).away, false);
  laptop.kill("SIGKILL");
  await online(false);
  assert.equal((await agent(told)).away, true);
  await me.do("say", { agentId: told, text: "Still there?" });

  connect();
  await online(true);
  // Nobody wrote to this one, so it needs a person and says so.
  await until(async () => (await agent(alone)).state === "failed");
  assert.match(await texts(alone), /cut off because the computer restarted/);
  await until(async () => (await agent(told)).state === "ready", 30_000);
  const { items } = await me.do("conversation", { agentId: told });
  assert.equal(items.some((item) => item.queued), false);
  assert.match(await texts(told), /carries on now[\s\S]*Still there\?/);
  await me.do("say", { agentId: alone, text: "Go on" });
  await until(async () => (await agent(alone)).state === "ready", 30_000);
});

test("the server is killed: agents on a laptop go on, and their work arrives", { timeout: 60_000 }, async () => {
  const id = await start("Tidy up once more");
  const like = { home: server.home, port: server.port };
  await server.stop({ keep: true, crash: true });
  server = await startServer({ team: true, like });
  await until(async () => (await agent(id)).state === "ready", 40_000);
  assert.ok((await agent(id)).changes.files > 0);
});

test("the server is restarted while a project is being copied: one press tries again", { timeout: 60_000 }, async () => {
  // A Git server that never answers, until it has to.
  let asked = 0;
  const far = createServer((request, response) => {
    asked += 1;
    if (asked > 1) response.writeHead(404).end();
  });
  await new Promise((done) => far.listen(0, "127.0.0.1", done));
  try {
    const { id } = await me.do("addRepo", { computerId, url: `http://127.0.0.1:${far.address().port}/stuck.git` });
    const checkout = async () => (await me.state()).projects.find((item) => item.id === id).checkouts[0];
    await until(() => asked === 1);
    assert.equal((await checkout()).state, "preparing");
    const like = { home: server.home, port: server.port };
    await server.stop({ keep: true, crash: true });
    server = await startServer({ team: true, like });
    assert.deepEqual({ state: (await checkout()).state, detail: (await checkout()).detail }, { state: "failed", detail: "The server was restarted in the meantime." });
    await online(true);
    far.closeAllConnections();
    await until(async () => {
      await me.do("prepare", { projectId: id, computerId });
      await until(async () => (await checkout()).state === "failed");
      return asked > 1;
    });
    assert.doesNotMatch((await checkout()).detail, /restarted|Cloning into/);
    await me.do("removeProject", { id });
  } finally {
    far.closeAllConnections();
    far.close();
  }
});

test("a computer with another version of the program says so, until it is updated", { timeout: 60_000 }, async () => {
  const mine = () => me.state().then((state) => state.computers[0]);
  assert.equal((await mine()).update, null);
  const swap = async (file) => {
    const over = new Promise((done) => laptop.once("exit", done));
    laptop.kill("SIGTERM");
    await over;
    await online(false);
    laptop = spawn(process.execPath, [file, "connect"], { env: { ...process.env, CROWD_HOME: home, CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1", ...slow }, stdio: ["ignore", "pipe", "ignore"] });
    let said = "";
    laptop.stdout.on("data", (chunk) => (said += chunk));
    await online(true);
    return () => said;
  };
  const old = join(home, "crowd.mjs");
  writeFileSync(old, `${readFileSync(join(root, "public/crowd.mjs"), "utf8")}\n// an older one\n`);
  const said = await swap(old);
  await until(async () => (await mine()).update === "command");
  assert.match(said(), /another version[\s\S]*curl -fsSL http:\S+\/crowd\.mjs -o crowd\.mjs && node crowd\.mjs connect/);
  // What the message tells people to do.
  writeFileSync(old, Buffer.from(await (await fetch(`${server.url}/crowd.mjs`)).arrayBuffer()));
  await swap(old);
  await until(async () => (await mine()).update === null);
});

test("stopped in the middle of a sentence: what it had said so far stays", { timeout: 60_000 }, async () => {
  const agentId = await start("Tidy up the notes");
  const said = async () => (await me.do("conversation", { agentId })).items.filter((item) => item.kind === "agent");
  const before = await until(async () => (await said()).find((item) => item.text.trim().split(" ").length > 2));
  await me.do("stop", { agentId });
  await until(async () => (await agent(agentId)).state === "stopped");
  const after = (await said()).find((item) => item.id === before.id);
  assert.ok(after?.text.startsWith(before.text), `it had said “${before.text}”, and now there is “${after?.text}”`);
  const { items } = await me.do("conversation", { agentId });
  assert.equal(items.at(-1).text, "Stopped.");
});

test("a bad line: no word is missing while an agent writes, and nothing counts twice", { timeout: 90_000 }, async () => {
  // Everything takes a moment, and every fourth answer gets lost after the server has done its part.
  let count = 0;
  const pass = async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const answer = await fetch(`${server.url}${request.url}`, {
      method: request.method,
      headers: { authorization: request.headers.authorization ?? "", "content-type": "application/json" },
      body: request.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    if (request.url.includes("/stream")) {
      response.writeHead(answer.status, { "content-type": "text/event-stream" });
      for await (const chunk of answer.body) response.write(chunk);
      return response.end();
    }
    const text = await answer.text();
    await new Promise((done) => setTimeout(done, 120));
    if (request.url.endsWith("/report") && ++count % 4 === 0) return response.destroy();
    response.writeHead(answer.status, { "content-type": "application/json" }).end(text);
  };
  const line = createServer((request, response) => void pass(request, response).catch(() => response.destroy()));
  await new Promise((done) => line.listen(0, "127.0.0.1", done));
  const far = mkdtempSync(join(tmpdir(), "crowd-far-"));
  const away = new AbortController();
  const child = spawn(process.execPath, [join(root, "public/crowd.mjs"), "connect", `http://127.0.0.1:${line.address().port}`, (await me.do("linkCode")).code], {
    env: { ...process.env, CROWD_HOME: far, CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1" },
    stdio: "ignore",
  });
  try {
    const other = await until(async () => (await me.state()).computers.find((item) => item.id !== computerId && item.online && item.harnesses.length > 0), 20_000);
    const { id } = await me.do("addSample", { computerId: other.id });

    const heard = [];
    const live = await fetch(`${server.url}/api/live`, { headers: { cookie: me.cookie() }, signal: away.signal });
    void (async () => {
      const decoder = new TextDecoder();
      let rest = "";
      for await (const chunk of live.body) {
        const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n\n");
        rest = parts.pop();
        for (const part of parts) if (part.startsWith("data: ")) heard.push(JSON.parse(part.slice(6)));
      }
    })().catch(() => {});

    const { agentId } = await me.do("start", { projectId: id, computerId: other.id, harness: "practice", leash: "off", text: "Tidy up the notes" });
    await until(async () => (await agent(agentId)).state === "ready", 60_000);
    assert.ok(count > 4, "answers were really lost");

    const said = new Map();
    let checked = 0;
    for (const event of heard) {
      if (event.type === "delta" && event.agentId === agentId) said.set(event.itemId, `${said.get(event.itemId) ?? ""}${event.text}`);
      if (event.type !== "item" || event.row.agentId !== agentId || event.row.kind !== "agent") continue;
      assert.equal(said.get(event.row.id), event.row.text, "what people read while it was written");
      checked += 1;
    }
    assert.ok(checked > 0);
    const items = heard.filter((event) => event.type === "item" && event.row.agentId === agentId && event.row.kind === "agent").map((event) => event.row.id);
    assert.equal(new Set(items).size, items.length, "every message arrived once");
    assert.equal(heard.filter((event) => event.type === "agent" && event.row.id === agentId && event.row.state === "ready").length > 0, true);
  } finally {
    away.abort();
    const over = new Promise((done) => child.once("exit", done));
    child.kill("SIGTERM");
    await over;
    line.closeAllConnections();
    line.close();
    rmSync(far, { recursive: true, force: true });
  }
});

/** A laptop behind a line that can break the way Wi-Fi does: the server does not notice, and what it sends is gone. */
async function wobbly(env = {}) {
  let deaf = false;
  let dead = false;
  let held = null;
  const open = new Set();
  const pass = async (request, response) => {
    if (dead) return response.destroy();
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (request.url.endsWith("/report")) await held?.promise;
    const answer = await fetch(`${server.url}${request.url}`, {
      method: request.method,
      headers: { authorization: request.headers.authorization ?? "", "content-type": "application/json" },
      body: request.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    if (!request.url.includes("/stream")) return response.writeHead(answer.status, { "content-type": "application/json" }).end(await answer.text());
    open.add(response);
    response.writeHead(answer.status, { "content-type": "text/event-stream" });
    // Keeps reading when nobody is there any more, so the server believes that all is well.
    let lost = false;
    for await (const chunk of answer.body) if (!(lost ||= deaf || response.destroyed)) response.write(chunk);
  };
  const line = createServer((request, response) => void pass(request, response).catch(() => response.destroy()));
  await new Promise((done) => line.listen(0, "127.0.0.1", done));
  const folder = mkdtempSync(join(tmpdir(), "crowd-far-"));
  const before = (await me.state()).computers.map((item) => item.id);
  const child = spawn(process.execPath, [join(root, "public/crowd.mjs"), "connect", `http://127.0.0.1:${line.address().port}`, (await me.do("linkCode")).code], {
    env: { ...process.env, CROWD_HOME: folder, CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1", ...env },
    stdio: "ignore",
  });
  const { id } = await until(async () => (await me.state()).computers.find((item) => !before.includes(item.id) && item.online && item.harnesses.length > 0), 20_000);
  return {
    id,
    folder,
    projectId: (await me.do("addSample", { computerId: id })).id,
    /** From now on nothing arrives any more. */
    lose: () => void (deaf = true),
    /** What the laptop says takes a while to arrive. */
    hold: () => void (held = Promise.withResolvers()),
    release: () => (held?.resolve(), (held = null)),
    /** Nothing gets through in either direction. */
    sleep: () => void (deaf = dead = true),
    /** The laptop notices, and gets through again. */
    back() {
      deaf = false;
      dead = false;
      for (const response of open) response.destroy();
      open.clear();
    },
    async end() {
      const over = new Promise((done) => child.once("exit", done));
      child.kill("SIGTERM");
      await over;
      line.closeAllConnections();
      line.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

test("Wi-Fi drops out for a moment: answers, messages and stop still arrive", { timeout: 90_000 }, async () => {
  const far = await wobbly();
  try {
    const go = async (text, leash = "off") => (await me.do("start", { projectId: far.projectId, computerId: far.id, harness: "practice", leash, text })).agentId;
    const state = async (id) => (await agent(id)).state;

    // An answer that nobody got would leave the agent waiting for ever.
    const asks = await go("Show the time left until high tide");
    const { ask } = await until(async () => (await state(asks)) === "asking" && agent(asks));
    far.lose();
    const [question] = ask.questions;
    await me.do("answer", { agentId: asks, askId: ask.id, answer: { answers: { [question.id]: [question.options[0].label] } } });
    // A new agent, whose first message is lost as well.
    const fresh = await go("Tidy up the notes");
    await new Promise((done) => setTimeout(done, 300));
    far.back();
    await until(async () => (await state(asks)) === "ready", 20_000);
    await until(async () => (await state(fresh)) === "ready", 20_000);
    assert.doesNotMatch(await texts(fresh), /cut off/);

    // Started and sent home again before its computer heard of either: nothing stays behind there.
    const copies = () => readdirSync(join(far.folder, "work"), { recursive: true, withFileTypes: true }).filter((entry) => entry.name === ".git").length;
    const had = copies();
    far.lose();
    const regretted = await go("Tidy up the cellar");
    await me.do("discard", { agentId: regretted });
    await new Promise((done) => setTimeout(done, 200));
    far.back();
    await new Promise((done) => setTimeout(done, 3000));
    assert.equal(copies(), had);

    // Sent home in the moment its folder was made, before the server knew of that folder.
    far.hold();
    const hasty = await go("Tidy up the attic");
    await until(() => copies() === had + 1);
    await new Promise((done) => setTimeout(done, 200));
    await me.do("discard", { agentId: hasty });
    far.release();
    await until(() => copies() === had);

    // The server itself restarts at the worst moment, and forgets what it still wanted to pass on.
    const unlucky = await go("Show the time left until high tide");
    const second = (await until(async () => (await state(unlucky)) === "asking" && agent(unlucky))).ask;
    far.lose();
    await me.do("answer", { agentId: unlucky, askId: second.id, answer: { answers: { [second.questions[0].id]: ["02:14"] } } });
    const like = { home: server.home, port: server.port };
    await server.stop({ keep: true, crash: true });
    server = await startServer({ team: true, like });
    far.back();
    await until(async () => (await state(unlucky)) === "ready", 20_000);

    // Stop is pressed while nothing gets through.
    const busy = await go("Tidy up the notes once more");
    await until(async () => (await state(busy)) === "working");
    far.lose();
    await me.do("stop", { agentId: busy });
    await new Promise((done) => setTimeout(done, 200));
    far.back();
    await until(async () => (await state(busy)) === "stopped");
    assert.equal((await texts(busy)).match(/^Stopped\.$/gm).length, 1);
  } finally {
    await far.end();
  }
});

test("a laptop that went silent counts as offline, and hears later what was decided meanwhile", { timeout: 90_000 }, async () => {
  const hasty = await startServer({ team: true, env: { CROWD_BEAT: "400" } });
  const usual = [server, me];
  try {
    server = hasty;
    me = client(hasty.url);
    await me.door("setup", { key: hasty.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const far = await wobbly({ CROWD_PRACTICE_PACE: "6" });
    try {
      const go = async (text, leash) => (await me.do("start", { projectId: far.projectId, computerId: far.id, harness: "practice", leash, text })).agentId;
      const here = async () => (await me.state()).computers.find((item) => item.id === far.id).online;
      const stopped = await go("Tidy up the notes", "off");
      await until(async () => (await agent(stopped)).state === "working");
      const closed = await go("Tidy up the shelf", "off");
      await until(async () => (await agent(closed)).state === "working");
      // As long as it answers it stays online, also when nobody says anything for a while.
      await new Promise((done) => setTimeout(done, 3000));
      assert.equal(await here(), true);

      far.sleep();
      await until(async () => !(await here()), 10_000);
      await me.do("stop", { agentId: stopped });
      assert.equal((await agent(stopped)).state, "stopped");
      await me.do("discard", { agentId: closed });
      const words = (await texts(stopped)).length;
      far.back();
      await until(here, 10_000);
      await new Promise((done) => setTimeout(done, 4000));
      // It really stopped there: it says nothing more, and it does not come back to life.
      assert.equal((await agent(stopped)).state, "stopped");
      assert.ok((await texts(stopped)).length - words < 60, await texts(stopped));
      assert.equal((await texts(stopped)).match(/^Stopped\.$/gm).length, 1);
      assert.equal((await agent(closed))?.state ?? "done", "done");
      // Less freedom, decided while it was away, counts for what it does next.
      const careful = await go("Show the time left until high tide", "off");
      const { ask } = await until(async () => (await agent(careful)).state === "asking" && agent(careful), 20_000);
      far.sleep();
      await until(async () => !(await here()), 10_000);
      await me.do("setLeash", { agentId: careful, leash: "normal" });
      far.back();
      await until(here, 10_000);
      await me.do("answer", { agentId: careful, askId: ask.id, answer: { answers: { [ask.questions[0].id]: ["02:14"] } } });
      const next = await until(async () => ((await agent(careful)).ask?.id ?? ask.id) !== ask.id && (await agent(careful)).ask, 40_000);
      assert.equal(next.title, "Run a command");
      const again = await go("Tidy up the attic", "off");
      await until(async () => (await agent(again)).state === "working", 10_000);
    } finally {
      await far.end();
    }
  } finally {
    [server, me] = usual;
    await hasty.stop();
  }
});

test("a closed laptop: its work can still be read, and messages wait for it", { timeout: 60_000 }, async () => {
  const [reads, rests] = await Promise.all([start("Leave a note"), start("Tidy up the notes")]);
  const ready = async (id) => (await agent(id)).state === "ready";
  await until(async () => (await ready(reads)) && (await ready(rests)), 30_000);
  const { files } = await until(async () => {
    const now = await me.do("changes", { agentId: reads });
    return now.files.length > 0 && now;
  });
  await new Promise((done) => setTimeout(done, 500));
  laptop.kill("SIGTERM");
  await online(false);
  assert.deepEqual(await me.do("changes", { agentId: reads }), { files, truncated: false, old: true });

  await me.do("say", { agentId: reads, text: "First more notes" });
  await me.do("say", { agentId: reads, text: "Then even more" });
  await me.do("say", { agentId: rests, text: "Never mind" });
  // Nothing went wrong, so nothing says so.
  assert.equal(await ready(reads), true);
  const waiting = (await me.do("conversation", { agentId: rests })).items.at(-1);
  assert.equal(waiting.queued && waiting.forLater, true);
  await me.do("unqueue", { agentId: rests, itemId: waiting.id });

  connect(server.url);
  await online(true);
  await until(async () => /Then even more\n[^]*Done\./.test(await texts(reads)) && ready(reads), 30_000);
  assert.equal((await texts(reads)).match(/First more notes/g).length, 1);
  assert.doesNotMatch(await texts(rests), /Never mind/);
  assert.equal(await ready(rests), true);
  assert.equal((await me.do("changes", { agentId: reads })).old, undefined);
  for (const agentId of [reads, rests]) await me.do("discard", { agentId });
});

test("the project folder is gone: every answer says so, and the agent can still be sent home", async () => {
  const [some] = (await me.state()).agents.filter((item) => item.state === "ready");
  renameSync(repo.folder, `${repo.folder}-away`);
  try {
    await assert.rejects(me.do("merge", { agentId: some.id }), /is gone/);
    await assert.rejects(me.do("changes", { agentId: some.id }), /is gone/);
    const { agentId } = await me.do("start", { projectId, computerId, harness: "practice", leash: "off", text: "One more" });
    await until(async () => (await agent(agentId)).state === "failed");
    assert.match(await texts(agentId), /is gone/);
    await me.do("discard", { agentId });
  } finally {
    renameSync(`${repo.folder}-away`, repo.folder);
  }
});

test("closed and discarded while the laptop is off: it clears up when it is back, and nothing is lost", { timeout: 60_000 }, async () => {
  const [closed, dropped] = [await start("Tidy up the last notes"), await start("Tidy up the very last notes")];
  for (const id of [closed, dropped]) await until(async () => (await agent(id)).state === "ready", 30_000);
  const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
  const [keep, drop] = [closed, dropped].map((id) => database.prepare("select folder, branch from agents where id = ?").get(id));
  database.close();
  writeFileSync(join(keep.folder, "unsaved.txt"), "not in any commit yet\n");
  const gone = new Promise((done) => laptop.once("exit", done));
  laptop.kill("SIGKILL");
  await gone;
  await online(false);

  await me.do("markDone", { agentId: closed });
  assert.match(await texts(closed), /Its branch .* stays\. Its computer is off, so the last changes get there when it is back\./);
  await me.do("discard", { agentId: dropped });
  assert.ok(existsSync(keep.folder) && existsSync(drop.folder));

  connect();
  await until(() => !existsSync(keep.folder) && !existsSync(drop.folder), 30_000);
  assert.equal(repo.git("show", `${keep.branch}:unsaved.txt`), "not in any commit yet\n");
  assert.equal(repo.git("branch", "--list", drop.branch), "");
});
