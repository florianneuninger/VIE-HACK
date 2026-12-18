import type { Agent, ChatItem, Claim, Doc, Harness, Person, Project, Subagent, Task } from "./types.ts";

export interface LiveEmployee {
  id: string;
  name: string;
  handle: string;
}

export interface LiveAgent {
  id: string;
  kind: "claude-code" | "codex" | "grok-build" | "custom";
  /** Display name from setup, e.g. "Aider" for a custom harness. */
  harnessLabel?: string;
  employeeId: string;
  status: "active" | "idle" | "done";
  branch: string | null;
  parentAgentId?: string | null;
}

export interface LiveClaim {
  agentId: string;
  files: string[];
  mode: "warning" | "strict";
  createdAt: string;
  expiresAt: string;
}

export interface LiveTask {
  id: string;
  title: string;
  status: "unclaimed" | "in_progress" | "done";
  claimedByAgentId: string | null;
  needs?: string[];
}

export interface LiveMessage {
  fromAgentId: string;
  toAgentId: string;
  body: string;
  createdAt: string;
}

export interface LiveEvent {
  at: string;
  summary: string;
  agentId: string | null;
}

export interface LiveDelegation {
  parentAgentId: string;
  childAgentId: string;
  status: string;
  task: string;
  title: string | null;
}

export interface LiveBoard {
  now: string;
  project: {
    id: string;
    name: string;
    repoUrl: string;
    defaultBranch: string;
    localPath: string | null;
  };
  agents: LiveAgent[];
  claims: LiveClaim[];
  tasks: LiveTask[];
  messages: LiveMessage[];
  events: LiveEvent[];
  delegations: LiveDelegation[];
}

const HARNESS: Record<Exclude<LiveAgent["kind"], "custom">, Harness> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  "grok-build": "Grok Build",
};

/** Built-ins use their fixed name. A custom harness shows the label it was given in setup. */
export function harnessName(agent: Pick<LiveAgent, "kind" | "harnessLabel">): Harness {
  if (agent.kind === "custom") return agent.harnessLabel?.trim() || "Custom";
  return HARNESS[agent.kind] ?? agent.harnessLabel ?? "Custom";
}

/**
 * The person at this machine. The saved profile when there is one,
 * otherwise Alex when he has an agent, otherwise the first person who does.
 */
export function viewerId(
  employees: LiveEmployee[],
  agents: { employeeId: string }[],
  profileEmployeeId?: string | null,
): string | null {
  if (profileEmployeeId) return profileEmployeeId;
  const present = new Set(agents.map((agent) => agent.employeeId));
  const alex = employees.find((employee) => employee.handle === "Alex-saldo" && present.has(employee.id));
  if (alex) return alex.id;
  return employees.find((employee) => present.has(employee.id))?.id ?? employees[0]?.id ?? null;
}

export function boardToProject(board: LiveBoard, employees: LiveEmployee[], youId: string | null): Project {
  const tasks = board.tasks.map(toTask);
  const people = toPeople(board, employees, youId, tasks);
  return {
    id: board.project.id,
    name: board.project.name,
    path: board.project.localPath ?? board.project.repoUrl,
    now: tasks.find((task) => task.status === "in_progress")?.title ?? "Not set yet",
    next: tasks.find((task) => task.status === "waiting")?.title ?? "Not set yet",
    people,
    tasks,
    docs: docsFrom(board),
    chat: chatFrom(board),
  };
}

function toTask(task: LiveTask): Task {
  return {
    id: task.id,
    title: task.title,
    status: task.status === "unclaimed" ? "waiting" : task.status,
    ownerAgentId: task.claimedByAgentId ?? undefined,
    needs: task.needs ?? [],
  };
}

function toPeople(board: LiveBoard, employees: LiveEmployee[], youId: string | null, tasks: Task[]): Person[] {
  const byEmployee = new Map<string, LiveAgent[]>();
  for (const agent of board.agents) {
    const list = byEmployee.get(agent.employeeId) ?? [];
    list.push(agent);
    byEmployee.set(agent.employeeId, list);
  }
  const known = new Map(employees.map((employee) => [employee.id, employee]));
  for (const employeeId of byEmployee.keys()) {
    if (!known.has(employeeId)) known.set(employeeId, { id: employeeId, name: employeeId, handle: employeeId });
  }
  const people = [...known.values()].map((employee, index) => ({
    id: employee.id,
    name: employee.name,
    short: employee.name.split(" ")[0] || employee.name,
    initials: initials(employee.name),
    avatar: ((index % 4) + 1) as Person["avatar"],
    isYou: employee.id === youId,
    agents: (byEmployee.get(employee.id) ?? []).map((agent) => toAgent(board, agent, tasks)),
  }));
  return people.sort((left, right) => Number(right.isYou) - Number(left.isYou));
}

function toAgent(board: LiveBoard, agent: LiveAgent, tasks: Task[]): Agent {
  const owned = tasks.find((task) => task.ownerAgentId === agent.id && task.status === "in_progress");
  return {
    id: agent.id,
    harness: harnessName(agent),
    label: harnessName(agent),
    status: agent.status === "active" ? "active" : "idle",
    idleLabel: agent.status === "done" ? "Done" : undefined,
    branch: agent.branch ?? "no branch",
    taskId: owned?.id,
    claims: claimsFor(board, agent.id),
    subagents: childrenOf(board, agent.id),
  };
}

function claimsFor(board: LiveBoard, agentId: string): Claim[] {
  const now = Date.parse(board.now);
  const claims: Claim[] = [];
  for (const claim of board.claims) {
    if (claim.agentId !== agentId) continue;
    const expired = Number.isFinite(now) && Date.parse(claim.expiresAt) <= now;
    for (const path of claim.files) {
      claims.push({
        path,
        kind: expired ? "expired" : claim.mode === "strict" ? "lock" : "warning",
        since: formatSince(claim.createdAt),
      });
    }
  }
  return claims;
}

function childrenOf(board: LiveBoard, agentId: string): Subagent[] {
  return board.delegations
    .filter((delegation) => delegation.parentAgentId === agentId)
    .map((delegation) => ({
      name: delegation.title?.trim() || delegation.childAgentId,
      status: delegation.status === "working" ? "running" : "done",
      note: delegation.task,
    }));
}

function docsFrom(board: LiveBoard): Doc[] {
  const paths = new Set<string>(["README.md", "SPEC.md"]);
  for (const claim of board.claims) {
    for (const file of claim.files) {
      if (file.endsWith(".md")) paths.add(file);
    }
  }
  return [...paths].map((path) => ({ path, updatedAt: "", updatedBy: "", body: "" }));
}

function chatFrom(board: LiveBoard): ChatItem[] {
  const items: Array<{ at: string; item: ChatItem }> = [];
  for (const event of board.events) {
    items.push({ at: event.at, item: { type: "system", at: formatSince(event.at), text: event.summary } });
  }
  for (const message of board.messages) {
    items.push({
      at: message.createdAt,
      item: {
        type: "agent",
        at: formatSince(message.createdAt),
        agentId: message.fromAgentId,
        blocks: [{ kind: "text", markdown: message.body }],
      },
    });
  }
  return items.sort((left, right) => left.at.localeCompare(right.at)).map((entry) => entry.item);
}

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

function formatSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
    timeZone: "Europe/Vienna",
  }).format(date);
}
