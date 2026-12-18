import type {
  ActivityEvent,
  CodingAgent,
  CodingAgentKind,
  Employee,
  FileClaim,
  HandoffNote,
  Project,
  PullRequestOverlap,
  PullRequestRef,
  Task,
} from "@/src/types/control-plane";

export const DELEGATION_ROLES = [
  "implementation",
  "research",
  "review",
  "design",
  "test",
  "general",
] as const;
export type DelegationRole = (typeof DELEGATION_ROLES)[number];

export const DELEGATION_STATUSES = ["working", "done", "failed", "cancelled"] as const;
export type DelegationStatus = (typeof DELEGATION_STATUSES)[number];

export const PLAN_ACTIONS = ["add", "claim", "release", "hand", "done", "edit"] as const;
export type PlanAction = (typeof PLAN_ACTIONS)[number];

export const CONFLICT_ACTIONS = ["take", "leave", "lock"] as const;
export type ConflictAction = (typeof CONFLICT_ACTIONS)[number];

/** Four hours. A claim stops counting as overlap after this. */
export const DEFAULT_CLAIM_TTL_MS = 4 * 60 * 60 * 1000;

export interface PlaneProject extends Project {
  /** Local git checkout. Null until someone attaches one. Agents never edit this folder. */
  localPath: string | null;
}

export interface PlaneAgent extends CodingAgent {
  parentAgentId: string | null;
}

export interface PlaneTask extends Task {
  needs: string[];
}

/**
 * A child agent and the only text it was given.
 * Parent history is not copied onto the delegation.
 */
export interface Delegation {
  id: string;
  projectId: string;
  parentAgentId: string;
  childAgentId: string;
  task: string;
  title: string | null;
  role: DelegationRole;
  status: DelegationStatus;
  summary: string | null;
  branch: string;
  worktree: string;
  clientRequestId: string | null;
  pid: number | null;
  /** Start identity from /proc or `ps -o lstart=`, so a reused pid is not signalled. */
  processStartTicks: string | null;
  launchDetail: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** A message from one agent to another. The body is the whole message. */
export interface AgentMessage {
  id: string;
  projectId: string;
  fromAgentId: string;
  toAgentId: string;
  body: string;
  files: string[];
  createdAt: string;
}

export interface PlaneState {
  employees: Employee[];
  projects: PlaneProject[];
  agents: PlaneAgent[];
  claims: FileClaim[];
  tasks: PlaneTask[];
  events: ActivityEvent[];
  handoffs: HandoffNote[];
  pullRequestOverlaps: PullRequestOverlap[];
  delegations: Delegation[];
  messages: AgentMessage[];
}

export interface ConflictHolder {
  agentId: string;
  mode: FileClaim["mode"];
  expiresAt: string;
}

export interface ConflictView {
  path: string;
  blocked: boolean;
  holders: ConflictHolder[];
}

export interface PlanView {
  current: PlaneTask[];
  next: PlaneTask[];
  later: PlaneTask[];
  done: PlaneTask[];
}

export interface LaunchResult {
  started: boolean;
  detail: string;
  pid: number | null;
  processStartTicks?: string | null;
}

export interface WorktreeCreated {
  branch: string;
  worktreePath: string;
}

export type { CodingAgentKind, PullRequestRef };
