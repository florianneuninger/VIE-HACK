/** Agents on a team's server, in a place of their own: compose.yaml does this with two containers. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { client, root, startServer, until } from "./helpers.mjs";

const setup = { name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" };
const serverComputer = async (me) => (await me.state()).computers.find((item) => item.isServer);

test("a team's server runs no agents unless someone decides so", async () => {
  const server = await startServer({ team: true });
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), ...setup });
    await new Promise((done) => setTimeout(done, 800));
    const state = await me.state();
    assert.equal(state.server.agentsOnServer, false);
    assert.ok(!state.computers.some((item) => item.online));
  } finally {
    await server.stop();
  }
});

test("agents live apart from the server and its secrets", { timeout: 60_000 }, async () => {
  const link = mkdtempSync(join(tmpdir(), "crowd-link-"));
  const home = mkdtempSync(join(tmpdir(), "crowd-agents-"));
  const file = join(link, "token");
  const options = { team: true, env: { CROWD_AGENTS_ON_SERVER: "apart", CROWD_RUNNER_TOKEN_FILE: file } };
  let server = await startServer(options);
  const runner = spawn(process.execPath, [join(root, "public/crowd.mjs"), "serve"], {
    env: { ...process.env, CROWD_HOME: home, CROWD_RUNNER_URL: server.url, CROWD_RUNNER_TOKEN_FILE: file, CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1", CROWD_PRACTICE_PACE: "0.05" },
    stdio: "ignore",
  });
  const gone = new Promise((done) => runner.once("exit", done));
  const quit = () => (runner.kill("SIGTERM"), gone);
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), ...setup });
    const computer = await until(async () => {
      const row = await serverComputer(me);
      return row?.online && row.harnesses.length > 0 && row;
    });
    assert.equal(statSync(file).mode & 0o077, 0);
    const { id } = await me.do("addSample", { computerId: computer.id });
    const { agentId } = await me.do("start", { projectId: id, computerId: computer.id, harness: "practice", leash: "off", text: "Reject times that do not exist" });
    await until(async () => (await me.state()).agents.find((item) => item.id === agentId).state === "ready");
    await me.do("merge", { agentId });
    // The code is over there, not next to the database.
    assert.match(readFileSync(join(home, "projects/tide-clock/tide.js"), "utf8"), /RangeError/);
    // An update of the server does not take the agents down: one asks before, and gets its answer after.
    const waiting = await me.do("start", { projectId: id, computerId: computer.id, harness: "practice", leash: "off", text: "Show the time left until high tide" });
    const row = async () => (await me.state()).agents.find((item) => item.id === waiting.agentId);
    const { ask } = await until(async () => (await row()).ask && row());
    // Neither does it end what someone is trying out.
    const page = `require("http").createServer((_, answer) => answer.end("here")).listen(process.env.PORT, "127.0.0.1")`;
    await me.do("tryOut", { agentId: waiting.agentId, command: `"${process.execPath}" -e '${page}'` });
    const { url } = (await until(async () => (await row()).trial?.url && row())).trial;
    const there = () => fetch(url).then((answer) => answer.text(), () => null);
    await server.stop({ keep: true });
    assert.equal(await there(), "here");
    server = await startServer({ ...options, like: server });
    await until(async () => (await serverComputer(me)).online, 25_000);
    assert.equal((await row()).state, "asking");
    await until(async () => (await row()).trial?.url === url);
    await me.do("answer", { agentId: waiting.agentId, askId: ask.id, answer: { answers: { format: ["in 2 h 14 min"] } } });
    await until(async () => (await row()).state === "ready");
    // But the program that runs the agents takes it along when it goes.
    await quit();
    assert.equal(await there(), null);
  } finally {
    await quit();
    await server.stop();
    for (const folder of [link, home]) rmSync(folder, { recursive: true, force: true });
  }
});
