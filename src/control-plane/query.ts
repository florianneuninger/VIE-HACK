import { claimPathsEqual, isExpired, overlappingFiles } from "@/src/lib/claims";
import type { FileClaim } from "@/src/types/control-plane";
import type { ConflictView, PlaneState, PlaneTask, PlanView } from "./types";
import { needsMet, projectById } from "./reduce";

export function planView(tasks: PlaneTask[]): PlanView {
  const done = tasks.filter((task) => task.status === "done");
  const current = tasks.filter((task) => task.status === "in_progress");
  const waiting = tasks.filter((task) => task.status === "unclaimed");
  const next = waiting.filter((task) => needsMet(tasks, task));
  const later = waiting.filter((task) => !needsMet(tasks, task));
  return { current, next, later, done };
}

function holdersFor(claims: FileClaim[], file: string): ConflictView["holders"] {
  const byAgent = new Map<string, ConflictView["holders"][number]>();
  for (const claim of claims) {
    if (!claim.files.some((item) => claimPathsEqual(item, file))) continue;
    const existing = byAgent.get(claim.agentId);
    if (!existing || claim.mode === "strict") {
      byAgent.set(claim.agentId, { agentId: claim.agentId, mode: claim.mode, expiresAt: claim.expiresAt });
    }
  }
  return [...byAgent.values()];
}

export function listConflicts(state: PlaneState, projectId: string, now: string): ConflictView[] {
  projectById(state, projectId);
  const active = state.claims.filter((claim) => claim.projectId === projectId && !isExpired(claim, now));
  const overlap = overlappingFiles(active, now);
  return [...overlap].sort().map((path) => {
    const holders = holdersFor(active, path);
    return { path, holders, blocked: holders.some((holder) => holder.mode === "strict") };
  });
}

export function projectBoard(state: PlaneState, projectId: string, now: string) {
  const project = projectById(state, projectId);
  const agents = state.agents.filter((agent) => agent.projectId === projectId);
  const tasks = state.tasks.filter((task) => task.projectId === projectId);
  return {
    now,
    project,
    agents,
    claims: state.claims.filter((claim) => claim.projectId === projectId),
    conflicts: listConflicts(state, projectId, now),
    plan: planView(tasks),
    tasks,
    delegations: state.delegations.filter((item) => item.projectId === projectId),
    messages: state.messages.filter((item) => item.projectId === projectId),
    events: state.events.filter((item) => item.projectId === projectId),
    handoffs: state.handoffs.filter((item) => item.projectId === projectId),
    pullRequestOverlaps: state.pullRequestOverlaps.filter((item) => item.projectId === projectId),
  };
}

export function projectList(state: PlaneState) {
  return state.projects.map((project) => {
    const agents = state.agents.filter((agent) => agent.projectId === project.id);
    const employees = state.employees.filter((employee) =>
      agents.some((agent) => agent.employeeId === employee.id),
    );
    return {
      ...project,
      activeAgentCount: agents.filter((agent) => agent.status === "active").length,
      people: employees.map((employee) => ({
        id: employee.id,
        name: employee.name,
        handle: employee.handle,
        agentCount: agents.filter((agent) => agent.employeeId === employee.id).length,
      })),
    };
  });
}

export function messagesFor(state: PlaneState, projectId: string, agentId: string, since?: string) {
  return state.messages.filter((message) => {
    if (message.projectId !== projectId) return false;
    if (message.fromAgentId !== agentId && message.toAgentId !== agentId) return false;
    if (since && message.createdAt <= since) return false;
    return true;
  });
}
