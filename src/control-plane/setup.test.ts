import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { harnessName, viewerId } from "@/src/workspace/live";
import { sessionArgv, sessionScript, shellQuote, type SessionInput } from "./harnesses";
import { assertHttpOp } from "./http";
import type { DispatchContext, Ports } from "./perform";
import { perform } from "./perform";
import type { SetupPorts } from "./setup";
import type { ChatThread, HarnessInfo, SetupStatus, StartAgentResult } from "./setup-types";
import { readControlPlane } from "./store";

const now = "2026-12-18T15:00:00.000Z";

function ctx(dataPath: string, agentId: string | null = null): DispatchContext {
  return { dataPath, agentId, projectId: null, now, worktreesRoot: path.join(path.dirname(dataPath), "worktrees") };
}

function fakes(dir: string) {
  const opened: string[] = [];
  const removed: unknown[][] = [];
  const ports: Ports = {
    async createWorktree(input) {
      return { branch: `agent/${input.kind}/${input.agentId}`, worktreePath: path.join(dir, "wt", input.agentId) };
    },
    async removeWorktree(...args: unknown[]) {
      removed.push(args);
    },
    async changedFiles() {
      return [];
    },
    async launch() {
      return { started: true, detail: "", pid: null };
    },
    async writeMcpConfig(input) {
      return path.join(dir, "mcp", `${input.agentId}.json`);
    },
    async assertGitRepo() {
      return undefined;
    },
    async readMarkdown() {
      return "";
    },
    async writeMarkdown() {
      return undefined;
    },
  };
  const setup: SetupPorts = {
    platform: "darwin",
    probe: {
      resolve: (command) => (command === "claude" || command === "codex" || command === "/opt/aider" ? `/bin/${path.basename(command)}` : null),
      version: async (bin) => `${path.basename(bin)} 1.0.0`,
    },
    async openTerminal(scriptPath) {
      opened.push(scriptPath);
      return { opened: true, detail: "Opened in Terminal." };
    },
    async repoInfo() {
      return { repoUrl: "https://github.com/example/shop.git", defaultBranch: "main" };
    },
    async ensureMcpBundle() {
      return undefined;
    },
  };
  return { ports, setup, opened, removed };
}

async function withDir(name: string, run: (dir: string, dataPath: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), `vie-setup-${name}-`));
  try {
    await run(dir, path.join(dir, "control-plane.json"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("setup_status lists built-in harnesses with what is installed", async () => {
  await withDir("status", async (dir, dataPath) => {
    const { ports, setup } = fakes(dir);
    const status = (await perform(ctx(dataPath), { op: "setup_status" }, ports, setup)) as SetupStatus;
    assert.equal(status.profile, null);
    assert.equal(status.platform, "darwin");
    const byId = new Map(status.harnesses.map((item) => [item.id, item]));
    assert.equal(byId.get("claude-code")?.available, true);
    assert.equal(byId.get("claude-code")?.version, "claude 1.0.0");
    assert.equal(byId.get("codex")?.resolvedPath, "/bin/codex");
    const grok = byId.get("grok-build");
    assert.equal(grok?.available, false);
    assert.ok(grok?.installHint && grok.installHint.length > 0);
    assert.ok(status.projects.length > 0);
    assert.equal(status.dataPath, dataPath);
  });
});

test("save_profile creates an employee once and reuses a known handle", async () => {
  await withDir("profile", async (dir, dataPath) => {
    const { ports, setup } = fakes(dir);
    const first = (await perform(ctx(dataPath), { op: "save_profile", name: "Mira Kovac", handle: "@mirak" }, ports, setup)) as {
      profile: { employeeId: string; handle: string };
    };
    assert.equal(first.profile.handle, "mirak");
    const again = (await perform(ctx(dataPath), { op: "save_profile", name: "Mira K.", handle: "mirak" }, ports, setup)) as {
      profile: { employeeId: string; name: string };
    };
    assert.equal(again.profile.employeeId, first.profile.employeeId);
    assert.equal(again.profile.name, "Mira K.");
    const state = await readControlPlane(dataPath, now);
    assert.equal(state.employees.filter((item) => item.handle === "mirak").length, 1);
    const stored = JSON.parse(await readFile(path.join(dir, "profile.json"), "utf8")) as { employeeId: string };
    assert.equal(stored.employeeId, first.profile.employeeId);
    const status = (await perform(ctx(dataPath), { op: "setup_status" }, ports, setup)) as SetupStatus;
    assert.equal(status.profile?.name, "Mira K.");
  });
});

test("add_harness stores a custom harness and remove_harness drops it", async () => {
  await withDir("harness", async (dir, dataPath) => {
    const { ports, setup } = fakes(dir);
    const added = (await perform(
      ctx(dataPath),
      { op: "add_harness", label: "Aider", command: "/opt/aider", args: ["--no-auto-commits"] },
      ports,
      setup,
    )) as { harness: HarnessInfo };
    assert.equal(added.harness.id, "custom-aider");
    assert.equal(added.harness.kind, "custom");
    assert.equal(added.harness.available, true);
    const listed = (await perform(ctx(dataPath), { op: "check_harnesses" }, ports, setup)) as { harnesses: HarnessInfo[] };
    assert.equal(listed.harnesses.some((item) => item.id === "custom-aider"), true);
    await assert.rejects(perform(ctx(dataPath), { op: "remove_harness", harnessId: "codex" }, ports, setup), /built-in/);
    await perform(ctx(dataPath), { op: "remove_harness", harnessId: "custom-aider" }, ports, setup);
    const after = (await perform(ctx(dataPath), { op: "check_harnesses" }, ports, setup)) as { harnesses: HarnessInfo[] };
    assert.equal(after.harnesses.some((item) => item.id === "custom-aider"), false);
  });
});

test("add_project attaches once, start_agent opens a session, stop_agent ends it", async () => {
  await withDir("agent", async (dir, dataPath) => {
    const { ports, setup, opened } = fakes(dir);
    const checkout = path.join(dir, "shop");
    const added = (await perform(ctx(dataPath), { op: "add_project", localPath: checkout }, ports, setup)) as {
      project: { id: string; name: string; localPath: string; defaultBranch: string };
    };
    assert.equal(added.project.name, "shop");
    assert.equal(added.project.localPath, checkout);
    assert.equal(added.project.defaultBranch, "main");
    const twice = (await perform(ctx(dataPath), { op: "add_project", localPath: checkout }, ports, setup)) as {
      project: { id: string };
    };
    assert.equal(twice.project.id, added.project.id);

    await assert.rejects(
      perform(ctx(dataPath), { op: "start_agent", projectId: added.project.id, harnessId: "claude-code" }, ports, setup),
      /Save your name/,
    );
    await perform(ctx(dataPath), { op: "save_profile", name: "Mira", handle: "mirak" }, ports, setup);
    await assert.rejects(
      perform(ctx(dataPath), { op: "start_agent", projectId: added.project.id, harnessId: "grok-build" }, ports, setup),
      /not installed/,
    );

    const result = (await perform(
      ctx(dataPath),
      { op: "start_agent", projectId: added.project.id, harnessId: "claude-code" },
      ports,
      setup,
    )) as StartAgentResult;
    assert.equal(result.launch.started, true);
    assert.equal(result.agent.harnessId, "claude-code");
    assert.match(result.agent.branch ?? "", /^agent\/claude-code\//);
    assert.match(result.launch.command, /--mcp-config/);
    assert.match(result.launch.detail, /in the chat/);
    // No terminal: the conversation lives in the app.
    assert.equal(opened.length, 0);
    const empty = (await perform(ctx(dataPath), { op: "chat_read", agentId: result.agent.id }, ports, setup)) as ChatThread;
    assert.deepEqual(empty, { agentId: result.agent.id, running: false, items: [] });
    // The fake harness path does not exist, so the turn ends with a readable error, not a crash.
    await perform(ctx(dataPath), { op: "chat_send", agentId: result.agent.id, text: "Fix the cart total" }, ports, setup);
    let thread: ChatThread = empty;
    for (let i = 0; i < 50 && (thread.items.length < 2 || thread.running); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      thread = (await perform(ctx(dataPath), { op: "chat_read", agentId: result.agent.id }, ports, setup)) as ChatThread;
    }
    assert.equal(thread.running, false);
    assert.deepEqual(thread.items.map((item) => item.role), ["user", "error"]);
    assert.equal(thread.items[0]?.text, "Fix the cart total");
    await new Promise((resolve) => setTimeout(resolve, 50));

    let state = await readControlPlane(dataPath, now);
    const agent = state.agents.find((item) => item.id === result.agent.id);
    assert.equal(agent?.status, "active");
    assert.equal(agent?.harnessLabel, "Claude Code");
    assert.equal(state.events.some((item) => item.kind === "agent_started" && item.agentId === result.agent.id), true);

    await assert.rejects(
      perform(ctx(dataPath), { op: "remove_project", projectId: added.project.id }, ports, setup),
      /Stop the agent/,
    );
    await perform(
      { ...ctx(dataPath), projectId: added.project.id, agentId: result.agent.id },
      { op: "announce_claim", files: ["src/cart.ts"] },
      ports,
    );
    await perform(ctx(dataPath), { op: "stop_agent", agentId: result.agent.id }, ports, setup);
    state = await readControlPlane(dataPath, now);
    assert.equal(state.agents.find((item) => item.id === result.agent.id)?.status, "done");
    const claims = state.claims.filter((claim) => claim.agentId === result.agent.id);
    assert.equal(claims.every((claim) => Date.parse(claim.expiresAt) <= Date.parse(now)), true);

    await perform(ctx(dataPath), { op: "remove_project", projectId: added.project.id }, ports, setup);
    state = await readControlPlane(dataPath, now);
    assert.equal(state.projects.some((item) => item.id === added.project.id), false);
    assert.equal(state.agents.some((item) => item.id === result.agent.id), false);
  });
});

test("a custom harness starts with its own command", async () => {
  await withDir("custom", async (dir, dataPath) => {
    const { ports, setup } = fakes(dir);
    const added = (await perform(ctx(dataPath), { op: "add_project", localPath: path.join(dir, "shop") }, ports, setup)) as {
      project: { id: string };
    };
    await perform(ctx(dataPath), { op: "save_profile", name: "Mira", handle: "mirak" }, ports, setup);
    await perform(ctx(dataPath), { op: "add_harness", label: "Aider", command: "/opt/aider", args: ["--yes"] }, ports, setup);
    const result = (await perform(
      ctx(dataPath),
      { op: "start_agent", projectId: added.project.id, harnessId: "custom-aider" },
      ports,
      setup,
    )) as StartAgentResult;
    assert.match(result.agent.branch ?? "", /^agent\/custom\//);
    assert.match(result.launch.command, /\/bin\/aider --yes$/);
    const state = await readControlPlane(dataPath, now);
    const agent = state.agents.find((item) => item.id === result.agent.id);
    assert.equal(agent?.kind, "custom");
    assert.equal(harnessName({ kind: "custom", harnessLabel: agent?.harnessLabel }), "Aider");
  });
});

test("setup ops are refused to an agent and on a hosted copy", async () => {
  await withDir("refuse", async (dir, dataPath) => {
    const { ports, setup } = fakes(dir);
    await assert.rejects(perform(ctx(dataPath, "agt_claude"), { op: "setup_status" }, ports, setup), /An agent cannot/);
    process.env.CURSOR_APP_ID = "app_test";
    try {
      await assert.rejects(perform(ctx(dataPath), { op: "setup_status" }, ports, setup), /desktop app/);
    } finally {
      delete process.env.CURSOR_APP_ID;
    }
  });
  assert.doesNotThrow(() => assertHttpOp("attach_checkout"));
  assert.doesNotThrow(() => assertHttpOp("start_agent"));
  assert.throws(() => assertHttpOp("start_agent", { hosted: true }), /desktop app/);
  assert.throws(() => assertHttpOp("attach_checkout", { hosted: true }), /desktop app/);
  assert.throws(() => assertHttpOp("register_agent"), /not available over HTTP/);
});

test("session commands quote the task and pass the board to Codex", () => {
  const input: SessionInput = {
    agentId: "agt_1",
    projectId: "prj_shop",
    projectName: "shop",
    branch: "agent/codex/agt_1",
    defaultBranch: "main",
    worktree: "/tmp/my wt",
    dataPath: "/tmp/cp.json",
    repoRoot: "/repo",
    mcpConfigPath: "/tmp/mcp.json",
    mcpBundlePath: "/repo/dist/mcp.mjs",
    nodePath: "/usr/local/bin/node",
    task: "Don't break it",
  };
  const codex: HarnessInfo = {
    id: "codex",
    label: "Codex",
    kind: "codex",
    builtIn: true,
    command: "codex",
    args: [],
    resolvedPath: "/bin/codex",
    version: null,
    available: true,
    installHint: null,
  };
  const argv = sessionArgv(codex, input);
  assert.equal(argv[0], "/bin/codex");
  assert.equal(argv.includes('mcp_servers.vie.env.VIE_AGENT_ID="agt_1"'), true);
  assert.equal(argv.at(-1), "Don't break it");
  assert.equal(shellQuote("Don't"), `'Don'\\''t'`);
  const script = sessionScript(codex, input);
  assert.match(script, /^cd '\/tmp\/my wt' \|\| exit 1$/m);
});

test("the saved profile is the viewer", () => {
  const employees = [
    { id: "emp_a", name: "A", handle: "a" },
    { id: "emp_b", name: "B", handle: "b" },
  ];
  assert.equal(viewerId(employees, [{ employeeId: "emp_a" }], "emp_b"), "emp_b");
  assert.equal(viewerId(employees, [{ employeeId: "emp_a" }]), "emp_a");
});

test("the same GitHub repo matches with or without .git, over ssh, and in any case", async () => {
  const { sameRepoUrl } = await import("./setup");
  assert.ok(sameRepoUrl("https://github.com/florianneuninger/VIE-HACK", "https://github.com/florianneuninger/VIE-HACK.git"));
  assert.ok(sameRepoUrl("git@github.com:florianneuninger/VIE-HACK.git", "https://github.com/florianneuninger/vie-hack/"));
  assert.ok(!sameRepoUrl("https://github.com/a/b", "https://github.com/a/c"));
});
