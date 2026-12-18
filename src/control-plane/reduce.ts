import { claimPathsEqual, isExpired, overlappingFiles } from "@/src/lib/claims";
import type { ActivityEvent, ActivityKind, FileClaim } from "@/src/types/control-plane";
import { ControlPlaneError } from "./errors";
import {
  DEFAULT_CLAIM_TTL_MS,
  type AgentMessage,
  type ConflictAction,
  type Delegation,
  type PlaneAgent,
  type PlaneState,
  type PlaneTask,
  type PullRequestRef,
} from "./types";

export interface Step<T> {
  state: PlaneState;
  result: T;
}

function must<T>(value: T | undefined, code: string, message: string): T {
  if (value === undefined) throw new ControlPlaneError(code, message);
  return value;
}

export function agentById(state: PlaneState, agentId: string): PlaneAgent {
  return must(
    state.agents.find((agent) => agent.id === agentId),
    "unknown_agent",
    `Unknown agent ${agentId}.`,
  );
}

export function projectById(state: PlaneState, projectId: string) {
  return must(
    state.projects.find((project) => project.id === projectId),
    "unknown_project",
    `Unknown project ${projectId}.`,
  );
}

function taskById(state: PlaneState, taskId: string): PlaneTask {
  return must(
    state.tasks.find((task) => task.id === taskId),
    "unknown_task",
    `Unknown task ${taskId}.`,
  );
}

export function cleanRelative(file: string): string {
  const normalized = file.replaceAll("\\", "/").replace(/^\.\//, "");
  const parts = normalized.split("/").filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === ".." || part === ".")) {
    throw new ControlPlaneError("invalid_path", `Invalid file path: ${file}`);
  }
  if (normalized.startsWith("/")) {
    throw new ControlPlaneError("invalid_path", `Invalid file path: ${file}`);
  }
  return parts.join("/");
}

function expiresAt(now: string, ttlMs = DEFAULT_CLAIM_TTL_MS): string {
  return new Date(Date.parse(now) + ttlMs).toISOString();
}

function activeClaims(state: PlaneState, projectId: string, now: string): FileClaim[] {
  return state.claims.filter((claim) => claim.projectId === projectId && !isExpired(claim, now));
}

function pushEvent(
  state: PlaneState,
  event: ActivityEvent,
): PlaneState {
  return { ...state, events: [event, ...state.events].slice(0, 300) };
}

function event(
  id: string,
  now: string,
  kind: ActivityKind,
  projectId: string,
  agentId: string | null,
  summary: string,
  files: string[],
): ActivityEvent {
  return { id, at: now, kind, projectId, agentId, summary, files };
}

function replaceClaims(state: PlaneState, claims: FileClaim[]): PlaneState {
  return { ...state, claims };
}

function holdsFile(files: readonly string[], file: string): boolean {
  return files.some((item) => claimPathsEqual(item, file));
}

function dropFile(claims: FileClaim[], claimId: string, file: string): FileClaim[] {
  return claims.flatMap((claim) => {
    if (claim.id !== claimId || !holdsFile(claim.files, file)) return [claim];
    const files = claim.files.filter((item) => !claimPathsEqual(item, file));
    if (files.length === 0) return [];
    return [{ ...claim, files }];
  });
}

function holdersOf(claims: FileClaim[], file: string, agentId?: string): FileClaim[] {
  return claims.filter(
    (claim) => holdsFile(claim.files, file) && (agentId === undefined || claim.agentId === agentId),
  );
}

function assertOnProject(agent: PlaneAgent, projectId: string): void {
  if (agent.projectId !== projectId) {
    throw new ControlPlaneError("wrong_project", `${agent.id} is not on ${projectId}.`);
  }
  if (agent.branch === null) {
    throw new ControlPlaneError("no_branch", `${agent.id} has no branch.`);
  }
}

function assertNotDefaultBranch(state: PlaneState, agent: PlaneAgent): void {
  if (agent.projectId === null || agent.branch === null) return;
  const project = projectById(state, agent.projectId);
  if (agent.branch === project.defaultBranch) {
    throw new ControlPlaneError(
      "default_branch",
      `${agent.id} is on ${project.defaultBranch}. Agents work on their own branch.`,
    );
  }
}

export function announceClaim(
  state: PlaneState,
  input: { agentId: string; projectId: string; files: string[]; now: string; claimId: string; eventId: string },
): Step<{ claimId: string | null; files: string[]; blocked: string[] }> {
  const agent = agentById(state, input.agentId);
  assertOnProject(agent, input.projectId);
  assertNotDefaultBranch(state, agent);
  const files = [...new Set(input.files.map(cleanRelative))];
  if (files.length === 0) throw new ControlPlaneError("empty_claim", "Name at least one file.");

  const active = activeClaims(state, input.projectId, input.now);
  const blocked: string[] = [];
  const accepted: string[] = [];
  const already: string[] = [];
  for (const file of files) {
    const own = active.some((claim) => claim.agentId === agent.id && holdsFile(claim.files, file));
    if (own) {
      already.push(file);
      continue;
    }
    const lockedByOther = active.some(
      (claim) => claim.mode === "strict" && claim.agentId !== agent.id && holdsFile(claim.files, file),
    );
    if (lockedByOther) blocked.push(file);
    else accepted.push(file);
  }
  if (accepted.length === 0 && already.length === 0) {
    throw new ControlPlaneError("locked", `${blocked.join(", ")} is locked by another agent.`);
  }

  let claims = state.claims.map((claim) => {
    if (claim.agentId !== agent.id || isExpired(claim, input.now)) return claim;
    if (!claim.files.some((file) => already.includes(file) || accepted.includes(file))) return claim;
    return { ...claim, expiresAt: expiresAt(input.now) };
  });
  const mine = active.find(
    (claim) => claim.agentId === agent.id && claim.mode === "warning" && claim.branch === agent.branch,
  );
  let claimId: string | null = mine?.id ?? active.find((claim) => claim.agentId === agent.id)?.id ?? null;
  if (accepted.length > 0 && mine) {
    claimId = mine.id;
    const merged = [...new Set([...mine.files, ...accepted])];
    claims = claims.map((claim) =>
      claim.id === mine.id ? { ...claim, files: merged, expiresAt: expiresAt(input.now) } : claim,
    );
  } else if (accepted.length > 0) {
    claimId = input.claimId;
    const created: FileClaim = {
      id: claimId,
      agentId: agent.id,
      projectId: input.projectId,
      branch: agent.branch as string,
      files: accepted,
      mode: "warning",
      createdAt: input.now,
      expiresAt: expiresAt(input.now),
    };
    claims = [...claims, created];
  }

  let next = replaceClaims(state, claims);
  if (accepted.length > 0) {
    next = pushEvent(
      next,
      event(
        input.eventId,
        input.now,
        "claim_announced",
        input.projectId,
        agent.id,
        `${agent.kind} announced ${accepted.length} file${accepted.length === 1 ? "" : "s"} on ${agent.branch}.`,
        accepted,
      ),
    );
    const overlap = [
      ...overlappingFiles(
        next.claims.filter((claim) => claim.projectId === input.projectId),
        input.now,
      ),
    ].filter((file) => accepted.some((item) => claimPathsEqual(item, file)));
    if (overlap.length > 0) {
      next = pushEvent(
        next,
        event(
          `${input.eventId}_overlap`,
          input.now,
          "overlap_warning",
          input.projectId,
          agent.id,
          `Overlap on ${overlap.join(", ")}. Warning, not a block.`,
          overlap,
        ),
      );
    }
  }
  return { state: next, result: { claimId, files: [...already, ...accepted], blocked } };
}

export function resolveConflict(
  state: PlaneState,
  input: {
    agentId: string;
    projectId: string;
    path: string;
    action: ConflictAction;
    now: string;
    claimId: string;
    eventId: string;
  },
): Step<{ path: string; action: ConflictAction }> {
  const agent = agentById(state, input.agentId);
  assertOnProject(agent, input.projectId);
  assertNotDefaultBranch(state, agent);
  const file = cleanRelative(input.path);
  const active = activeClaims(state, input.projectId, input.now);
  const mine = holdersOf(active, file, agent.id);
  const others = active.filter((claim) => claim.agentId !== agent.id && holdsFile(claim.files, file));
  const lockedByOther = others.some((claim) => claim.mode === "strict");

  if (input.action === "leave") {
    if (mine.length === 0) throw new ControlPlaneError("no_claim", `${agent.id} does not hold ${file}.`);
    let claims = state.claims;
    for (const claim of mine) claims = dropFile(claims, claim.id, file);
    const next = pushEvent(
      replaceClaims(state, claims),
      event(input.eventId, input.now, "handoff", input.projectId, agent.id, `${agent.id} left ${file}.`, [file]),
    );
    return { state: next, result: { path: file, action: "leave" } };
  }

  if (lockedByOther) {
    throw new ControlPlaneError("locked", `${file} is locked by another agent.`);
  }
  if (mine.length === 0 && others.length === 0) {
    throw new ControlPlaneError("no_conflict", `Nobody holds ${file}.`);
  }

  let claims = state.claims;
  for (const claim of others) claims = dropFile(claims, claim.id, file);

  if (input.action === "lock") {
    claims = claims.flatMap((claim) => {
      if (!mine.some((item) => item.id === claim.id)) return [claim];
      if (claim.files.length === 1) {
        return [{ ...claim, mode: "strict" as const, expiresAt: expiresAt(input.now) }];
      }
      return [{ ...claim, files: claim.files.filter((item) => item !== file) }];
    });
    const stillHolds = claims.some(
      (claim) =>
        claim.agentId === agent.id && claim.mode === "strict" && holdsFile(claim.files, file) && !isExpired(claim, input.now),
    );
    if (!stillHolds) {
      claims = [
        ...claims,
        {
          id: input.claimId,
          agentId: agent.id,
          projectId: input.projectId,
          branch: agent.branch as string,
          files: [file],
          mode: "strict",
          createdAt: input.now,
          expiresAt: expiresAt(input.now),
        },
      ];
    }
  } else if (mine.length === 0) {
    claims = [
      ...claims,
      {
        id: input.claimId,
        agentId: agent.id,
        projectId: input.projectId,
        branch: agent.branch as string,
        files: [file],
        mode: "warning",
        createdAt: input.now,
        expiresAt: expiresAt(input.now),
      },
    ];
  }

  const summary =
    input.action === "lock" ? `${agent.id} locked ${file}.` : `${agent.id} took ${file}.`;
  const next = pushEvent(
    replaceClaims(state, claims),
    event(input.eventId, input.now, input.action === "lock" ? "claim_announced" : "handoff", input.projectId, agent.id, summary, [file]),
  );
  return { state: next, result: { path: file, action: input.action } };
}

function needsMet(tasks: PlaneTask[], task: PlaneTask): boolean {
  return task.needs.every((id) => tasks.find((item) => item.id === id)?.status === "done");
}

function taskCycle(tasks: PlaneTask[], taskId: string): boolean {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visiting = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    const task = byId.get(id);
    if (!task) return false;
    visiting.add(id);
    for (const need of task.needs) {
      if (visit(need)) return true;
    }
    visiting.delete(id);
    return false;
  };
  return visit(taskId);
}

export function updatePlan(
  state: PlaneState,
  input: {
    agentId: string;
    projectId: string;
    action: "add" | "claim" | "release" | "hand" | "done" | "edit";
    now: string;
    taskId: string;
    eventId: string;
    handoffId: string;
    title?: string;
    needs?: string[];
    toAgentId?: string;
  },
): Step<{ task: PlaneTask }> {
  const agent = agentById(state, input.agentId);
  assertOnProject(agent, input.projectId);
  const projectTasks = state.tasks.filter((task) => task.projectId === input.projectId);

  if (input.action === "add") {
    const title = input.title?.trim() ?? "";
    if (title.length === 0) throw new ControlPlaneError("invalid", "A task needs a title.");
    const needs = input.needs ?? [];
    for (const id of needs) {
      if (!projectTasks.some((task) => task.id === id)) {
        throw new ControlPlaneError("unknown_task", `Unknown dependency ${id}.`);
      }
    }
    const task: PlaneTask = {
      id: input.taskId,
      projectId: input.projectId,
      title,
      status: "unclaimed",
      claimedByAgentId: null,
      needs,
    };
    if (taskCycle([...state.tasks, task], task.id)) {
      throw new ControlPlaneError("cycle", "That dependency loops.");
    }
    const next = pushEvent(
      { ...state, tasks: [...state.tasks, task] },
      event(input.eventId, input.now, "task_claimed", input.projectId, agent.id, `Plan added “${title}”.`, []),
    );
    return { state: next, result: { task } };
  }

  const task = taskById(state, input.taskId);
  if (task.projectId !== input.projectId) {
    throw new ControlPlaneError("wrong_project", `${task.id} is not on ${input.projectId}.`);
  }

  if (input.action === "edit") {
    if (task.claimedByAgentId !== null && task.claimedByAgentId !== agent.id) {
      throw new ControlPlaneError("not_owner", `${agent.id} does not hold ${task.id}.`);
    }
    const title = input.title?.trim() || task.title;
    const needs = input.needs ?? task.needs;
    for (const id of needs) {
      if (id === task.id || !state.tasks.some((item) => item.id === id && item.projectId === input.projectId)) {
        throw new ControlPlaneError("unknown_task", `Unknown dependency ${id}.`);
      }
    }
    const updated: PlaneTask = { ...task, title, needs };
    const tasks = state.tasks.map((item) => (item.id === task.id ? updated : item));
    if (taskCycle(tasks, task.id)) throw new ControlPlaneError("cycle", "That dependency loops.");
    return { state: { ...state, tasks }, result: { task: updated } };
  }

  if (input.action === "claim") {
    if (task.status === "done") throw new ControlPlaneError("task_done", `${task.id} is already done.`);
    if (task.claimedByAgentId !== null && task.claimedByAgentId !== agent.id) {
      throw new ControlPlaneError("task_taken", `${task.id} is held by ${task.claimedByAgentId}.`);
    }
    const updated: PlaneTask = { ...task, status: "in_progress", claimedByAgentId: agent.id };
    const next = pushEvent(
      { ...state, tasks: state.tasks.map((item) => (item.id === task.id ? updated : item)) },
      event(input.eventId, input.now, "task_claimed", input.projectId, agent.id, `${agent.id} took “${task.title}”.`, []),
    );
    return { state: next, result: { task: updated } };
  }

  if (task.claimedByAgentId !== agent.id && input.action !== "hand") {
    throw new ControlPlaneError("not_owner", `${agent.id} does not hold ${task.id}.`);
  }

  if (input.action === "release") {
    const updated: PlaneTask = { ...task, status: "unclaimed", claimedByAgentId: null };
    const next = pushEvent(
      { ...state, tasks: state.tasks.map((item) => (item.id === task.id ? updated : item)) },
      event(input.eventId, input.now, "handoff", input.projectId, agent.id, `${agent.id} released “${task.title}”.`, []),
    );
    return { state: next, result: { task: updated } };
  }

  if (input.action === "done") {
    const updated: PlaneTask = { ...task, status: "done", claimedByAgentId: agent.id };
    const next = pushEvent(
      { ...state, tasks: state.tasks.map((item) => (item.id === task.id ? updated : item)) },
      event(input.eventId, input.now, "task_done", input.projectId, agent.id, `${agent.id} finished “${task.title}”.`, []),
    );
    return { state: next, result: { task: updated } };
  }

  const toAgentId = input.toAgentId ?? "";
  const recipient = agentById(state, toAgentId);
  assertOnProject(recipient, input.projectId);
  if (task.status === "done") throw new ControlPlaneError("task_done", `${task.id} is already done.`);
  if (task.claimedByAgentId !== null && task.claimedByAgentId !== agent.id) {
    throw new ControlPlaneError("not_owner", `${agent.id} does not hold ${task.id}.`);
  }
  const updated: PlaneTask = { ...task, status: "in_progress", claimedByAgentId: recipient.id };
  const handoff = {
    id: input.handoffId,
    projectId: input.projectId,
    taskId: task.id,
    fromAgentId: agent.id,
    toAgentId: recipient.id,
    summary: task.title,
    files: [] as string[],
    createdAt: input.now,
  };
  const next = pushEvent(
    {
      ...state,
      tasks: state.tasks.map((item) => (item.id === task.id ? updated : item)),
      handoffs: [handoff, ...state.handoffs],
    },
    event(
      input.eventId,
      input.now,
      "handoff",
      input.projectId,
      agent.id,
      `${agent.id} handed “${task.title}” to ${recipient.id}.`,
      [],
    ),
  );
  return { state: next, result: { task: updated } };
}

export function addAgent(
  state: PlaneState,
  agent: PlaneAgent,
): Step<{ agent: PlaneAgent }> {
  if (state.agents.some((item) => item.id === agent.id)) {
    throw new ControlPlaneError("duplicate_agent", `${agent.id} already exists.`);
  }
  if (!state.employees.some((employee) => employee.id === agent.employeeId)) {
    throw new ControlPlaneError("unknown_employee", `Unknown employee ${agent.employeeId}.`);
  }
  if (agent.projectId !== null) {
    const project = projectById(state, agent.projectId);
    if (agent.branch === null || agent.branch === project.defaultBranch) {
      throw new ControlPlaneError(
        "default_branch",
        `Refusing to put ${agent.id} on ${project.defaultBranch}.`,
      );
    }
  }
  return { state: { ...state, agents: [...state.agents, agent] }, result: { agent } };
}

export function attachCheckout(
  state: PlaneState,
  input: { projectId: string; localPath: string },
): Step<{ projectId: string; localPath: string }> {
  projectById(state, input.projectId);
  return {
    state: {
      ...state,
      projects: state.projects.map((project) =>
        project.id === input.projectId ? { ...project, localPath: input.localPath } : project,
      ),
    },
    result: { projectId: input.projectId, localPath: input.localPath },
  };
}

const MAX_DELEGATION_DEPTH = 3;
const MAX_WORKING_DELEGATIONS = 20;

function delegationDepth(state: PlaneState, agentId: string): number {
  let depth = 0;
  let currentId: string | null = agentId;
  const seen = new Set<string>();
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const current = state.agents.find((agent) => agent.id === currentId);
    if (!current?.parentAgentId) break;
    depth += 1;
    currentId = current.parentAgentId;
  }
  return depth;
}

export function expireAgentClaims(state: PlaneState, agentId: string, now: string): PlaneState {
  return {
    ...state,
    claims: state.claims.map((claim) =>
      claim.agentId === agentId && !isExpired(claim, now) ? { ...claim, expiresAt: now } : claim,
    ),
  };
}

export function recordDelegation(
  state: PlaneState,
  input: {
    delegation: Delegation;
    child: PlaneAgent;
    eventId: string;
  },
): Step<{ delegation: Delegation; created: boolean }> {
  const parent = agentById(state, input.delegation.parentAgentId);
  assertOnProject(parent, input.delegation.projectId);
  if (input.delegation.clientRequestId) {
    const existing = state.delegations.find(
      (item) =>
        item.parentAgentId === parent.id && item.clientRequestId === input.delegation.clientRequestId,
    );
    if (existing) return { state, result: { delegation: existing, created: false } };
  }
  if (delegationDepth(state, parent.id) >= MAX_DELEGATION_DEPTH) {
    throw new ControlPlaneError("too_deep", "This agent cannot start another child.");
  }
  const working = state.delegations.filter(
    (item) => item.projectId === input.delegation.projectId && item.status === "working",
  ).length;
  if (working >= MAX_WORKING_DELEGATIONS) {
    throw new ControlPlaneError("too_many_agents", "Too many agents are already working on this project.");
  }
  const withChild = addAgent(state, input.child).state;
  const next = pushEvent(
    { ...withChild, delegations: [input.delegation, ...withChild.delegations] },
    event(
      input.eventId,
      input.delegation.createdAt,
      "handoff",
      input.delegation.projectId,
      parent.id,
      `${parent.id} delegated to ${input.child.id} on ${input.delegation.branch}.`,
      [],
    ),
  );
  return { state: next, result: { delegation: input.delegation, created: true } };
}

export function noteLaunch(
  state: PlaneState,
  input: {
    delegationId: string;
    pid: number | null;
    processStartTicks: string | null;
    launchDetail: string;
  },
): PlaneState {
  return {
    ...state,
    delegations: state.delegations.map((item) =>
      item.id === input.delegationId
        ? { ...item, pid: input.pid, processStartTicks: input.processStartTicks, launchDetail: input.launchDetail }
        : item,
    ),
  };
}

export function attachWorktree(
  state: PlaneState,
  input: { delegationId: string; childAgentId: string; branch: string; worktree: string },
): PlaneState {
  return {
    ...state,
    delegations: state.delegations.map((item) =>
      item.id === input.delegationId ? { ...item, branch: input.branch, worktree: input.worktree } : item,
    ),
    agents: state.agents.map((agent) =>
      agent.id === input.childAgentId ? { ...agent, branch: input.branch, worktree: input.worktree } : agent,
    ),
  };
}

export function failDelegation(
  state: PlaneState,
  input: { delegationId: string; now: string; launchDetail: string },
): Step<{ delegation: Delegation }> {
  const delegation = must(
    state.delegations.find((item) => item.id === input.delegationId),
    "unknown_delegation",
    `Unknown delegation ${input.delegationId}.`,
  );
  if (delegation.status !== "working") return { state, result: { delegation } };
  const updated: Delegation = {
    ...delegation,
    status: "failed",
    launchDetail: input.launchDetail,
    finishedAt: input.now,
  };
  const next = expireAgentClaims(
    {
      ...state,
      delegations: state.delegations.map((item) => (item.id === updated.id ? updated : item)),
      agents: state.agents.map((agent) =>
        agent.id === delegation.childAgentId ? { ...agent, status: "idle" } : agent,
      ),
    },
    delegation.childAgentId,
    input.now,
  );
  return { state: next, result: { delegation: updated } };
}

export function completeDelegation(
  state: PlaneState,
  input: { delegationId: string; agentId: string; summary: string; now: string; eventId: string },
): Step<{ delegation: Delegation }> {
  const delegation = must(
    state.delegations.find((item) => item.id === input.delegationId),
    "unknown_delegation",
    `Unknown delegation ${input.delegationId}.`,
  );
  if (delegation.childAgentId !== input.agentId) {
    throw new ControlPlaneError("not_child", "Only the child agent can finish this delegation.");
  }
  if (delegation.status === "done") return { state, result: { delegation } };
  if (delegation.status !== "working") {
    throw new ControlPlaneError("not_working", `Delegation ${delegation.id} is ${delegation.status}.`);
  }
  const summary = input.summary.trim();
  if (summary.length === 0) throw new ControlPlaneError("invalid", "A finished delegation needs a summary.");
  const updated: Delegation = { ...delegation, status: "done", summary, finishedAt: input.now };
  const next = pushEvent(
    expireAgentClaims(
      {
        ...state,
        delegations: state.delegations.map((item) => (item.id === updated.id ? updated : item)),
        agents: state.agents.map((agent) =>
          agent.id === delegation.childAgentId ? { ...agent, status: "done" } : agent,
        ),
      },
      delegation.childAgentId,
      input.now,
    ),
    event(input.eventId, input.now, "task_done", delegation.projectId, input.agentId, summary, []),
  );
  return { state: next, result: { delegation: updated } };
}

function cancelTree(state: PlaneState, delegationId: string, now: string): PlaneState {
  const delegation = state.delegations.find((item) => item.id === delegationId);
  if (!delegation || delegation.status !== "working") return state;
  let next: PlaneState = expireAgentClaims(
    {
      ...state,
      delegations: state.delegations.map((item) =>
        item.id === delegationId ? { ...item, status: "cancelled", finishedAt: now } : item,
      ),
      agents: state.agents.map((agent) =>
        agent.id === delegation.childAgentId && agent.status === "active" ? { ...agent, status: "idle" } : agent,
      ),
    },
    delegation.childAgentId,
    now,
  );
  for (const child of state.delegations) {
    if (child.parentAgentId === delegation.childAgentId && child.status === "working") {
      next = cancelTree(next, child.id, now);
    }
  }
  return next;
}

export function cancelDelegation(
  state: PlaneState,
  input: { delegationId: string; agentId: string; now: string; eventId: string },
): Step<{ delegation: Delegation; stops: AgentStop[] }> {
  const delegation = must(
    state.delegations.find((item) => item.id === input.delegationId),
    "unknown_delegation",
    `Unknown delegation ${input.delegationId}.`,
  );
  if (delegation.parentAgentId !== input.agentId) {
    throw new ControlPlaneError("not_parent", "Only the parent agent can cancel this delegation.");
  }
  const stops = workingStops(state, delegation.id);
  if (delegation.status !== "working") return { state, result: { delegation, stops } };
  const next = pushEvent(
    cancelTree(state, delegation.id, input.now),
    event(
      input.eventId,
      input.now,
      "handoff",
      delegation.projectId,
      input.agentId,
      `${input.agentId} cancelled ${delegation.id}.`,
      [],
    ),
  );
  const updated = must(
    next.delegations.find((item) => item.id === delegation.id),
    "unknown_delegation",
    `Unknown delegation ${delegation.id}.`,
  );
  return { state: next, result: { delegation: updated, stops } };
}

export interface AgentStop {
  pid: number | null;
  processStartTicks: string | null;
  worktree: string;
  branch: string;
}

function workingStops(state: PlaneState, delegationId: string): AgentStop[] {
  const delegation = state.delegations.find((item) => item.id === delegationId);
  if (!delegation || delegation.status !== "working") return [];
  const own = [
    {
      pid: delegation.pid,
      processStartTicks: delegation.processStartTicks ?? null,
      worktree: delegation.worktree,
      branch: delegation.branch,
    },
  ];
  const nested = state.delegations
    .filter((item) => item.parentAgentId === delegation.childAgentId && item.status === "working")
    .flatMap((item) => workingStops(state, item.id));
  return [...own, ...nested];
}

export function sendMessage(
  state: PlaneState,
  input: {
    message: AgentMessage;
    eventId: string;
  },
): Step<{ message: AgentMessage }> {
  const from = agentById(state, input.message.fromAgentId);
  const to = agentById(state, input.message.toAgentId);
  if (from.projectId === null || from.projectId !== to.projectId || from.projectId !== input.message.projectId) {
    throw new ControlPlaneError("wrong_project", "Both agents have to be on the same project.");
  }
  if (input.message.body.trim().length === 0) throw new ControlPlaneError("invalid", "A message needs a body.");
  const message: AgentMessage = {
    ...input.message,
    body: input.message.body.trim(),
    files: input.message.files.map(cleanRelative),
  };
  const next = pushEvent(
    { ...state, messages: [message, ...state.messages] },
    event(
      input.eventId,
      message.createdAt,
      "handoff",
      message.projectId,
      from.id,
      `${from.id} messaged ${to.id}.`,
      message.files,
    ),
  );
  return { state: next, result: { message } };
}

export function flagPullRequestOverlap(
  state: PlaneState,
  input: {
    id: string;
    projectId: string;
    pullRequests: [PullRequestRef, PullRequestRef];
    files: string[];
    now: string;
    eventId: string;
  },
): Step<{ id: string; files: string[] }> {
  projectById(state, input.projectId);
  const files = [...new Set(input.files.map(cleanRelative))];
  if (files.length === 0) {
    return { state, result: { id: input.id, files: [] } };
  }
  for (const pullRequest of input.pullRequests) agentById(state, pullRequest.agentId);
  const overlap = {
    id: input.id,
    projectId: input.projectId,
    pullRequests: input.pullRequests,
    files,
  };
  const without = state.pullRequestOverlaps.filter((item) => item.id !== input.id);
  const next = pushEvent(
    { ...state, pullRequestOverlaps: [overlap, ...without] },
    event(
      input.eventId,
      input.now,
      "pr_opened",
      input.projectId,
      null,
      `PR #${input.pullRequests[0].number} and PR #${input.pullRequests[1].number} overlap in ${files.join(", ")}.`,
      files,
    ),
  );
  return { state: next, result: { id: input.id, files } };
}

export function readyTasks(tasks: PlaneTask[]): PlaneTask[] {
  return tasks.filter((task) => task.status === "unclaimed" && needsMet(tasks, task));
}

export { needsMet };
