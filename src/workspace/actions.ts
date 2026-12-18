import { claimModeLabel, overlapsForAgent, type ClaimHolder } from "./attention.ts";
import type { Agent, Project } from "./types.ts";

export type SettleAction = "take" | "leave" | "lock";

export interface ConfirmCopy {
  title: string;
  body: string;
  confirmLabel: string;
}

export interface ActionResult {
  project: Project;
  announcement: string;
}

export function describeSettle(project: Project, agentId: string, path: string, action: SettleAction): ConfirmCopy | null {
  const overlap = overlapsForAgent(project, agentId).find((item) => item.path === path);
  if (!overlap) return null;
  const you = holderPhrase(overlap.you);
  const others = listPhrase(overlap.others);
  const verb = overlap.others.length === 1 ? "is" : "are";
  if (action === "leave") {
    return {
      title: "Leave claim",
      confirmLabel: "Leave claim",
      body: `${you} on ${path} (${modeSince(overlap.you)}) is released. The file stays with ${others}. Other files and tasks are unchanged. The file is not edited.`,
    };
  }
  if (action === "lock") {
    return {
      title: "Strict lock",
      confirmLabel: "Strict lock",
      body: `${path} becomes a strict lock for ${you}. ${others} ${verb} released. A strict lock blocks other agents on this file. This sample stores the lock time only. It does not add an expiry. The file is not edited.`,
    };
  }
  return {
    title: "Take claim",
    confirmLabel: "Take claim",
    body: `${path} stays with ${you}. ${others} ${verb} released. Other files are unchanged. The file is not edited.`,
  };
}

export function settleClaim(project: Project, agentId: string, path: string, action: SettleAction): ActionResult {
  const copy = describeSettle(project, agentId, path, action);
  if (!copy) return { project, announcement: "" };
  const announcement =
    action === "leave"
      ? `Left the claim on ${path}.`
      : action === "lock"
        ? `Set a strict lock on ${path}.`
        : `Took the claim on ${path}.`;
  return {
    announcement: `${announcement} ${copy.body}`,
    project: {
      ...project,
      people: project.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => settleAgent(agent, path, action, agent.id === agentId)),
      })),
      chat: [...project.chat, { type: "system", at: "Just now", text: announcement }],
    },
  };
}

export function describeTakeTask(project: Project, taskId: string, agentId: string): ConfirmCopy | null {
  const task = project.tasks.find((item) => item.id === taskId);
  const agent = findAgentRow(project, agentId);
  if (!task || !agent) return null;
  const nextStatus = task.status === "done" ? "done" : "in progress";
  return {
    title: `Take ${task.id}`,
    confirmLabel: "Take task",
    body: `${task.id} ${task.title} is assigned to ${agentPhrase(agent)} and marked ${nextStatus}. No file claim is created.`,
  };
}

export function takeTask(project: Project, taskId: string, agentId: string): ActionResult {
  const copy = describeTakeTask(project, taskId, agentId);
  if (!copy) return { project, announcement: "" };
  return {
    announcement: copy.body,
    project: {
      ...project,
      tasks: project.tasks.map((task) =>
        task.id === taskId
          ? { ...task, ownerAgentId: agentId, status: task.status === "done" ? "done" : "in_progress" }
          : task,
      ),
      people: project.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => (agent.id === agentId ? { ...agent, taskId, status: "active" } : agent)),
      })),
    },
  };
}

export function describeReleaseTask(project: Project, taskId: string): ConfirmCopy | null {
  const task = project.tasks.find((item) => item.id === taskId);
  if (!task) return null;
  const owner = task.ownerAgentId ? findAgentRow(project, task.ownerAgentId) : undefined;
  const who = owner ? `${agentPhrase(owner)} no longer lists it as its task.` : "It is already unassigned.";
  return {
    title: `Release ${task.id}`,
    confirmLabel: "Release task",
    body: `${task.id} ${task.title} is unassigned and marked waiting. ${who} File claims stay where they are.`,
  };
}

export function releaseTask(project: Project, taskId: string): ActionResult {
  const copy = describeReleaseTask(project, taskId);
  if (!copy) return { project, announcement: "" };
  return {
    announcement: copy.body,
    project: {
      ...project,
      tasks: project.tasks.map((task) =>
        task.id === taskId ? { ...task, ownerAgentId: undefined, status: "waiting" } : task,
      ),
      people: project.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => (agent.taskId === taskId ? { ...agent, taskId: undefined } : agent)),
      })),
    },
  };
}

export function describeHandoff(project: Project, taskId: string, agentId: string): ConfirmCopy | null {
  const task = project.tasks.find((item) => item.id === taskId);
  const next = findAgentRow(project, agentId);
  if (!task || !next) return null;
  const current = task.ownerAgentId ? findAgentRow(project, task.ownerAgentId) : undefined;
  const from = current ? `${agentPhrase(current)} no longer lists it as its task.` : "It was unassigned.";
  return {
    title: `Handoff ${task.id}`,
    confirmLabel: "Handoff",
    body: `${task.id} ${task.title} moves to ${agentPhrase(next)}, which is marked active on this task. ${from} File claims are not moved.`,
  };
}

export function handoffTask(project: Project, taskId: string, agentId: string): ActionResult {
  const copy = describeHandoff(project, taskId, agentId);
  if (!copy) return { project, announcement: "" };
  return {
    announcement: copy.body,
    project: {
      ...project,
      tasks: project.tasks.map((task) => (task.id === taskId ? { ...task, ownerAgentId: agentId } : task)),
      people: project.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => {
          if (agent.id === agentId) return { ...agent, taskId, status: "active" as const };
          if (agent.taskId === taskId) return { ...agent, taskId: undefined };
          return agent;
        }),
      })),
    },
  };
}

function settleAgent(agent: Agent, path: string, action: SettleAction, isActor: boolean): Agent {
  if (isActor && action === "leave") {
    return { ...agent, claims: agent.claims.filter((claim) => claim.path !== path) };
  }
  if (!isActor && action !== "leave") {
    return { ...agent, claims: agent.claims.filter((claim) => claim.path !== path) };
  }
  if (isActor && action === "lock") {
    const rest = agent.claims.filter((claim) => claim.path !== path);
    return { ...agent, claims: [...rest, { path, kind: "lock", since: "Just now" }] };
  }
  return agent;
}

function findAgentRow(project: Project, agentId: string) {
  for (const person of project.people) {
    const agent = person.agents.find((item) => item.id === agentId);
    if (agent) return { person, agent };
  }
  return undefined;
}

function holderPhrase(holder: ClaimHolder): string {
  const who = holder.isYou ? `your ${holder.label}` : `${holder.person}’s ${holder.label}`;
  return `${who} (${holder.person}, branch ${holder.branch})`;
}

function agentPhrase(row: { person: { name: string; isYou: boolean }; agent: Agent }): string {
  const who = row.person.isYou ? `your ${row.agent.label}` : `${row.person.name}’s ${row.agent.label}`;
  return `${who} (${row.person.name}, branch ${row.agent.branch})`;
}

function modeSince(holder: ClaimHolder): string {
  return `${claimModeLabel(holder.kind).toLowerCase()} since ${holder.since}`;
}

function listPhrase(holders: ClaimHolder[]): string {
  return holders.map((holder) => `${holderPhrase(holder)}, ${modeSince(holder)}`).join("; ");
}
