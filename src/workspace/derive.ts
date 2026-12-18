import type { Agent, ClaimKind, Person, Project, Task, TaskStatus } from "./types.ts";

export function allAgents(project: Project): { person: Person; agent: Agent }[] {
  return project.people.flatMap((person) => person.agents.map((agent) => ({ person, agent })));
}

export function findAgent(project: Project, id: string | undefined) {
  if (!id) return undefined;
  return allAgents(project).find((row) => row.agent.id === id);
}

export function sharedPaths(project: Project): Set<string> {
  const counts = new Map<string, number>();
  for (const { agent } of allAgents(project)) {
    if (agent.status === "idle" && agent.claims.every((claim) => claim.kind === "expired")) continue;
    const seen = new Set<string>();
    for (const claim of agent.claims) {
      if (claim.kind === "expired" || seen.has(claim.path)) continue;
      seen.add(claim.path);
      counts.set(claim.path, (counts.get(claim.path) ?? 0) + 1);
    }
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([path]) => path));
}

export function claimBadge(path: string, kind: ClaimKind, shared: Set<string>) {
  if (kind !== "expired" && shared.has(path)) return "shared" as const;
  return kind;
}

export function stageOf(task: Task, byId: Map<string, Task>, memo = new Map<string, number>()): number {
  const cached = memo.get(task.id);
  if (cached) return cached;
  memo.set(task.id, 1);
  if (task.needs.length === 0) return 1;
  const next = 1 + Math.max(...task.needs.map((id) => {
    const need = byId.get(id);
    return need ? stageOf(need, byId, memo) : 1;
  }));
  memo.set(task.id, next);
  return next;
}

export interface Stage {
  index: number;
  tasks: Task[];
  state: "done" | "running" | "waiting";
  label: string;
}

export function stages(tasks: Task[]): Stage[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const groups = new Map<number, Task[]>();
  for (const task of tasks) {
    const index = stageOf(task, byId);
    groups.set(index, [...(groups.get(index) ?? []), task]);
  }
  const ordered = [...groups.entries()].sort((a, b) => a[0] - b[0]);
  return ordered.map(([index, group], position) => {
    const state = stageState(group);
    const previous = position > 0 ? stageState(ordered[position - 1][1]) : "done";
    return { index, tasks: group, state, label: stageLabel(index, state, group, previous) };
  });
}

function stageState(tasks: Task[]): Stage["state"] {
  if (tasks.every((task) => task.status === "done")) return "done";
  if (tasks.some((task) => task.status === "in_progress")) return "running";
  return "waiting";
}

function stageLabel(index: number, state: Stage["state"], tasks: Task[], previous: Stage["state"]): string {
  if (state === "done") return `Stage ${index} · Done`;
  if (state === "running") {
    const count = tasks.filter((task) => task.status === "in_progress").length;
    return `Stage ${index} · ${count} running in parallel`;
  }
  if (previous === "waiting") return `Stage ${index} · Waiting on stage ${index - 1}`;
  return `Stage ${index} · ${tasks.length} waiting · can run in parallel`;
}

export function openTaskCount(tasks: Task[]): { open: number; done: number } {
  const done = tasks.filter((task) => task.status === "done").length;
  return { open: tasks.length - done, done };
}

export function statusWord(status: TaskStatus): string {
  if (status === "done") return "Done";
  if (status === "in_progress") return "In progress";
  return "Waiting";
}
