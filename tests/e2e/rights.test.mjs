/**
 * Who may do what. Every action the server knows is tried here by a viewer and by a teammate,
 * against private work and a private computer of the owner. A new action fails this test until
 * someone has decided who may use it.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { actions } from "../../src/server/rpc.ts";
import { client, picture, startServer, until } from "./helpers.mjs";

let server, owner, member, viewer, it;

before(async () => {
  server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1" } });
  owner = client(server.url);
  await owner.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
  const join = async (role, name) => {
    const { link } = await owner.do("invite", { role });
    const one = client(server.url);
    await one.door("join", { code: link.split("/").at(-1), name, email: `${name}@example.com`, password: "a long password" });
    return one;
  };
  member = await join("member", "Mia");
  viewer = await join("viewer", "Vic");
  const computer = await until(async () => (await owner.state()).computers.find((item) => item.online && item.harnesses.length > 0));
  const { id: projectId } = await owner.do("addSample", { computerId: computer.id });
  const { agentId } = await owner.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text: "Tidy up the notes" });
  await until(async () => (await owner.state()).agents.find((item) => item.id === agentId)?.state === "ready");
  const { items } = await owner.do("conversation", { agentId });
  const state = await owner.state();
  it = { projectId, agentId, computerId: computer.id, itemId: items[0].id, ownerId: state.me.id, taskId: state.tasks.find((task) => task.agentId === agentId).id };
});
after(() => server?.stop());

/** Refused for both, refused only for viewers, or fine for everyone. */
const table = () => {
  const { projectId, agentId, computerId, itemId, ownerId, taskId } = it;
  return {
    neither: {
      renameTeam: { name: "Mine" },
      invite: { role: "admin" },
      invites: {},
      cancelInvite: { id: "inv_x" },
      resetLink: { personId: ownerId },
      setRole: { personId: ownerId, role: "viewer" },
      removePerson: { personId: ownerId },
      updateComputer: { id: computerId, name: "Mine" },
      removeComputer: { id: computerId },
      addHarness: { label: "Bad", command: ["sh"] },
      removeHarness: { id: "custom_x" },
      browse: { computerId, path: null },
      addFolder: { computerId, path: "/" },
      removeProject: { id: projectId },
      githubFromComputer: { computerId },
      conversation: { agentId },
      say: { agentId, text: "Hello" },
      sendNow: { agentId },
      waysToTry: { agentId },
      tryOut: { agentId, command: "touch taken" },
      stopTrial: { agentId },
      fixTrial: { agentId },
      unqueue: { agentId, itemId },
      answer: { agentId, askId: "ask", answer: { option: "yes" } },
      stop: { agentId },
      setLeash: { agentId, leash: "off" },
      tune: { agentId, planning: true },
      clear: { agentId },
      aside: { agentId, question: "What did they say?" },
      gauge: { agentId },
      commands: { agentId },
      setOpen: { agentId, open: true },
      takeOver: { agentId },
      revertFile: { agentId, path: "README.md" },
      sortOut: { agentId },
      fixChecks: { agentId },
      merge: { agentId },
      publish: { agentId },
      markDone: { agentId },
      discard: { agentId },
    },
    notViewer: {
      linkCode: {},
      lookAgain: { id: computerId },
      addRepo: { computerId, url: "https://127.0.0.1:1/none.git" },
      addSample: { computerId },
      prepare: { projectId, computerId },
      updateProject: { id: projectId, setup: "" },
      addTask: { projectId, title: "Mine" },
      updateTask: { id: taskId, notes: "A note" },
      removeTask: { id: taskId },
      importIssues: { projectId, numbers: [1] },
      start: { projectId, computerId, harness: "practice", leash: "off", text: "Hello" },
      settle: { projectId, paths: ["README.md"], keep: agentId },
      unlock: { projectId, path: "README.md" },
    },
    // Reading the board, and things that only touch the one who asks.
    everyone: ["updateProfile", "changePassword", "signOutElsewhere", "harnesses", "listFiles", "readDoc", "issues", "changes", "seen", "connectGithub", "disconnectGithub", "repos", "pushKey", "pushOn", "pushOff"],
  };
};

const outcome = (who, name, input) => who.do(name, input).then(() => 200, (error) => error.status);

test("someone has decided who may use every action", () => {
  const { neither, notViewer, everyone } = table();
  assert.deepEqual([...Object.keys(neither), ...Object.keys(notViewer), ...everyone].sort(), Object.keys(actions).sort());
});

test("nobody gets at the work, the computer or the account of someone else", async () => {
  const { neither, notViewer } = table();
  const picture = async () => {
    const { agents, computers, people, projects, tasks, team } = await owner.state();
    return JSON.stringify({ agents, computers: computers.map(({ id, name, shared }) => ({ id, name, shared })), people: people.map(({ id, role }) => ({ id, role })), projects, tasks, team });
  };
  const before = await picture();
  const wrong = [];
  for (const [name, input] of Object.entries({ ...neither, ...notViewer })) {
    const status = await outcome(viewer, name, input);
    if (status !== 403) wrong.push(`viewer ${name}: ${status}`);
  }
  for (const [name, input] of Object.entries(neither)) {
    const status = await outcome(member, name, input);
    if (status !== 403) wrong.push(`member ${name}: ${status}`);
  }
  for (const name of Object.keys(actions)) {
    const status = await outcome(client(server.url), name, {});
    if (status !== 401) wrong.push(`stranger ${name}: ${status}`);
  }
  assert.deepEqual(wrong, []);
  assert.equal(await picture(), before);
});

test("files outside a project cannot be read through it", async () => {
  for (const path of ["../../crowd.db", "/etc/hosts", "docs/../../../secret.key", ".git/config"]) {
    const status = await outcome(member, "readDoc", { projectId: it.projectId, path });
    assert.ok(status >= 400, `${path}: ${status}`);
  }
  await assert.rejects(owner.do("revertFile", { agentId: it.agentId, path: "../../../crowd.db" }));
});

test("someone who becomes a viewer can no longer use the agents they started", async () => {
  await owner.do("updateComputer", { id: it.computerId, shared: true }).catch(() => {});
  const { agentId } = await member.do("start", { projectId: it.projectId, computerId: it.computerId, harness: "practice", leash: "off", text: "Tidy up the notes" });
  await until(async () => (await owner.state()).agents.find((item) => item.id === agentId)?.state === "ready");
  const me = (await member.state()).me.id;
  await owner.do("setRole", { personId: me, role: "viewer" });
  for (const [name, input] of Object.entries({ merge: { agentId }, publish: { agentId }, say: { agentId, text: "More" }, setLeash: { agentId, leash: "off" }, tune: { agentId, planning: true }, clear: { agentId }, aside: { agentId, question: "Why?" }, revertFile: { agentId, path: "README.md" }, stop: { agentId }, markDone: { agentId }, discard: { agentId } })) {
    assert.equal(await outcome(member, name, input), 403, name);
  }
  // Their own words stay readable to them, and an admin can end the agent.
  assert.ok((await member.do("conversation", { agentId })).items.length > 0);
  await owner.do("discard", { agentId });
});

test("whoever is signed out or removed hears nothing more, also on a page that is still open", async () => {
  const { link } = await owner.do("invite", { role: "member" });
  const joins = client(server.url);
  await joins.door("join", { code: link.split("/").at(-1), name: "Lee", email: "lee@example.com", password: "a long password" });
  /** An open page: what it heard, and whether its line still stands. */
  const listen = async (one) => {
    const page = { heard: [], open: true };
    const live = await fetch(`${server.url}/api/live`, { headers: { cookie: one.cookie() } });
    assert.equal(live.status, 200);
    void (async () => {
      for await (const chunk of live.body) page.heard.push(Buffer.from(chunk).toString());
      page.open = false;
    })().catch(() => (page.open = false));
    await until(() => page.heard.join("").includes("hello"));
    return page;
  };
  const signIn = async () => {
    const one = client(server.url);
    await one.door("in", { email: "lee@example.com", password: "a long password" });
    return one;
  };
  const left = await signIn();
  const phone = await signIn();
  const pages = { left: await listen(left), phone: await listen(phone), first: await listen(joins), owner: await listen(owner) };

  await left.door("out", {});
  await until(() => !pages.left.open);
  assert.deepEqual([pages.phone.open, pages.first.open], [true, true], "only the one that signed out");
  await joins.do("signOutElsewhere", {});
  await until(() => !pages.phone.open);
  assert.equal(pages.first.open, true, "not the one that asked for it");
  // Signing in again takes the place of the old session. Nobody holds a key to that one any more.
  const old = joins.cookie();
  await joins.door("in", { email: "lee@example.com", password: "a long password" });
  assert.notEqual(joins.cookie(), old);
  await until(() => !pages.first.open);

  pages.first = await listen(joins);
  await owner.do("removePerson", { personId: (await joins.state()).me.id });
  await until(() => !pages.first.open);
  await owner.do("renameTeam", { name: "Secret plans" });
  await until(() => pages.owner.heard.join("").includes("Secret plans"));
  for (const name of ["left", "phone", "first"]) assert.equal(pages[name].heard.join("").includes("Secret plans"), false, name);
  await owner.do("renameTeam", { name: "Lab" });
});

test("links someone made stop working when they leave or are no longer an admin", async () => {
  const code = ({ link }) => link.split("/").at(-1);
  const join = async (link, name) => {
    const one = client(server.url);
    await one.door("join", { code: code(link), name, email: `${name}@example.com`, password: "a long password" });
    return one;
  };
  const leaves = await join(await owner.do("invite", { role: "admin" }), "max");
  const falls = await join(await owner.do("invite", { role: "admin" }), "ida");
  const stays = await join(await owner.do("invite", { role: "member" }), "tom");
  const tom = (await stays.state()).me.id;
  const back = await leaves.do("invite", { role: "member" });
  const other = await falls.do("invite", { role: "member" });
  const mine = await owner.do("invite", { role: "member" });
  // A link for a new password opens someone else's account.
  const reset = await leaves.do("resetLink", { personId: tom });

  await owner.do("removePerson", { personId: (await leaves.state()).me.id });
  await owner.do("setRole", { personId: (await falls.state()).me.id, role: "member" });
  for (const [what, link] of Object.entries({ back, other })) await assert.rejects(join(link, "eve"), { status: 404 }, what);
  await assert.rejects(client(server.url).door("join", { code: code(reset), password: "taken over by me" }), { status: 404 });
  assert.equal((await stays.state()).me.id, tom);
  // The others are not affected.
  const last = await join(mine, "uma");
  for (const one of [last, stays, falls]) await owner.do("removePerson", { personId: (await one.state()).me.id });
});

test("whoever leaves takes their computers along, and their agents stop", async () => {
  const { link } = await owner.do("invite", { role: "member" });
  const kim = client(server.url);
  await kim.door("join", { code: link.split("/").at(-1), name: "Kim", email: "kim@example.com", password: "a long password" });
  /** Links a computer and keeps its line open, without ever saying anything on it. */
  const connect = async (name) => {
    const { code } = await kim.do("linkCode");
    const { computerId, token } = await (await fetch(`${server.url}/api/runner/link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name }) })).json();
    const live = await fetch(`${server.url}/api/runner/stream`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(live.status, 200);
    const computer = { computerId, open: true };
    void (async () => {
      for await (const chunk of live.body) void chunk;
      computer.open = false;
    })().catch(() => (computer.open = false));
    await until(async () => (await owner.state()).computers.find((item) => item.id === computerId)?.online);
    return computer;
  };
  const old = await connect("Old laptop");
  const laptop = await connect("Laptop");
  // An agent once did something there. What was said with it stays, also without the computer.
  const db = new DatabaseSync(join(server.home, "crowd.db"));
  const add = (table, row) => db.prepare(`insert into ${table} (${Object.keys(row).join(",")}) values (${Object.keys(row).map(() => "?").join(",")})`).run(...Object.values(row));
  add("tasks", { ...db.prepare("select * from tasks where id = ?").get(it.taskId), id: "tsk_past", number: 900, done: 1, agent_id: null });
  add("agents", { ...db.prepare("select * from agents where id = ?").get(it.agentId), id: "agt_past", task_id: "tsk_past", computer_id: old.computerId, state: "done", token: null, token_hash: null });
  add("items", { id: "itm_past", agent_id: "agt_past", at: new Date().toISOString(), data: JSON.stringify({ id: "itm_past", agentId: "agt_past", at: new Date().toISOString(), kind: "agent", text: "What we found out" }) });
  db.close();
  await kim.do("removeComputer", { id: old.computerId });
  assert.equal((await owner.state()).computers.some((item) => item.id === old.computerId), false);
  assert.equal((await owner.do("conversation", { agentId: "agt_past" })).items[0].text, "What we found out");
  await assert.rejects(kim.do("removeComputer", { id: old.computerId }), { status: 404 });
  await until(() => !old.open, 3000);
  assert.equal(laptop.open, true);

  await owner.do("updateComputer", { id: it.computerId, shared: true }).catch(() => {});
  const { agentId } = await kim.do("start", { projectId: it.projectId, computerId: it.computerId, harness: "practice", leash: "off", text: "Show the time left until high tide" });
  const agent = async () => (await owner.state()).agents.find((item) => item.id === agentId);
  await until(async () => (await agent()).state === "asking");
  await kim.do("say", { agentId, text: "And then do much more" });
  const { code } = await kim.do("linkCode");
  const planned = await kim.do("addTask", { projectId: it.projectId, title: "Later" });
  await kim.do("updateTask", { id: planned.id, assigneeId: (await kim.state()).me.id });
  assert.equal(await outcome(owner, "takeOver", { agentId }), 403, "not from someone who is still here");

  await owner.do("removePerson", { personId: (await kim.state()).me.id });
  await until(() => !laptop.open, 3000);
  assert.equal((await owner.state()).computers.some((item) => item.id === laptop.computerId), false, "nobody could use it any more");
  await until(async () => (await agent()).state === "stopped", 5000);
  // What was waiting for it does not wake it up again.
  await new Promise((done) => setTimeout(done, 700));
  assert.equal((await agent()).state, "stopped");
  assert.equal((await fetch(`${server.url}/api/runner/link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "Back again" }) })).status, 403);

  // Someone else goes on with the work, and that is an admin's decision.
  assert.equal((await owner.state()).tasks.find((item) => item.id === planned.id).assigneeId, null, "free for everyone again");
  assert.equal(await outcome(member, "takeOver", { agentId }), 403);
  await assert.rejects(owner.do("conversation", { agentId }), { status: 403 });
  await owner.do("takeOver", { agentId });
  assert.equal((await agent()).ownerId, it.ownerId);
  assert.match((await owner.do("conversation", { agentId })).items.at(-1).text, /took over from Kim/);
  await owner.do("say", { agentId, text: "Tidy up the notes" });
  await until(async () => (await agent()).state === "ready");
  await owner.do("discard", { agentId });
});

test("a file is seen by those who see what it belongs to, and never opens as a page", async () => {
  const member = client(server.url);
  await member.door("join", { code: (await owner.do("invite", { role: "member" })).link.split("/").at(-1), name: "Max", email: "max@example.com", password: "a long password" });
  const [{ id: projectId }] = (await owner.state()).projects;
  const computer = (await owner.state()).computers.find((item) => item.isServer);
  const status = async (id) => Promise.all([owner, member, viewer, client(server.url)].map(async (one) => (await one.open(id)).status));
  const loose = await owner.upload("shot.png", picture(), true);
  assert.deepEqual(await status(loose.id), [200, 403, 403, 401]);
  // Nobody else can send it on, and nobody can send it twice.
  await assert.rejects(member.do("addTask", { projectId, title: "Mine now", files: [loose.id] }), /no longer there/);
  const { agentId } = await owner.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text: "Look", files: [loose.id] });
  await assert.rejects(owner.do("addTask", { projectId, title: "Again", files: [loose.id] }), /no longer there/);
  assert.ok(!(await owner.state()).tasks.some((task) => ["Mine now", "Again"].includes(task.title)));
  assert.deepEqual(await status(loose.id), [200, 403, 403, 401]);
  await owner.do("setOpen", { agentId, open: true });
  assert.deepEqual(await status(loose.id), [200, 200, 200, 401]);
  await owner.do("setOpen", { agentId, open: false });
  const again = await fetch(`${server.url}/api/files/${loose.id}`, { headers: { cookie: member.cookie(), "if-none-match": `"${loose.id}"` } });
  assert.equal(again.status, 403);

  // Only looks like a picture, or like a page. Both can be saved, and nothing else.
  const nasty = await member.upload("x.html", "<script>alert(1)</script>", true);
  const mask = await member.upload("../../evil\n.svg", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', true);
  assert.equal(mask.name, ".. .. evil .svg");
  for (const { id } of [nasty, mask]) {
    const { headers } = await member.open(id);
    assert.equal(headers.get("content-type"), "application/octet-stream");
    assert.match(headers.get("content-disposition"), /^attachment;/);
    assert.match(headers.get("content-security-policy"), /sandbox/);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
  }

  // A computer gets what its own agents were sent.
  const { code } = await member.do("linkCode");
  const { token } = await (await fetch(`${server.url}/api/runner/link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "Mia's laptop" }) })).json();
  for (const id of [loose.id, nasty.id, "att_nothing"]) {
    const { status } = await fetch(`${server.url}/api/runner/file?id=${id}`, { headers: { authorization: `Bearer ${token}` } });
    assert.ok([403, 404].includes(status), `${id}: ${status}`);
  }

  await assert.rejects(viewer.upload("a.txt", "a"), { status: 403 });
  await assert.rejects(client(server.url).upload("a.txt", "a"), { status: 401 });
  await assert.rejects(member.upload("empty.txt", ""), /empty/);
  await assert.rejects(member.upload("big.bin", Buffer.alloc(11 * 1024 * 1024)), { status: 413 });
  const other = await fetch(`${server.url}/api/files?name=a`, { method: "POST", headers: { cookie: member.cookie(), "content-type": "application/octet-stream", origin: "https://example.com" }, body: "a" });
  assert.equal(other.status, 403);
  const form = await fetch(`${server.url}/api/files?name=a`, { method: "POST", headers: { cookie: member.cookie(), "content-type": "text/plain" }, body: "a" });
  assert.equal(form.status, 415);
  // Whoever uploads and never sends does not fill the disk.
  for (let count = 0; count < 41; count += 1) await member.upload(`${count}.txt`, "x");
  assert.equal((await member.open(nasty.id)).status, 404);
  await owner.do("discard", { agentId });
});
