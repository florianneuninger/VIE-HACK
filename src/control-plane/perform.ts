import path from "node:path";
import { ControlPlaneError } from "./errors";
import { launchHarness, writeMcpConfig } from "./harness";
import { createId } from "./ids";
import { defaultDataPath } from "./paths";
import { messagesFor, planView, projectBoard, projectList } from "./query";
import {
  addAgent,
  agentById,
  announceClaim,
  attachCheckout,
  attachWorktree,
  cancelDelegation,
  completeDelegation,
  failDelegation,
  flagPullRequestOverlap,
  noteLaunch,
  projectById,
  recordDelegation,
  resolveConflict,
  sendMessage,
  updatePlan,
} from "./reduce";
import { stopAgentProcess } from "./processes";
import { readControlPlane, updateState } from "./store";
import type {
  CodingAgentKind,
  ConflictAction,
  Delegation,
  DelegationRole,
  LaunchResult,
  PlaneAgent,
  PlaneState,
  PlanAction,
  PullRequestRef,
} from "./types";
import { CODING_AGENT_KINDS } from "@/src/types/control-plane";
import { DELEGATION_ROLES, PLAN_ACTIONS, CONFLICT_ACTIONS } from "./types";
import { claimPathsEqual } from "@/src/lib/claims";
import { agentBranch, assertGitRepo, changedFiles, createAgentWorktree, removeAgentWorktree } from "@/src/git/worktree";
import { readMarkdown, writeMarkdown } from "@/src/git/markdown";
import { worktreesRootFor } from "./paths";
import { defaultSetupPorts, performSetup, SETUP_OPS, type SetupPorts } from "./setup";

export interface DispatchContext {
  dataPath: string;
  agentId: string | null;
  projectId: string | null;
  now: string;
  worktreesRoot: string | null;
}

export interface Ports {
  createWorktree: typeof createAgentWorktree;
  removeWorktree: typeof removeAgentWorktree;
  changedFiles: typeof changedFiles;
  launch: typeof launchHarness;
  writeMcpConfig: typeof writeMcpConfig;
  assertGitRepo: typeof assertGitRepo;
  readMarkdown: typeof readMarkdown;
  writeMarkdown: typeof writeMarkdown;
}

const defaultPorts: Ports = {
  createWorktree: createAgentWorktree,
  removeWorktree: removeAgentWorktree,
  changedFiles,
  launch: launchHarness,
  writeMcpConfig,
  assertGitRepo,
  readMarkdown,
  writeMarkdown,
};

export function contextFromEnv(now = new Date().toISOString()): DispatchContext {
  return {
    dataPath: defaultDataPath(),
    agentId: process.env.VIE_AGENT_ID ?? null,
    projectId: process.env.VIE_PROJECT_ID ?? null,
    now,
    worktreesRoot: process.env.VIE_WORKTREES_ROOT ?? null,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ControlPlaneError("invalid", "Expected an object.");
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ControlPlaneError("invalid", `${field} is required.`);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ControlPlaneError("invalid", "Expected a string.");
  return value.trim();
}

function asStrings(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ControlPlaneError("invalid", `${field} must be a list of strings.`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new ControlPlaneError("invalid", `${field} must be one of ${allowed.join(", ")}.`);
  }
  return value as T;
}

function boundField(
  bodyValue: string | undefined,
  boundValue: string | null,
  field: string,
): string {
  if (boundValue) {
    if (bodyValue && bodyValue !== boundValue) {
      throw new ControlPlaneError("wrong_agent", `This process is bound to a different ${field}.`);
    }
    return boundValue;
  }
  return bodyValue ?? missing(field);
}

function fieldAgent(body: Record<string, unknown>, ctx: DispatchContext): string {
  return boundField(optionalString(body.agentId), ctx.agentId, "agent");
}

function fieldProject(body: Record<string, unknown>, ctx: DispatchContext): string {
  return boundField(optionalString(body.projectId), ctx.projectId, "project");
}

function missing(field: string): never {
  throw new ControlPlaneError("invalid", `${field} is required.`);
}

function pullRequest(value: unknown): PullRequestRef {
  const record = asRecord(value);
  const url = optionalString(record.url) ?? null;
  return {
    number: typeof record.number === "number" ? record.number : Number(asString(record.number, "number")),
    title: asString(record.title, "title"),
    branch: asString(record.branch, "branch"),
    agentId: asString(record.agentId, "agentId"),
    url,
  };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function delegationView(delegation: Delegation, waitTimedOut = false) {
  return {
    taskId: delegation.id,
    childAgentId: delegation.childAgentId,
    branch: delegation.branch,
    worktree: delegation.worktree,
    status: delegation.status,
    summary: delegation.summary,
    launchDetail: delegation.launchDetail,
    role: delegation.role,
    task: delegation.task,
    waitTimedOut,
  };
}

export async function perform(
  ctx: DispatchContext,
  raw: unknown,
  ports: Ports = defaultPorts,
  setupPorts: SetupPorts = defaultSetupPorts,
): Promise<unknown> {
  const body = asRecord(raw);
  const op = asString(body.op, "op");

  if (SETUP_OPS.has(op)) return performSetup(ctx, op, body, ports, setupPorts);

  if (op === "snapshot") {
    const state = await readControlPlane(ctx.dataPath, ctx.now);
    const projectId = optionalString(body.projectId) ?? ctx.projectId ?? undefined;
    if (!projectId) return { now: ctx.now, projects: projectList(state) };
    return projectBoard(state, projectId, ctx.now);
  }

  if (op === "attach_checkout") {
    if (ctx.agentId) {
      throw new ControlPlaneError("forbidden", "An agent does not attach the checkout.");
    }
    const projectId = fieldProject(body, ctx);
    const localPath = path.resolve(asString(body.localPath, "localPath"));
    await ports.assertGitRepo(localPath);
    return updateState(ctx.dataPath, ctx.now, (state) => attachCheckout(state, { projectId, localPath }));
  }

  if (op === "register_agent") {
    if (ctx.agentId) {
      throw new ControlPlaneError("forbidden", "An agent starts children with delegate_task.");
    }
    return registerAgent(ctx, body, ports);
  }
  if (op === "delegate_task") return delegateTask(ctx, body, ports);
  if (op === "task_status") return taskStatus(ctx, body);
  if (op === "task_cancel") return taskCancel(ctx, body, ports);
  if (op === "task_complete") return taskComplete(ctx, body);
  if (op === "message_agent") return messageAgent(ctx, body);
  if (op === "read_messages") return readMessages(ctx, body);
  if (op === "read_plan") return readPlan(ctx, body);
  if (op === "update_plan") return changePlan(ctx, body);
  if (op === "announce_claim") return claimFiles(ctx, body);
  if (op === "resolve_conflict") return settle(ctx, body);
  if (op === "list_conflicts") return conflicts(ctx, body);
  if (op === "flag_pr_overlap") return flagOverlap(ctx, body, ports);
  if (op === "read_markdown") return readDoc(ctx, body, ports);
  if (op === "write_markdown") return writeDoc(ctx, body, ports);

  throw new ControlPlaneError("unknown_op", `Unknown op ${op}.`);
}

async function registerAgent(ctx: DispatchContext, body: Record<string, unknown>, ports: Ports) {
  const projectId = fieldProject(body, ctx);
  const employeeId = asString(body.employeeId, "employeeId");
  const kind = oneOf<CodingAgentKind>(body.kind, CODING_AGENT_KINDS, "kind");
  const task = optionalString(body.task);
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const project = projectById(state, projectId);
  if (!state.employees.some((employee) => employee.id === employeeId)) {
    throw new ControlPlaneError("unknown_employee", `Unknown employee ${employeeId}.`);
  }
  if (project.localPath === null) {
    throw new ControlPlaneError("checkout_required", "Attach a local checkout before starting an agent.");
  }
  const agentId = createId("agt");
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
    employeeId,
    status: task ? "active" : "idle",
    projectId,
    branch: created.branch,
    worktree: created.worktreePath,
    parentAgentId: null,
  };
  try {
    await updateState(ctx.dataPath, ctx.now, (current) => addAgent(current, agent));
  } catch (error) {
    await ports.removeWorktree(project.localPath, created.worktreePath, created.branch).catch(() => undefined);
    throw error;
  }
  const mcpConfigPath = await ports.writeMcpConfig({
    agentId,
    projectId,
    dataPath: ctx.dataPath,
  });
  let launch: LaunchResult | null = null;
  if (task) {
    launch = await ports.launch({
      kind,
      cwd: created.worktreePath,
      task,
      role: "general",
      mcpConfigPath,
      agentId,
      projectId,
      dataPath: ctx.dataPath,
    });
  }
  return { agent, mcpConfigPath, launch };
}

async function delegateTask(ctx: DispatchContext, body: Record<string, unknown>, ports: Ports) {
  const parentAgentId = fieldAgent(body, ctx);
  const task = asString(body.task, "task");
  const role = oneOf<DelegationRole>(body.role ?? "implementation", DELEGATION_ROLES, "role");
  const title = optionalString(body.title) ?? null;
  const clientRequestId = optionalString(body.clientRequestId) ?? null;
  const mode = oneOf(body.mode ?? "async", ["async", "wait"] as const, "mode");
  const timeoutMs = Math.min(typeof body.timeoutMs === "number" ? body.timeoutMs : 30_000, 45_000);
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const parent = agentById(state, parentAgentId);
  if (parent.projectId === null) throw new ControlPlaneError("wrong_project", `${parent.id} is not on a project.`);
  const project = projectById(state, parent.projectId);
  if (project.localPath === null) {
    throw new ControlPlaneError("checkout_required", "Attach a local checkout before delegating.");
  }
  const kind = oneOf<CodingAgentKind>(body.kind ?? parent.kind, CODING_AGENT_KINDS, "kind");
  const childAgentId = createId("agt");
  const delegationId = createId("dlg");
  const branch = agentBranch(kind, childAgentId);
  const child: PlaneAgent = {
    id: childAgentId,
    kind,
    employeeId: parent.employeeId,
    status: "active",
    projectId: project.id,
    branch,
    worktree: null,
    parentAgentId: parent.id,
  };
  const delegation: Delegation = {
    id: delegationId,
    projectId: project.id,
    parentAgentId: parent.id,
    childAgentId,
    task,
    title,
    role,
    status: "working",
    summary: null,
    branch,
    worktree: "",
    clientRequestId,
    pid: null,
    processStartTicks: null,
    launchDetail: null,
    createdAt: ctx.now,
    finishedAt: null,
  };
  const reserved = await updateState(ctx.dataPath, ctx.now, (current) =>
    recordDelegation(current, { delegation, child, eventId: createId("evt") }),
  );
  if (!reserved.created) return delegationView(reserved.delegation);
  const repoPath = project.localPath;
  let created: { branch: string; worktreePath: string };
  try {
    created = await ports.createWorktree({
      repoPath,
      agentId: childAgentId,
      kind,
      baseBranch: project.defaultBranch,
      worktreesRoot: worktreesRootFor(project.id, ctx.worktreesRoot),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The worktree could not be created.";
    await updateState(ctx.dataPath, ctx.now, (current) =>
      failDelegation(current, { delegationId, now: ctx.now, launchDetail: detail }),
    );
    throw error;
  }
  await updateState(ctx.dataPath, ctx.now, (current) => ({
    state: attachWorktree(current, {
      delegationId,
      childAgentId,
      branch: created.branch,
      worktree: created.worktreePath,
    }),
    result: undefined,
  }));
  const mcpConfigPath = await ports.writeMcpConfig({
    agentId: childAgentId,
    projectId: project.id,
    dataPath: ctx.dataPath,
  });
  const launch = await ports.launch({
    kind,
    cwd: created.worktreePath,
    task,
    role,
    mcpConfigPath,
    agentId: childAgentId,
    projectId: project.id,
    dataPath: ctx.dataPath,
  });
  if (!launch.started) {
    await ports.removeWorktree(repoPath, created.worktreePath, created.branch).catch(() => undefined);
    const failed = await updateState(ctx.dataPath, ctx.now, (current) =>
      failDelegation(current, { delegationId, now: ctx.now, launchDetail: launch.detail }),
    );
    return { ...delegationView(failed.delegation), mcpConfigPath };
  }
  await updateState(ctx.dataPath, ctx.now, (current) => ({
    state: noteLaunch(current, {
      delegationId,
      pid: launch.pid,
      processStartTicks: launch.processStartTicks ?? null,
      launchDetail: launch.detail,
    }),
    result: undefined,
  }));
  let current: Delegation = {
    ...delegation,
    branch: created.branch,
    worktree: created.worktreePath,
    pid: launch.pid,
    processStartTicks: launch.processStartTicks ?? null,
    launchDetail: launch.detail,
  };
  let waitTimedOut = false;
  if (mode === "wait") {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const latest = await readControlPlane(ctx.dataPath, ctx.now);
      const found = latest.delegations.find((item) => item.id === delegationId);
      if (found && found.status !== "working") {
        current = found;
        break;
      }
      await sleep(200);
    }
    if (current.status === "working") waitTimedOut = true;
  }
  return { ...delegationView(current, waitTimedOut), mcpConfigPath };
}

async function taskStatus(ctx: DispatchContext, body: Record<string, unknown>) {
  const agentId = fieldAgent(body, ctx);
  const taskId = asString(body.taskId, "taskId");
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const delegation = findDelegation(state, taskId);
  if (delegation.parentAgentId !== agentId && delegation.childAgentId !== agentId) {
    throw new ControlPlaneError("not_parent", "Only the parent or the child can read this delegation.");
  }
  return delegationView(delegation);
}

async function taskCancel(ctx: DispatchContext, body: Record<string, unknown>, ports: Ports) {
  const agentId = fieldAgent(body, ctx);
  const taskId = asString(body.taskId, "taskId");
  const step = await updateState(ctx.dataPath, ctx.now, (state) =>
    cancelDelegation(state, { delegationId: taskId, agentId, now: ctx.now, eventId: createId("evt") }),
  );
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const project = state.projects.find((item) => item.id === step.delegation.projectId);
  for (const stop of step.stops) {
    const stopped = stopAgentProcess(stop.pid, stop.processStartTicks);
    if (stopped && project?.localPath && stop.worktree) {
      await ports.removeWorktree(project.localPath, stop.worktree).catch(() => undefined);
    }
  }
  return delegationView(step.delegation);
}

async function taskComplete(ctx: DispatchContext, body: Record<string, unknown>) {
  const agentId = fieldAgent(body, ctx);
  const taskId = asString(body.taskId, "taskId");
  const summary = asString(body.summary, "summary");
  const step = await updateState(ctx.dataPath, ctx.now, (state) =>
    completeDelegation(state, {
      delegationId: taskId,
      agentId,
      summary,
      now: ctx.now,
      eventId: createId("evt"),
    }),
  );
  return delegationView(step.delegation);
}

async function messageAgent(ctx: DispatchContext, body: Record<string, unknown>) {
  const fromAgentId = fieldAgent(body, ctx);
  const toAgentId = asString(body.toAgentId, "toAgentId");
  const text = asString(body.body ?? body.task, "body");
  const files = body.files === undefined ? [] : asStrings(body.files, "files");
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const from = agentById(state, fromAgentId);
  if (from.projectId === null) throw new ControlPlaneError("wrong_project", `${from.id} is not on a project.`);
  const step = await updateState(ctx.dataPath, ctx.now, (current) =>
    sendMessage(current, {
      eventId: createId("evt"),
      message: {
        id: createId("msg"),
        projectId: from.projectId as string,
        fromAgentId,
        toAgentId,
        body: text,
        files,
        createdAt: ctx.now,
      },
    }),
  );
  return step.message;
}

async function readMessages(ctx: DispatchContext, body: Record<string, unknown>) {
  const agentId = fieldAgent(body, ctx);
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const agent = agentById(state, agentId);
  const projectId = optionalString(body.projectId) ?? agent.projectId ?? missing("projectId");
  return { messages: messagesFor(state, projectId, agentId, optionalString(body.since)) };
}

async function readPlan(ctx: DispatchContext, body: Record<string, unknown>) {
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const projectId = fieldProject(body, ctx);
  const board = projectBoard(state, projectId, ctx.now);
  return {
    projectId,
    plan: board.plan,
    agents: board.agents.map((agent) => ({
      id: agent.id,
      kind: agent.kind,
      status: agent.status,
      branch: agent.branch,
      worktree: agent.worktree,
      parentAgentId: agent.parentAgentId,
      employeeId: agent.employeeId,
    })),
  };
}

async function changePlan(ctx: DispatchContext, body: Record<string, unknown>) {
  const agentId = fieldAgent(body, ctx);
  const projectId = fieldProject(body, ctx);
  const action = oneOf<PlanAction>(body.action, PLAN_ACTIONS, "action");
  const step = await updateState(ctx.dataPath, ctx.now, (state) =>
    updatePlan(state, {
      agentId,
      projectId,
      action,
      now: ctx.now,
      taskId: optionalString(body.taskId) ?? createId("tsk"),
      eventId: createId("evt"),
      handoffId: createId("hnd"),
      title: optionalString(body.title),
      needs: body.needs === undefined ? undefined : asStrings(body.needs, "needs"),
      toAgentId: optionalString(body.toAgentId),
    }),
  );
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const tasks = state.tasks.filter((task) => task.projectId === projectId);
  return { task: step.task, plan: planView(tasks) };
}

async function claimFiles(ctx: DispatchContext, body: Record<string, unknown>) {
  const agentId = fieldAgent(body, ctx);
  const projectId = fieldProject(body, ctx);
  return updateState(ctx.dataPath, ctx.now, (state) =>
    announceClaim(state, {
      agentId,
      projectId,
      files: asStrings(body.files, "files"),
      now: ctx.now,
      claimId: createId("clm"),
      eventId: createId("evt"),
    }),
  );
}

async function settle(ctx: DispatchContext, body: Record<string, unknown>) {
  const agentId = fieldAgent(body, ctx);
  const projectId = fieldProject(body, ctx);
  const action = oneOf<ConflictAction>(body.action, CONFLICT_ACTIONS, "action");
  return updateState(ctx.dataPath, ctx.now, (state) =>
    resolveConflict(state, {
      agentId,
      projectId,
      path: asString(body.path, "path"),
      action,
      now: ctx.now,
      claimId: createId("clm"),
      eventId: createId("evt"),
    }),
  );
}

async function conflicts(ctx: DispatchContext, body: Record<string, unknown>) {
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const projectId = fieldProject(body, ctx);
  return { conflicts: projectBoard(state, projectId, ctx.now).conflicts };
}

async function flagOverlap(ctx: DispatchContext, body: Record<string, unknown>, ports: Ports) {
  const projectId = fieldProject(body, ctx);
  const left = pullRequest(body.left);
  const right = pullRequest(body.right);
  let files = body.files === undefined ? null : asStrings(body.files, "files");
  if (files === null) {
    const state = await readControlPlane(ctx.dataPath, ctx.now);
    const project = projectById(state, projectId);
    if (project.localPath === null) {
      throw new ControlPlaneError("checkout_required", "Attach a checkout to compare pull requests.");
    }
    const [leftFiles, rightFiles] = await Promise.all([
      ports.changedFiles(project.localPath, project.defaultBranch, left.branch),
      ports.changedFiles(project.localPath, project.defaultBranch, right.branch),
    ]);
    files = leftFiles.filter((file) => rightFiles.some((other) => claimPathsEqual(file, other)));
  }
  return updateState(ctx.dataPath, ctx.now, (state) =>
    flagPullRequestOverlap(state, {
      id: optionalString(body.id) ?? createId("pro"),
      projectId,
      pullRequests: [left, right],
      files,
      now: ctx.now,
      eventId: createId("evt"),
    }),
  );
}

async function readDoc(ctx: DispatchContext, body: Record<string, unknown>, ports: Ports) {
  const relativePath = asString(body.path, "path");
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const agentId = optionalString(body.agentId) ?? ctx.agentId;
  if (agentId) {
    const agent = agentById(state, agentId);
    if (agent.worktree === null) throw new ControlPlaneError("no_worktree", `${agent.id} has no worktree.`);
    const bodyText = await ports.readMarkdown(agent.worktree, relativePath);
    return { path: relativePath, body: bodyText, root: "worktree" };
  }
  const projectId = fieldProject(body, ctx);
  const project = projectById(state, projectId);
  if (project.localPath === null) throw new ControlPlaneError("checkout_required", "Attach a local checkout first.");
  const bodyText = await ports.readMarkdown(project.localPath, relativePath);
  return { path: relativePath, body: bodyText, root: "checkout" };
}

async function writeDoc(ctx: DispatchContext, body: Record<string, unknown>, ports: Ports) {
  const agentId = fieldAgent(body, ctx);
  const relativePath = asString(body.path, "path");
  if (typeof body.body !== "string") throw new ControlPlaneError("invalid", "body is required.");
  const markdown = body.body;
  const state = await readControlPlane(ctx.dataPath, ctx.now);
  const agent = agentById(state, agentId);
  if (agent.projectId === null || agent.worktree === null) {
    throw new ControlPlaneError("no_worktree", `${agent.id} has no worktree.`);
  }
  const claimed = await updateState(ctx.dataPath, ctx.now, (current) =>
    announceClaim(current, {
      agentId,
      projectId: agent.projectId as string,
      files: [relativePath],
      now: ctx.now,
      claimId: createId("clm"),
      eventId: createId("evt"),
    }),
  );
  await ports.writeMarkdown(agent.worktree, relativePath, markdown);
  return { path: relativePath, ...claimed };
}

function findDelegation(state: PlaneState, taskId: string): Delegation {
  const delegation = state.delegations.find((item) => item.id === taskId);
  if (!delegation) throw new ControlPlaneError("unknown_delegation", `Unknown delegation ${taskId}.`);
  return delegation;
}
