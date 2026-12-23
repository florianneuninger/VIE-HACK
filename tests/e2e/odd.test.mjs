/**
 * Nonsense and bad timing. Every action gets its usual input with one odd value in it at a time.
 * The server may refuse, in words, but it must never fail on it, and it must still work afterwards.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { actions } from "../../src/server/rpc.ts";
import { client, startServer, until } from "./helpers.mjs";

let server, owner, project, computer;
before(async () => {
  server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1" } });
  owner = client(server.url);
  await owner.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
  computer = await until(async () => (await owner.state()).computers.find((item) => item.online && item.harnesses.length > 0));
  project = (await owner.do("addSample", { computerId: computer.id })).id;
});
after(() => server?.stop());

const start = async (text = "Tidy up the notes") => (await owner.do("start", { projectId: project, computerId: computer.id, harness: "practice", leash: "off", text })).agentId;
const ready = (agentId) => until(async () => (await owner.state()).agents.find((item) => item.id === agentId)?.state === "ready");

const ODD = [null, true, 0, -1, 1.5, 1e308, "", " ", "x", "\u0000", "a\u0000b", "../../../etc/passwd", "--help", "'; drop table people; --", "💥".repeat(40), "\ud800", "a".repeat(3000), "\n\n", [], [null], ["x"], [[["x"]]], {}, { constructor: 1 }];
/** These reach for GitHub or a login on this computer, or end the session this test runs in. */
const APART = new Set(["connectGithub", "githubFromComputer", "disconnectGithub", "repos", "addRepo", "issues", "importIssues", "publish", "pushOn", "signOutElsewhere", "changePassword"]);

test("no action fails on odd input", { timeout: 240_000 }, async () => {
  const [first, second] = [await start(), await start("Something else")];
  await Promise.all([ready(first), ready(second)]);
  const { items } = await owner.do("conversation", { agentId: first });
  const state = await owner.state();
  const agentId = first;
  const taskId = state.tasks.find((task) => !task.agentId).id;
  // Gentle ones first. What ends something comes last, and only with ids that are odd.
  const usual = {
    updateProfile: { name: "Ada", email: "ada@example.com" },
    renameTeam: { name: "Lab" },
    invite: { role: "member" },
    invites: {},
    cancelInvite: { id: "inv_x" },
    resetLink: { personId: state.me.id },
    setRole: { personId: state.me.id, role: "member" },
    removePerson: { personId: "per_x" },
    linkCode: {},
    updateComputer: { id: computer.id, name: "Server", shared: true },
    removeComputer: { id: "cmp_x" },
    lookAgain: { id: computer.id },
    addHarness: { label: "Mine", command: ["node", "x.js"] },
    removeHarness: { id: "custom_x" },
    harnesses: {},
    browse: { computerId: computer.id, path: server.home },
    addFolder: { computerId: computer.id, path: `${server.home}/nothing`, init: false },
    addSample: { computerId: computer.id },
    prepare: { projectId: project, computerId: computer.id },
    updateProject: { id: project, name: "tide-clock", guide: "Be nice", setup: "true", defaultBranch: "main" },
    removeProject: { id: "prj_x" },
    listFiles: { projectId: project, agentId },
    readDoc: { projectId: project, path: "README.md" },
    addTask: { projectId: project, title: "A task", notes: "Notes", needs: [taskId] },
    updateTask: { id: taskId, title: "Another", notes: "More", state: "todo", needs: [] },
    removeTask: { id: "tsk_x" },
    start: { projectId: project, computerId: computer.id, harness: "practice", model: null, effort: null, leash: "off", planning: false, text: "Hello" },
    conversation: { agentId, before: items[0].id },
    say: { agentId, text: "Hello", interrupt: false },
    sendNow: { agentId },
    waysToTry: { agentId },
    tryOut: { agentId, command: "true" },
    stopTrial: { agentId },
    fixTrial: { agentId },
    unqueue: { agentId, itemId: items[0].id },
    answer: { agentId, askId: "ask", answer: { option: "yes", note: "x", plan: "y", answers: { a: ["b"] } } },
    stop: { agentId },
    setLeash: { agentId, leash: "normal" },
    tune: { agentId, model: null, effort: null, planning: false },
    aside: { agentId, question: "Why?" },
    gauge: { agentId },
    commands: { agentId, projectId: project, computerId: computer.id, harness: "practice" },
    clear: { agentId },
    setOpen: { agentId, open: true },
    takeOver: { agentId },
    seen: { agentId },
    changes: { agentId },
    revertFile: { agentId, path: "clock.js" },
    sortOut: { agentId },
    // Without a pull request it never gets as far as GitHub.
    fixChecks: { agentId },
    merge: { agentId: "agt_x" },
    markDone: { agentId: "agt_x" },
    discard: { agentId: "agt_x" },
    settle: { projectId: project, paths: ["clock.js"], keep: agentId },
    unlock: { projectId: project, path: "clock.js" },
    pushKey: {},
    pushOff: { endpoint: "https://example.com" },
  };
  assert.deepEqual(Object.keys(actions).filter((name) => !APART.has(name) && !usual[name]), [], "a new action needs its usual input here");

  const broken = new Map();
  let calls = 0;
  const call = async (name, input) => {
    calls += 1;
    await owner.do(name, input).catch((error) => {
      if (!error.status || error.status >= 500) broken.set(`${name}: ${error.status} ${error.message}`, JSON.stringify(input).slice(0, 200));
    });
  };
  for (const [name, input] of Object.entries(usual)) {
    // Starting an agent is real work, so it gets fewer of them.
    const values = name === "start" || name === "addSample" ? ODD.filter((_, at) => at % 4 === 0) : ODD;
    for (const value of [...values, undefined]) await call(name, value);
    for (const key of Object.keys(input)) for (const value of values) await call(name, { ...input, [key]: value });
    if (name === "answer") for (const key of ["option", "note", "plan", "answers"]) for (const value of ODD) await call(name, { ...input, answer: { ...input.answer, [key]: value } });
  }
  assert.ok(calls > 1500, `${calls} calls`);
  assert.deepEqual([...broken], []);
  assert.doesNotMatch(server.log(), /Error|unhandled/i);

  // Everything still works.
  await owner.do("updateProject", { id: project, setup: "", defaultBranch: "main" });
  const after = await start("One more");
  await ready(after);
  assert.ok((await owner.do("changes", { agentId: after })).files.length > 0);
});
