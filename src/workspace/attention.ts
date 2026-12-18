import { allAgents, findAgent, sharedPaths } from "./derive.ts";
import type { ActivityRow, ClaimKind, Harness, Project } from "./types.ts";

export interface ClaimHolder {
  agentId: string;
  label: string;
  person: string;
  isYou: boolean;
  harness: Harness;
  branch: string;
  since: string;
  kind: ClaimKind;
}

export interface FileOverlap {
  path: string;
  you: ClaimHolder;
  others: ClaimHolder[];
}

export interface AgentQuestion {
  id: string;
  at: string;
  agentId: string;
  agentLabel: string;
  text: string;
}

export interface PlanApproval {
  id: string;
  chatIndex: number;
  summary: string;
  note: string;
}

export function claimModeLabel(kind: ClaimKind | "shared"): string {
  if (kind === "lock") return "Strict lock";
  if (kind === "warning") return "Warning";
  if (kind === "expired") return "Expired";
  return "Overlap";
}

export function overlapsForAgent(project: Project, agentId: string | null): FileOverlap[] {
  const you = findAgent(project, agentId ?? undefined);
  if (!you) return [];
  const shared = sharedPaths(project);
  const seen = new Set<string>();
  const overlaps: FileOverlap[] = [];
  for (const claim of you.agent.claims) {
    if (claim.kind === "expired" || !shared.has(claim.path) || seen.has(claim.path)) continue;
    const others = holders(project, claim.path).filter((holder) => holder.agentId !== you.agent.id);
    if (others.length === 0) continue;
    seen.add(claim.path);
    overlaps.push({
      path: claim.path,
      you: holderFrom(you.person.name, you.person.isYou, you.agent, claim.since, claim.kind),
      others,
    });
  }
  return overlaps;
}

export function openQuestions(project: Project): AgentQuestion[] {
  let lastResolution = -1;
  project.chat.forEach((item, index) => {
    if (item.type === "system") lastResolution = index;
  });
  return questionsInChat(project).filter((question) => questionIndex(question.id) > lastResolution);
}

export function questionsInChat(project: Project): AgentQuestion[] {
  const questions: AgentQuestion[] = [];
  project.chat.forEach((item, index) => {
    if (item.type !== "agent") return;
    item.blocks.forEach((block, blockIndex) => {
      if (block.kind !== "conflict") return;
      const found = findAgent(project, item.agentId);
      questions.push({
        id: `question-${index}-${blockIndex}`,
        at: item.at,
        agentId: item.agentId,
        agentLabel: found?.agent.label ?? item.agentId,
        text: block.text,
      });
    });
  });
  return questions;
}

export function pendingApprovals(project: Project): PlanApproval[] {
  const approvals: PlanApproval[] = [];
  project.chat.forEach((item, index) => {
    if (item.type !== "agent") return;
    for (const block of item.blocks) {
      if (block.kind !== "planChange" || block.change.applied) continue;
      approvals.push({
        id: `approval-${index}`,
        chatIndex: index,
        summary: block.change.summary,
        note: block.change.note,
      });
    }
  });
  return approvals;
}

export function isRoutineActivity(icon: ActivityRow["icon"]): boolean {
  return icon === "edit" || icon === "run" || icon === "subagent" || icon === "lock";
}

export function diffStat(meta: string): { added: string; removed: string } | null {
  const match = /\+(\d+)\s*(?:−|-)(\d+)/.exec(meta);
  if (!match) return null;
  return { added: match[1], removed: match[2] };
}

function questionIndex(id: string): number {
  const index = Number(id.split("-")[1]);
  return Number.isFinite(index) ? index : -1;
}

function holders(project: Project, path: string): ClaimHolder[] {
  const found: ClaimHolder[] = [];
  for (const row of allAgents(project)) {
    const claim = row.agent.claims.find((item) => item.path === path && item.kind !== "expired");
    if (!claim) continue;
    found.push(holderFrom(row.person.name, row.person.isYou, row.agent, claim.since, claim.kind));
  }
  return found;
}

function holderFrom(
  person: string,
  isYou: boolean,
  agent: { id: string; label: string; harness: ClaimHolder["harness"]; branch: string },
  since: string,
  kind: ClaimKind,
): ClaimHolder {
  return {
    agentId: agent.id,
    label: agent.label,
    person,
    isYou,
    harness: agent.harness,
    branch: agent.branch,
    since,
    kind,
  };
}
