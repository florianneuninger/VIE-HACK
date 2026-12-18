export type ThemeName = "light" | "dark";
/** The three built-ins, or the label of a harness added in setup. */
export type Harness = "Claude Code" | "Codex" | "Grok Build" | (string & {});
export type AgentStatus = "active" | "idle";
export type ClaimKind = "lock" | "warning" | "expired";
export type TaskStatus = "done" | "in_progress" | "waiting";

export interface Subagent {
  name: string;
  status: "running" | "done";
  note: string;
}

export interface Claim {
  path: string;
  kind: ClaimKind;
  since: string;
  viaSubagent?: string;
}

export interface Agent {
  id: string;
  harness: Harness;
  label: string;
  status: AgentStatus;
  idleLabel?: string;
  branch: string;
  taskId?: string;
  claims: Claim[];
  subagents: Subagent[];
}

export interface Person {
  id: string;
  name: string;
  short: string;
  initials: string;
  avatar: 1 | 2 | 3 | 4;
  isYou: boolean;
  agents: Agent[];
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  ownerAgentId?: string;
  needs: string[];
}

export interface Doc {
  path: string;
  updatedAt: string;
  updatedBy: string;
  body: string;
}

export interface ActivityRow {
  icon: "lock" | "subagent" | "edit" | "run";
  text: string;
  meta: string;
}

export interface PlanChange {
  summary: string;
  removed: Task[];
  added: Task[];
  note: string;
  applied: boolean;
}

export type ChatItem =
  | { type: "user"; at: string; text: string; attachedTaskId?: string }
  | { type: "agent"; at: string; agentId: string; blocks: AgentBlock[] }
  | { type: "system"; at: string; text: string };

export type AgentBlock =
  | { kind: "text"; markdown: string }
  | { kind: "activity"; rows: ActivityRow[] }
  | { kind: "conflict"; text: string }
  | { kind: "planChange"; change: PlanChange };

export interface Project {
  id: string;
  name: string;
  path: string;
  now: string;
  next: string;
  people: Person[];
  tasks: Task[];
  docs: Doc[];
  chat: ChatItem[];
}
