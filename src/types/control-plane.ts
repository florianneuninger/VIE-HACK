/**
 * Domain model for the Imploa coding-agent control plane.
 * Canonical description: SPEC.md.
 * Visibility is task, status, and files. Never a private prompt.
 */

export const CODING_AGENT_KINDS = ["claude-code", "codex", "grok-build"] as const;
/** The three built-in harnesses, or `custom` for one the person added in setup. */
export type CodingAgentKind = (typeof CODING_AGENT_KINDS)[number] | "custom";

export const AGENT_STATUSES = ["active", "idle", "done"] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

/** `warning` is the default. `strict` is an optional lock. */
export const CLAIM_MODES = ["warning", "strict"] as const;
export type ClaimMode = (typeof CLAIM_MODES)[number];

export const TASK_STATUSES = ["unclaimed", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const ACTIVITY_KINDS = [
  "claim_announced",
  "overlap_warning",
  "task_claimed",
  "task_done",
  "handoff",
  "pr_opened",
  "agent_started",
  "agent_stopped",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface Employee {
  id: string;
  name: string;
  /** GitHub login, without the @. */
  handle: string;
  /** Cursor account `sub` from the signed identity. Display name and email do not grant this. */
  cursorSub?: string | null;
}

export interface CodingAgent {
  id: string;
  kind: CodingAgentKind;
  employeeId: Employee["id"];
  status: AgentStatus;
  projectId: Project["id"] | null;
  /** Isolated branch. Null while the agent is not on a project. */
  branch: string | null;
  /** Set when isolation uses a git worktree in addition to the branch. */
  worktree: string | null;
  /** Harness from setup, e.g. "claude-code" or "custom-aider". Absent on older agents. */
  harnessId?: string;
  /** Display name of that harness, e.g. "Aider". */
  harnessLabel?: string;
}

export interface Project {
  id: string;
  name: string;
  repoUrl: string;
  defaultBranch: string;
}

/**
 * Announced before an edit. Overlap on `warning` is surfaced, not blocked.
 * `strict` is an optional lock. Every claim expires.
 */
export interface FileClaim {
  id: string;
  agentId: CodingAgent["id"];
  projectId: Project["id"];
  branch: string;
  files: string[];
  mode: ClaimMode;
  createdAt: string;
  expiresAt: string;
}

export interface Task {
  id: string;
  projectId: Project["id"];
  title: string;
  status: TaskStatus;
  /** Null while the task is unclaimed. */
  claimedByAgentId: CodingAgent["id"] | null;
}

/** Live feed entry. `summary` describes task, status, and files — never a prompt. */
export interface ActivityEvent {
  id: string;
  at: string;
  kind: ActivityKind;
  projectId: Project["id"];
  agentId: CodingAgent["id"] | null;
  summary: string;
  files: string[];
}

/** Handoff between agents. `summary` never contains a prompt. */
export interface HandoffNote {
  id: string;
  projectId: Project["id"];
  taskId: Task["id"] | null;
  fromAgentId: CodingAgent["id"];
  toAgentId: CodingAgent["id"] | null;
  summary: string;
  files: string[];
  createdAt: string;
}

export interface PullRequestRef {
  number: number;
  title: string;
  branch: string;
  agentId: CodingAgent["id"];
  /** Null until the pull request exists on the remote. */
  url: string | null;
}

/** Two open pull requests touch the same files. A flag, not a merge block. */
export interface PullRequestOverlap {
  id: string;
  projectId: Project["id"];
  pullRequests: [PullRequestRef, PullRequestRef];
  files: string[];
}
