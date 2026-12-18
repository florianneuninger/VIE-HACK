import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { claimPathsEqual, overlappingFiles } from "@/src/lib/claims";
import { announceClaim } from "./reduce";
import type { Ports } from "./perform";
import { perform } from "./perform";
import { readControlPlane } from "./store";
import type { DispatchContext } from "./perform";
import type { PlaneState } from "./types";

const now = "2026-12-18T15:00:00.000Z";

function ctx(dataPath: string): DispatchContext {
  return {
    dataPath,
    agentId: "agt_claude",
    projectId: "prj_vie",
    now,
    worktreesRoot: path.join(path.dirname(dataPath), "worktrees"),
  };
}

function ports(worktree: string, started = true): Ports & { launched: number; written: string[]; removed: unknown[][] } {
  const fake = {
    launched: 0,
    written: [] as string[],
    removed: [] as unknown[][],
    async createWorktree(input: { agentId: string; kind: string }) {
      return { branch: `agent/${input.kind}/${input.agentId}`, worktreePath: path.join(worktree, input.agentId) };
    },
    async removeWorktree(...args: unknown[]) {
      fake.removed.push(args);
    },
    async changedFiles() {
      return ["src/lib/claims.ts"];
    },
    async launch() {
      fake.launched += 1;
      return { started, detail: started ? "test harness" : "no executable", pid: null, processStartTicks: null };
    },
    async writeMcpConfig() {
      return path.join(worktree, "mcp.json");
    },
    async assertGitRepo() {
      return undefined;
    },
    async readMarkdown() {
      return "# Hello\n";
    },
    async writeMarkdown(_root: string, relativePath: string) {
      fake.written.push(relativePath);
    },
  };
  return fake;
}

test("seed keeps the demo overlap and drops the expired claim", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-seed-"));
  try {
    const state = await readControlPlane(path.join(dir, "state.json"), now);
    const overlap = overlappingFiles(state.claims, now);
    assert.equal(overlap.has("app/page.tsx"), true);
    assert.equal(overlap.has("SPEC.md"), false);
    assert.equal(overlap.has("public/brand/imploa-logo.svg"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("take and lock leave one holder, and a strict lock blocks", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-claim-"));
  const dataPath = path.join(dir, "state.json");
  try {
    const board = await perform(ctx(dataPath), { op: "snapshot", projectId: "prj_vie" });
    assert.ok(board && typeof board === "object" && "conflicts" in board);
    const conflicts = board.conflicts as { path: string; blocked: boolean }[];
    assert.equal(conflicts.some((item) => item.path === "app/page.tsx" && item.blocked === false), true);

    await perform(ctx(dataPath), { op: "resolve_conflict", path: "app/page.tsx", action: "lock" });
    const after = await perform(ctx(dataPath), { op: "list_conflicts" });
    assert.deepEqual(after, { conflicts: [] });

    await assert.rejects(
      () => perform({ ...ctx(dataPath), agentId: "agt_codex" }, { op: "announce_claim", files: ["app/page.tsx"] }),
      /locked/,
    );

    await assert.rejects(
      () =>
        perform(
          { ...ctx(dataPath), agentId: "agt_claude" },
          { op: "announce_claim", files: ["public/brand/imploa-logo.svg"] },
        ),
      /locked/,
    );
    await perform(
      { ...ctx(dataPath), agentId: "agt_codex" },
      { op: "announce_claim", files: ["public/brand/imploa-logo.svg"] },
    );
    const still = await perform(ctx(dataPath), { op: "list_conflicts" });
    assert.deepEqual(still, { conflicts: [] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("delegate gives the child only its task, on its own branch", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-delegate-"));
  const dataPath = path.join(dir, "state.json");
  const fake = ports(dir);
  try {
    await perform({ ...ctx(dataPath), agentId: null }, { op: "attach_checkout", localPath: dir }, fake);
    const first = await perform(
      ctx(dataPath),
      { op: "delegate_task", task: "Fix the overlap helper.", clientRequestId: "req-1" },
      fake,
    );
    const second = await perform(
      ctx(dataPath),
      { op: "delegate_task", task: "A different task.", clientRequestId: "req-1" },
      fake,
    );
    assert.equal(fake.launched, 1);
    assert.equal((first as { taskId: string }).taskId, (second as { taskId: string }).taskId);
    assert.equal((first as { task: string }).task, "Fix the overlap helper.");
    assert.match((first as { branch: string }).branch, /^agent\/claude-code\/agt_/);
    assert.notEqual((first as { branch: string }).branch, "main");

    const childId = (first as { childAgentId: string }).childAgentId;
    const taskId = (first as { taskId: string }).taskId;
    await perform({ ...ctx(dataPath), agentId: childId }, { op: "task_complete", taskId, summary: "Helper ignores expired claims." });
    const status = await perform(ctx(dataPath), { op: "task_status", taskId });
    assert.equal((status as { summary: string }).summary, "Helper ignores expired claims.");
    assert.equal((status as { status: string }).status, "done");

    const message = await perform(ctx(dataPath), {
      op: "message_agent",
      toAgentId: childId,
      body: "Please leave src/data/demo.ts alone.",
      files: ["src/data/demo.ts"],
    });
    assert.equal((message as { body: string }).body, "Please leave src/data/demo.ts alone.");
    const inbox = await perform({ ...ctx(dataPath), agentId: childId }, { op: "read_messages" });
    assert.equal((inbox as { messages: unknown[] }).messages.length, 1);

    await assert.rejects(
      () =>
        perform(ctx(dataPath), {
          op: "task_complete",
          taskId,
          summary: "stolen",
          agentId: childId,
        }),
      /bound to a different agent/,
    );

    const cancelled = await perform(ctx(dataPath), { op: "delegate_task", task: "Stop this one." }, fake);
    await perform(ctx(dataPath), { op: "task_cancel", taskId: (cancelled as { taskId: string }).taskId }, fake);
    assert.equal(fake.removed.length, 1);
    assert.equal(fake.removed[0]?.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("cancel leaves the worktree when the process was not stopped", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-cancel-"));
  const dataPath = path.join(dir, "state.json");
  const fake = ports(dir);
  fake.launch = async () => {
    fake.launched += 1;
    return { started: true, detail: "held", pid: process.pid, processStartTicks: null };
  };
  try {
    await perform({ ...ctx(dataPath), agentId: null }, { op: "attach_checkout", localPath: dir }, fake);
    const delegated = await perform(ctx(dataPath), { op: "delegate_task", task: "Keep working." }, fake);
    await perform(ctx(dataPath), { op: "task_cancel", taskId: (delegated as { taskId: string }).taskId }, fake);
    assert.equal(fake.removed.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a launch that does not start is not left working", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-fail-"));
  const dataPath = path.join(dir, "state.json");
  const fake = ports(dir, false);
  try {
    await perform({ ...ctx(dataPath), agentId: null }, { op: "attach_checkout", localPath: dir }, fake);
    const result = await perform(ctx(dataPath), { op: "delegate_task", task: "Try anyway." }, fake);
    assert.equal((result as { status: string }).status, "failed");
    assert.equal(fake.launched, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a file claimed in another project is not an overlap", () => {
  const stamp = "2026-12-18T15:00:00.000Z";
  const later = "2026-12-18T19:00:00.000Z";
  const agent = {
    id: "agt_a",
    kind: "claude-code" as const,
    employeeId: "emp",
    status: "active" as const,
    projectId: "prj_a",
    branch: "agent/claude-code/agt_a",
    worktree: "/tmp/a",
    parentAgentId: null,
  };
  const state: PlaneState = {
    employees: [{ id: "emp", name: "Alex", handle: "Alex-saldo" }],
    projects: [
      { id: "prj_a", name: "A", repoUrl: "https://example.com/a", defaultBranch: "main", localPath: "/tmp/a" },
      { id: "prj_b", name: "B", repoUrl: "https://example.com/b", defaultBranch: "main", localPath: "/tmp/b" },
    ],
    agents: [agent, { ...agent, id: "agt_b", projectId: "prj_b", branch: "agent/claude-code/agt_b", worktree: "/tmp/b" }],
    claims: [
      {
        id: "clm_b",
        agentId: "agt_b",
        projectId: "prj_b",
        branch: "agent/claude-code/agt_b",
        files: ["README.md"],
        mode: "warning",
        createdAt: stamp,
        expiresAt: later,
      },
    ],
    tasks: [],
    events: [],
    handoffs: [],
    pullRequestOverlaps: [],
    delegations: [],
    messages: [],
  };
  const step = announceClaim(state, {
    agentId: "agt_a",
    projectId: "prj_a",
    files: ["README.md"],
    now: stamp,
    claimId: "clm_a",
    eventId: "evt_a",
  });
  assert.equal(step.state.events.some((event) => event.kind === "overlap_warning"), false);
});

test("folded claim paths count as the same file", () => {
  assert.equal(claimPathsEqual("README.md", "readme.md", true), true);
  assert.equal(claimPathsEqual("README.md", "readme.md", false), false);
  const stamp = "2026-12-18T15:00:00.000Z";
  const later = "2026-12-18T19:00:00.000Z";
  const claim = {
    id: "clm",
    agentId: "agt_a",
    projectId: "prj_a",
    branch: "agent/claude-code/agt_a",
    mode: "warning" as const,
    createdAt: stamp,
    expiresAt: later,
  };
  const overlap = overlappingFiles(
    [
      { ...claim, files: ["README.md"] },
      { ...claim, id: "clm_b", agentId: "agt_b", files: ["readme.md"] },
    ],
    stamp,
    true,
  );
  assert.equal(overlap.size, 1);
});

test("plan claim, hand, and release change the owner", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-plan-"));
  const dataPath = path.join(dir, "state.json");
  try {
    const added = await perform(ctx(dataPath), {
      op: "update_plan",
      action: "add",
      title: "Wire the activity feed",
      needs: ["tsk_tokens"],
    });
    const taskId = (added as { task: { id: string } }).task.id;
    await perform(ctx(dataPath), { op: "update_plan", action: "claim", taskId });
    await perform(ctx(dataPath), { op: "update_plan", action: "hand", taskId, toAgentId: "agt_codex" });
    const plan = await perform({ ...ctx(dataPath), agentId: "agt_codex" }, { op: "read_plan" });
    const current = (plan as { plan: { current: { id: string; claimedByAgentId: string }[] } }).plan.current;
    assert.equal(current.find((task) => task.id === taskId)?.claimedByAgentId, "agt_codex");
    await assert.rejects(
      () => perform(ctx(dataPath), { op: "update_plan", action: "edit", taskId, title: "Taken over" }),
      /does not hold/,
    );
    await perform(
      { ...ctx(dataPath), agentId: "agt_codex" },
      { op: "update_plan", action: "edit", taskId, title: "Wire the feed" },
    );
    const child = await perform(ctx(dataPath), {
      op: "update_plan",
      action: "add",
      title: "Depends on the feed",
      needs: [taskId],
    });
    const childId = (child as { task: { id: string } }).task.id;
    await assert.rejects(
      () =>
        perform(
          { ...ctx(dataPath), agentId: "agt_codex" },
          { op: "update_plan", action: "edit", taskId, needs: [childId] },
        ),
      /loops/,
    );
    await perform({ ...ctx(dataPath), agentId: "agt_codex" }, { op: "update_plan", action: "release", taskId });
    const released = await perform(ctx(dataPath), { op: "read_plan" });
    const open = (released as { plan: { next: { id: string }[]; later: { id: string }[] } }).plan;
    assert.equal(open.next.some((task) => task.id === taskId), true);
    assert.equal(open.later.some((task) => task.id === taskId), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("markdown writes land in the agent worktree after a claim", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-md-"));
  const dataPath = path.join(dir, "state.json");
  const fake = ports(dir);
  try {
    await perform({ ...ctx(dataPath), agentId: null }, { op: "attach_checkout", localPath: dir }, fake);
    const registered = await perform(
      { ...ctx(dataPath), agentId: null },
      { op: "register_agent", employeeId: "emp_alex", kind: "codex" },
      fake,
    );
    const agentId = (registered as { agent: { id: string; branch: string } }).agent.id;
    assert.match((registered as { agent: { branch: string } }).agent.branch, /^agent\/codex\//);
    await perform({ ...ctx(dataPath), agentId }, { op: "write_markdown", path: "SPEC.md", body: "# Spec\n" }, fake);
    assert.deepEqual(fake.written, ["SPEC.md"]);
    await assert.rejects(
      () => perform({ ...ctx(dataPath), agentId }, { op: "write_markdown", path: "../secrets.md", body: "no" }, fake),
      /leaves the checkout|Invalid file path/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
