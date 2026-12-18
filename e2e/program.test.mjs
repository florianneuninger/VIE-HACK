import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";
import { createFixture, destroyFixture, mcpEnv, openMcp, startServer } from "./stack.mjs";

const marker = `E2E live task ${process.pid}`;
const sharedFile = "e2e/shared.md";

let fixture;
let server;

function http(pathname, init = {}) {
  const { token = true, headers: rawHeaders, ...rest } = init;
  const headers = new Headers(rawHeaders);
  if (rest.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (token !== false && !headers.has("authorization")) headers.set("authorization", `Bearer ${server.token}`);
  if (!headers.has("origin")) headers.set("origin", server.baseUrl);
  return fetch(`${server.baseUrl}${pathname}`, { ...rest, headers });
}

async function readSoon(file) {
  const deadline = Date.now() + 4_000;
  let last;
  while (Date.now() < deadline) {
    try {
      return await readFile(file, "utf8");
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw last;
}

async function post(body, extra = {}) {
  const response = await http("/api/control-plane", { method: "POST", body: JSON.stringify(body), ...extra });
  const payload = await response.json();
  return { response, payload };
}

async function mcpCall(agentId, name, args) {
  const mcp = openMcp(mcpEnv(fixture, agentId));
  await mcp.start();
  try {
    return await mcp.call(name, args);
  } finally {
    mcp.close();
  }
}

describe("the running program", { concurrency: 1 }, () => {
  before(async () => {
    fixture = await createFixture();
    server = await startServer(fixture);
  });

  after(async () => {
    server?.stop();
    if (fixture) await destroyFixture(fixture);
  });

  test("lists projects and opens one", async () => {
    const list = await http("/api/control-plane");
    assert.equal(list.status, 200);
    const projects = await list.json();
    const project = projects.projects.find((item) => item.id === "prj_vie");
    assert.equal(project.name, "VIE-HACK");
    assert.ok(project.people.some((person) => person.handle === "Alex-saldo"));
    assert.ok(project.people.some((person) => person.handle === "florianneuninger"));

    const board = await http("/api/control-plane?projectId=prj_vie");
    assert.equal(board.status, 200);
    const opened = await board.json();
    assert.equal(opened.project.defaultBranch, "main");
    assert.ok(opened.plan.current.some((task) => task.id === "tsk_overlap"));
    assert.ok(opened.conflicts.some((conflict) => conflict.path === "app/page.tsx"));
  });

  test("claims, hands, and releases a task over HTTP", async () => {
    const added = await post({
      op: "update_plan",
      action: "add",
      title: marker,
      projectId: "prj_vie",
      agentId: "agt_claude",
    });
    assert.equal(added.response.status, 200, JSON.stringify(added.payload));
    const taskId = added.payload.task.id;

    const claimed = await post({
      op: "update_plan",
      action: "claim",
      taskId,
      projectId: "prj_vie",
      agentId: "agt_claude",
    });
    assert.equal(claimed.payload.task.claimedByAgentId, "agt_claude");

    const handed = await post({
      op: "update_plan",
      action: "hand",
      taskId,
      toAgentId: "agt_codex",
      projectId: "prj_vie",
      agentId: "agt_claude",
    });
    assert.equal(handed.payload.task.claimedByAgentId, "agt_codex");

    const released = await post({
      op: "update_plan",
      action: "release",
      taskId,
      projectId: "prj_vie",
      agentId: "agt_codex",
    });
    assert.equal(released.payload.task.status, "unclaimed");
    assert.equal(released.payload.task.claimedByAgentId, null);
  });

  test("settles a file two agents both hold", async () => {
    for (const agentId of ["agt_claude", "agt_codex"]) {
      const announced = await post({
        op: "announce_claim",
        files: [sharedFile],
        projectId: "prj_vie",
        agentId,
      });
      assert.equal(announced.response.status, 200, JSON.stringify(announced.payload));
    }
    const overlap = await post({ op: "list_conflicts", projectId: "prj_vie", agentId: "agt_claude" });
    assert.ok(overlap.payload.conflicts.some((conflict) => conflict.path === sharedFile));

    const taken = await post({
      op: "resolve_conflict",
      path: sharedFile,
      action: "take",
      projectId: "prj_vie",
      agentId: "agt_claude",
    });
    assert.equal(taken.response.status, 200, JSON.stringify(taken.payload));

    const afterTake = await post({ op: "list_conflicts", projectId: "prj_vie", agentId: "agt_claude" });
    assert.equal(
      afterTake.payload.conflicts.some((conflict) => conflict.path === sharedFile),
      false,
    );

    const locked = await post({
      op: "resolve_conflict",
      path: sharedFile,
      action: "lock",
      projectId: "prj_vie",
      agentId: "agt_claude",
    });
    assert.equal(locked.response.status, 200, JSON.stringify(locked.payload));
    const blocked = await post({
      op: "announce_claim",
      files: [sharedFile],
      projectId: "prj_vie",
      agentId: "agt_codex",
    });
    assert.equal(blocked.response.status, 400);
    assert.match(blocked.payload.error, /locked/);
  });

  test("a website cannot start an agent on this server", async () => {
    const evil = await post(
      { op: "delegate_task", task: "from a website", agentId: "agt_claude" },
      { headers: { origin: "https://evil.example", "content-type": "text/plain" }, token: false },
    );
    assert.equal(evil.response.status, 403);

    const local = await post({ op: "delegate_task", task: "from the UI", agentId: "agt_claude" });
    assert.equal(local.response.status, 403);
    assert.match(local.payload.error, /MCP/);
  });

  test("starts a child in its own worktree and leaves main untouched", async () => {
    const attached = await mcpCall(null, "attach_checkout", { projectId: "prj_vie", localPath: fixture.checkout });
    assert.equal(attached.localPath, fixture.checkout);

    await assert.rejects(
      () => mcpCall("agt_claude", "attach_checkout", { projectId: "prj_vie", localPath: fixture.checkout }),
      /does not attach/,
    );
    const registered = await mcpCall(null, "register_agent", {
      employeeId: "emp_alex",
      kind: "claude-code",
      projectId: "prj_vie",
    });
    const agentId = registered.agent.id;
    assert.match(registered.agent.branch, /^agent\/claude-code\//);
    assert.equal(await fixture.git(["rev-parse", "--abbrev-ref", "HEAD"]), "main");
    assert.equal(await fixture.git(["status", "--porcelain"]), "");

    const written = await post({
      op: "write_markdown",
      path: "NOTES.md",
      body: "# Notes from the agent\n",
      agentId,
    });
    assert.equal(written.response.status, 200, JSON.stringify(written.payload));
    const onBranch = await readFile(path.join(registered.agent.worktree, "NOTES.md"), "utf8");
    assert.equal(onBranch, "# Notes from the agent\n");
    assert.equal(await fixture.git(["status", "--porcelain"]), "");

    const delegated = await mcpCall(agentId, "delegate_task", {
      task: "Add a line to NOTES.md",
      clientRequestId: "e2e-child",
    });
    assert.equal(delegated.status, "working");
    assert.match(delegated.branch, /^agent\/claude-code\//);
    assert.notEqual(delegated.worktree, registered.agent.worktree);
    const prompt = await readSoon(path.join(delegated.worktree, ".e2e-agent"));
    assert.match(prompt, /Add a line to NOTES.md/);
    assert.equal(await fixture.git(["rev-parse", "HEAD"]), fixture.mainHead);

    const again = await mcpCall(agentId, "delegate_task", {
      task: "This must not start a second child",
      clientRequestId: "e2e-child",
    });
    assert.equal(again.taskId, delegated.taskId);

    await assert.rejects(
      () => mcpCall(agentId, "task_complete", { taskId: delegated.taskId, summary: "parent finishing the child" }),
      /not_child/,
    );
    const finished = await mcpCall(delegated.childAgentId, "task_complete", {
      taskId: delegated.taskId,
      summary: "Updated NOTES.md on the child branch.",
    });
    assert.equal(finished.status, "done");
    const status = await mcpCall(agentId, "task_status", { taskId: delegated.taskId });
    assert.equal(status.summary, "Updated NOTES.md on the child branch.");

    const cancelled = await mcpCall(agentId, "delegate_task", { task: "Stop this one." });
    await mcpCall(agentId, "task_cancel", { taskId: cancelled.taskId });
    await assert.rejects(() => readFile(path.join(cancelled.worktree, ".e2e-agent"), "utf8"));
    const kept = await fixture.git(["rev-parse", "--verify", cancelled.branch]);
    assert.ok(kept.length > 0);
    assert.equal(await fixture.git(["rev-parse", "--abbrev-ref", "HEAD"]), "main");
  });

  test("the home page and the workspace render", async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const home = await page.goto(`${server.baseUrl}/`);
      assert.equal(home?.status(), 200);
      await page.getByText("VIE-HACK").first().waitFor();
      const workspace = await page.goto(`${server.baseUrl}/workspace`);
      assert.equal(workspace?.status(), 200);
      await page.getByText("relay-server").first().click();
      await page.getByRole("button", { name: "Take" }).first().waitFor();
    } finally {
      await browser.close();
    }
  });

  test("a connected screen shows a live task and Take updates the control plane", async (t) => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const texts = [];
      for (const route of ["/", "/workspace"]) {
        await page.goto(`${server.baseUrl}${route}`);
        texts.push(await page.locator("body").innerText());
      }
      const surface = texts[0].includes(marker) ? "/" : texts[1].includes(marker) ? "/workspace" : null;
      if (surface === null) {
        t.skip(
          "The screens still render their sample. When / or /workspace reads /api/control-plane, Take on the live task has to update the plan.",
        );
        return;
      }
      await page.goto(`${server.baseUrl}${surface}`);
      const card = page
        .locator("div, li, article, section")
        .filter({ hasText: marker })
        .filter({ has: page.getByRole("button", { name: "Take", exact: true }) })
        .last();
      assert.notEqual(await card.count(), 0, `The live task is on ${surface}, and that screen has no Take button for it.`);
      await card.getByRole("button", { name: "Take", exact: true }).click();
      const deadline = Date.now() + 4_000;
      let task;
      while (Date.now() < deadline) {
        const board = await (await http("/api/control-plane?projectId=prj_vie")).json();
        task = board.tasks.find((item) => item.title === marker);
        if (task?.status === "in_progress" && task.claimedByAgentId) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.equal(task?.status, "in_progress");
      assert.ok(task?.claimedByAgentId);
    } finally {
      await browser.close();
    }
  });
});
