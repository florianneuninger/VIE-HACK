import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Employee } from "@/src/types/control-plane";
import { readChat, sendChat, stopChat, type ChatTurnInput } from "./chat";
import { ControlPlaneError } from "./errors";
import {
  addCustomHarness,
  defaultProbe,
  findHarness,
  listHarnesses,
  removeCustomHarness,
  sessionCommandLine,
  slugify,
  type HarnessProbe,
  type SessionInput,
} from "./harnesses";
import { createId } from "./ids";
import { mcpBundlePath, repoRoot, worktreesRootFor } from "./paths";
import { addAgent, expireAgentClaims, projectById } from "./reduce";
import type { HarnessInfo, SetupProfile, SetupProject, SetupStatus, StartAgentResult } from "./setup-types";
import { readControlPlane, updateState } from "./store";
import type { PlaneAgent, PlaneProject, PlaneState } from "./types";
import type { DispatchContext, Ports } from "./perform";

const exec = promisify(execFile);

export const SETUP_OPS = new Set([
  "setup_status",
  "check_harnesses",
  "save_profile",
  "add_harness",
  "remove_harness",
  "add_project",
  "remove_project",
  "start_agent",
  "stop_agent",
  "chat_send",
  "chat_read",
]);

export interface SetupPorts {
  probe: HarnessProbe;
  platform: string;
  /** Opens the session script in a terminal window. */
  openTerminal(scriptPath: string): Promise<{ opened: boolean; detail: string }>;
  repoInfo(localPath: string): Promise<{ repoUrl: string; defaultBranch: string }>;
  /** Builds dist/mcp.mjs when it is missing, so the agent can reach the board. */
  ensureMcpBundle(): Promise<void>;
}

async function gitOut(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await exec("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    const text = stdout.trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

async function localBranchExists(cwd: string, branch: string): Promise<boolean> {
  return (await gitOut(cwd, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) !== null;
}

export async function detectRepoInfo(localPath: string): Promise<{ repoUrl: string; defaultBranch: string }> {
  const remote = await gitOut(localPath, ["remote", "get-url", "origin"]);
  const repoUrl = remote ?? `file://${localPath}`;
  const candidates: string[] = [];
  const originHead = await gitOut(localPath, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (originHead) candidates.push(originHead.replace(/^origin\//, ""));
  const current = await gitOut(localPath, ["symbolic-ref", "--short", "HEAD"]);
  if (current) candidates.push(current);
  candidates.push("main", "master");
  for (const candidate of candidates) {
    if (await localBranchExists(localPath, candidate)) return { repoUrl, defaultBranch: candidate };
  }
  return { repoUrl, defaultBranch: originHead?.replace(/^origin\//, "") ?? current ?? "main" };
}

export const defaultSetupPorts: SetupPorts = {
  probe: defaultProbe,
  platform: process.platform,
  async openTerminal(scriptPath) {
    if (process.env.VIE_NO_TERMINAL === "1") {
      return { opened: false, detail: "Opening a terminal is turned off (VIE_NO_TERMINAL=1)." };
    }
    if (process.platform !== "darwin") {
      return { opened: false, detail: "Opening a terminal is only wired on macOS." };
    }
    try {
      await exec("open", ["-a", process.env.VIE_TERMINAL_APP || "Terminal", scriptPath]);
      return { opened: true, detail: "Opened in Terminal." };
    } catch (error) {
      const message = error instanceof Error ? error.message : "open failed";
      return { opened: false, detail: `Terminal did not open: ${message}` };
    }
  },
  repoInfo: detectRepoInfo,
  async ensureMcpBundle() {
    if (existsSync(mcpBundlePath())) return;
    const script = path.join(repoRoot(), "scripts", "build-mcp.mjs");
    if (!existsSync(script)) return;
    await exec(process.execPath, [script], { cwd: repoRoot() });
  },
};

function hosted(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

/** Profile, custom harnesses and session scripts sit next to the board file. */
export function setupHome(ctx: DispatchContext): string {
  return path.dirname(path.resolve(ctx.dataPath));
}

function profileFile(ctx: DispatchContext): string {
  return path.join(setupHome(ctx), "profile.json");
}

export async function readProfileEmployeeId(dataPath: string): Promise<string | null> {
  try {
    const raw = JSON.parse(await readFile(path.join(path.dirname(path.resolve(dataPath)), "profile.json"), "utf8")) as {
      employeeId?: unknown;
    };
    return typeof raw.employeeId === "string" && raw.employeeId.length > 0 ? raw.employeeId : null;
  } catch {
    return null;
  }
}

/** The profile's employee, only when it is still on the board. */
export async function viewerFromProfile(dataPath: string, employees: Employee[]): Promise<string | null> {
  const id = await readProfileEmployeeId(dataPath);
  return id && employees.some((employee) => employee.id === id) ? id : null;
}

async function profileOf(ctx: DispatchContext, state: PlaneState): Promise<SetupProfile | null> {
  const id = await readProfileEmployeeId(ctx.dataPath);
  const employee = id ? state.employees.find((item) => item.id === id) : undefined;
  return employee ? { employeeId: employee.id, name: employee.name, handle: employee.handle } : null;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ControlPlaneError("invalid", `${field} is required.`);
  }
  return value.trim();
}

function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ControlPlaneError("invalid", "Expected a string.");
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function setupProject(state: PlaneState, project: PlaneProject): SetupProject {
  return {
    id: project.id,
    name: project.name,
    localPath: project.localPath,
    defaultBranch: project.defaultBranch,
    repoUrl: project.repoUrl,
    activeAgents: state.agents.filter((agent) => agent.projectId === project.id && agent.status === "active").length,
  };
}

function uniqueId(prefix: string, base: string, taken: Set<string>): string {
  const slug = slugify(base).replace(/-/g, "_") || "item";
  const first = `${prefix}_${slug}`;
  if (!taken.has(first)) return first;
  return createId(`${prefix}_${slug}`);
}

function eventFor(
  now: string,
  kind: "agent_started" | "agent_stopped",
  projectId: string,
  agentId: string,
  summary: string,
) {
  return { id: createId("evt"), at: now, kind, projectId, agentId, summary, files: [] };
}

export async function performSetup(
  ctx: DispatchContext,
  op: string,
  body: Record<string, unknown>,
  ports: Ports,
  setup: SetupPorts = defaultSetupPorts,
): Promise<unknown> {
  if (ctx.agentId) throw new ControlPlaneError("forbidden", `An agent cannot call ${op}.`);
  if (hosted()) throw new ControlPlaneError("forbidden", `${op} is only available in the desktop app.`);
  const home = setupHome(ctx);

  if (op === "setup_status") {
    const state = await readControlPlane(ctx.dataPath, ctx.now);
    const status: SetupStatus = {
      platform: setup.platform,
      profile: await profileOf(ctx, state),
      harnesses: await listHarnesses(home, setup.probe),
      projects: state.projects.map((project) => setupProject(state, project)),
      dataPath: ctx.dataPath,
    };
    return status;
  }

  if (op === "check_harnesses") {
    return { harnesses: await listHarnesses(home, setup.probe) };
  }

  if (op === "save_profile") {
    const name = text(body.name, "name");
    const handle = text(body.handle, "handle").replace(/^@/, "");
    const currentId = await readProfileEmployeeId(ctx.dataPath);
    const employee = await updateState(ctx.dataPath, ctx.now, (state) => {
      const mine = currentId ? state.employees.find((item) => item.id === currentId) : undefined;
      const sameHandle = state.employees.find((item) => item.handle.toLowerCase() === handle.toLowerCase());
      const target = mine ?? sameHandle;
      if (target) {
        const updated = { ...target, name, handle };
        return {
          state: { ...state, employees: state.employees.map((item) => (item.id === target.id ? updated : item)) },
          result: updated,
        };
      }
      const created: Employee = {
        id: uniqueId("emp", handle || name, new Set(state.employees.map((item) => item.id))),
        name,
        handle,
      };
      return { state: { ...state, employees: [...state.employees, created] }, result: created };
    });
    const file = profileFile(ctx);
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ employeeId: employee.id }, null, 2)}\n`, "utf8");
    await rename(temporary, file);
    const profile: SetupProfile = { employeeId: employee.id, name: employee.name, handle: employee.handle };
    return { profile };
  }

  if (op === "add_harness") {
    const args =
      body.args === undefined || body.args === null
        ? []
        : Array.isArray(body.args) && body.args.every((arg) => typeof arg === "string")
          ? (body.args as string[]).filter((arg) => arg.length > 0)
          : (() => {
              throw new ControlPlaneError("invalid", "args must be a list of strings.");
            })();
    const added = await addCustomHarness(home, {
      label: text(body.label, "label"),
      command: text(body.command, "command"),
      args,
    });
    const harness: HarnessInfo = await findHarness(home, added.id, setup.probe);
    return { harness };
  }

  if (op === "remove_harness") {
    await removeCustomHarness(home, text(body.harnessId, "harnessId"));
    return { ok: true };
  }

  if (op === "add_project") {
    const localPath = path.resolve(text(body.localPath, "localPath"));
    await ports.assertGitRepo(localPath);
    const info = await setup.repoInfo(localPath);
    const project = await updateState(ctx.dataPath, ctx.now, (state) => {
      const existing =
        state.projects.find((item) => item.localPath !== null && path.resolve(item.localPath) === localPath) ??
        state.projects.find((item) => !item.repoUrl.startsWith("file://") && sameRepoUrl(item.repoUrl, info.repoUrl));
      if (existing) {
        const attached = { ...existing, localPath };
        return {
          state: { ...state, projects: state.projects.map((item) => (item.id === existing.id ? attached : item)) },
          result: attached,
        };
      }
      const created: PlaneProject = {
        id: uniqueId("prj", path.basename(localPath), new Set(state.projects.map((item) => item.id))),
        name: path.basename(localPath),
        repoUrl: info.repoUrl,
        defaultBranch: info.defaultBranch,
        localPath,
      };
      return { state: { ...state, projects: [...state.projects, created] }, result: created };
    });
    const state = await readControlPlane(ctx.dataPath, ctx.now);
    return { project: setupProject(state, project) };
  }

  if (op === "remove_project") {
    const projectId = text(body.projectId, "projectId");
    await updateState(ctx.dataPath, ctx.now, (state) => {
      const project = projectById(state, projectId);
      const running = state.agents.filter((agent) => agent.projectId === projectId && agent.status === "active");
      if (running.length > 0) {
        throw new ControlPlaneError(
          "agents_running",
          `Stop the ${running.length === 1 ? "agent" : `${running.length} agents`} on ${project.name} first.`,
        );
      }
      const agentIds = new Set(state.agents.filter((agent) => agent.projectId === projectId).map((agent) => agent.id));
      return {
        state: {
          ...state,
          projects: state.projects.filter((item) => item.id !== projectId),
          agents: state.agents.filter((agent) => !agentIds.has(agent.id)),
          claims: state.claims.filter((claim) => claim.projectId !== projectId),
          tasks: state.tasks.filter((task) => task.projectId !== projectId),
          events: state.events.filter((item) => item.projectId !== projectId),
          handoffs: state.handoffs.filter((item) => item.projectId !== projectId),
          pullRequestOverlaps: state.pullRequestOverlaps.filter((item) => item.projectId !== projectId),
          delegations: state.delegations.filter((item) => item.projectId !== projectId),
          messages: state.messages.filter((item) => item.projectId !== projectId),
        },
        result: undefined,
      };
    });
    return { ok: true };
  }

  if (op === "start_agent") return startAgent(ctx, body, ports, setup);

  if (op === "chat_read") return readChat(home, text(body.agentId, "agentId"));

  if (op === "chat_send") {
    const agentId = text(body.agentId, "agentId");
    const message = text(body.text, "text");
    return sendChat(home, agentId, message, await chatTurnFor(ctx, agentId, ports, setup));
  }

  if (op === "stop_agent") {
    const agentId = text(body.agentId, "agentId");
    await stopChat(home, agentId).catch(() => undefined);
    await updateState(ctx.dataPath, ctx.now, (state) => {
      const agent = state.agents.find((item) => item.id === agentId);
      if (!agent) throw new ControlPlaneError("unknown_agent", `Unknown agent ${agentId}.`);
      const expired = expireAgentClaims(state, agentId, ctx.now);
      const label = agent.harnessLabel ?? agent.kind;
      const next: PlaneState = {
        ...expired,
        agents: expired.agents.map((item) => (item.id === agentId ? { ...item, status: "done" } : item)),
        events:
          agent.projectId === null
            ? expired.events
            : [
                eventFor(ctx.now, "agent_stopped", agent.projectId, agentId, `${label} ${agentId} stopped.`),
                ...expired.events,
              ].slice(0, 300),
      };
      return { state: next, result: undefined };
    });
    return { ok: true };
  }

  throw new ControlPlaneError("unknown_op", `Unknown op ${op}.`);
}

async function startAgent(
  ctx: DispatchContext,
  body: Record<string, unknown>,
  ports: Ports,
  setup: SetupPorts,
): Promise<StartAgentResult> {
  const projectId = text(body.projectId, "projectId");
  const harnessId = text(body.harnessId, "harnessId");
  const task = optionalText(body.task);
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const profile = await profileOf(ctx, state);
  if (!profile) throw new ControlPlaneError("profile_required", "Save your name and handle before starting an agent.");
  const project = projectById(state, projectId);
  if (project.localPath === null) {
    throw new ControlPlaneError("checkout_required", `Add a local checkout of ${project.name} before starting an agent.`);
  }
  const harness = await findHarness(setupHome(ctx), harnessId, setup.probe);
  if (!harness.available) {
    throw new ControlPlaneError(
      "harness_missing",
      `${harness.label} is not installed.${harness.installHint ? ` ${harness.installHint}` : ""}`,
    );
  }
  const agentId = createId("agt");
  const kind = harness.kind;
  const created = await ports.createWorktree({
    repoPath: project.localPath,
    agentId,
    kind,
    baseBranch: project.defaultBranch,
    worktreesRoot: worktreesRootFor(projectId, ctx.worktreesRoot),
  });
  const agent: PlaneAgent = {
    id: agentId,
    kind,
    employeeId: profile.employeeId,
    status: "active",
    projectId,
    branch: created.branch,
    worktree: created.worktreePath,
    parentAgentId: null,
    harnessId: harness.id,
    harnessLabel: harness.label,
  };
  try {
    await updateState(ctx.dataPath, ctx.now, (current) => {
      const step = addAgent(current, agent);
      return {
        state: {
          ...step.state,
          events: [
            eventFor(ctx.now, "agent_started", projectId, agentId, `${profile.name} started ${harness.label} on ${created.branch}.`),
            ...step.state.events,
          ].slice(0, 300),
        },
        result: step.result,
      };
    });
  } catch (error) {
    await ports.removeWorktree(project.localPath, created.worktreePath, created.branch).catch(() => undefined);
    throw error;
  }
  await setup.ensureMcpBundle().catch(() => undefined);
  const mcpConfigPath = await ports.writeMcpConfig({ agentId, projectId, dataPath: ctx.dataPath });
  const session: SessionInput = {
    agentId,
    projectId,
    projectName: project.name,
    branch: created.branch,
    defaultBranch: project.defaultBranch,
    worktree: created.worktreePath,
    dataPath: ctx.dataPath,
    repoRoot: repoRoot(),
    mcpConfigPath,
    mcpBundlePath: mcpBundlePath(),
    nodePath: process.execPath,
    task,
  };
  const command = sessionCommandLine(harness, session);
  if (task) {
    await sendChat(setupHome(ctx), agentId, task, {
      harness,
      session,
      logPath: path.join(setupHome(ctx), "logs", `${agentId}.chat.log`),
      env: chatEnv(session),
    }).catch(() => undefined);
  }
  return {
    agent: { id: agentId, projectId, branch: created.branch, worktree: created.worktreePath, harnessId: harness.id },
    launch: {
      started: true,
      detail: task
        ? `${harness.label} started on ${created.branch} and is working on your message.`
        : `${harness.label} is ready on ${created.branch}. Tell it what to do in the chat.`,
      command,
    },
  };
}

function chatEnv(session: SessionInput): NodeJS.ProcessEnv {
  return {
    ...process.env,
    VIE_AGENT_ID: session.agentId,
    VIE_PROJECT_ID: session.projectId,
    VIE_DATA_PATH: session.dataPath,
    VIE_REPO_ROOT: session.repoRoot,
  };
}

/** Everything one background turn needs: the harness, the worktree, the board tools and the rules. */
async function chatTurnFor(ctx: DispatchContext, agentId: string, ports: Ports, setup: SetupPorts): Promise<ChatTurnInput> {
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const agent = state.agents.find((item) => item.id === agentId);
  if (!agent) throw new ControlPlaneError("unknown_agent", `Unknown agent ${agentId}.`);
  const profile = await profileOf(ctx, state);
  if (!profile || agent.employeeId !== profile.employeeId) {
    throw new ControlPlaneError("forbidden", "You can only talk to your own agents here. Send a message to the others instead.");
  }
  if (agent.status === "done") throw new ControlPlaneError("agent_stopped", "This agent was stopped. Start a new one.");
  if (!agent.projectId || !agent.worktree || !agent.branch) {
    throw new ControlPlaneError("checkout_required", "This agent has no worktree.");
  }
  const project = projectById(state, agent.projectId);
  const harness = await findHarness(setupHome(ctx), agent.harnessId ?? agent.kind, setup.probe);
  if (!harness.available) throw new ControlPlaneError("harness_missing", `${harness.label} is not installed.`);
  await setup.ensureMcpBundle().catch(() => undefined);
  const mcpConfigPath = await ports.writeMcpConfig({ agentId, projectId: agent.projectId, dataPath: ctx.dataPath });
  const session: SessionInput = {
    agentId,
    projectId: agent.projectId,
    projectName: project.name,
    branch: agent.branch,
    defaultBranch: project.defaultBranch,
    worktree: agent.worktree,
    dataPath: ctx.dataPath,
    repoRoot: repoRoot(),
    mcpConfigPath,
    mcpBundlePath: mcpBundlePath(),
    nodePath: process.execPath,
    task: null,
  };
  return { harness, session, logPath: path.join(setupHome(ctx), "logs", `${agentId}.chat.log`), env: chatEnv(session) };
}

/** github.com/a/b, https://github.com/a/b.git and git@github.com:a/b.git are the same repository. */
export function sameRepoUrl(left: string, right: string): boolean {
  const normal = (url: string) =>
    url
      .trim()
      .toLowerCase()
      .replace(/^git@([^:]+):/, "https://$1/")
      .replace(/^ssh:\/\/git@/, "https://")
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, "")
      .replace(/\.git$/, "");
  return normal(left) === normal(right);
}
