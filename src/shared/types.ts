/**
 * The words this product uses, in one place.
 *
 *   Person    someone with an account on this server
 *   Computer  a machine that runs agents: the server itself, or one a person connected
 *   Project   one repository
 *   Task      something to get done. Shown as one card on the board
 *   Agent     a coding agent working on one task, on its own branch
 *   Ask       a question only a human can answer. Stops the agent until someone does
 */

export type Role = "owner" | "admin" | "member" | "viewer";
export const ROLES: readonly Role[] = ["owner", "admin", "member", "viewer"];

export interface Person {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  github: string | null;
  createdAt: string;
  lastSeen: string | null;
  online: boolean;
}

export interface ModelChoice {
  id: string;
  label: string;
  /** How hard it can think, from little to much. Missing when there is no choice. */
  efforts?: string[];
}

/** What not every agent program can do. */
export type Ability =
  /** Shows a plan first, and waits until someone approves it. */
  | "plan"
  /** Answers a question on the side, while it works. */
  | "aside"
  /** Says how full its memory is, and how much of a subscription is used. */
  | "gauge"
  /** Sums up a long conversation, to make room. */
  | "compact";

/** A coding agent program found on a computer: Claude Code, Codex, Antigravity… */
export interface Harness {
  id: string;
  label: string;
  available: boolean;
  version: string | null;
  /** null: could not be determined without starting it. */
  signedIn: boolean | null;
  /** What to do when it is missing or signed out. A shell command when `hintIsCommand`. */
  hint: string | null;
  models: ModelChoice[];
  can?: Ability[];
  custom?: boolean;
}

export interface Computer {
  id: string;
  name: string;
  ownerId: string | null;
  isServer: boolean;
  /** Teammates may start agents on it. */
  shared: boolean;
  platform: string | null;
  /** It runs another version than the server hands out: the command, or the desktop app. */
  update: "command" | "app" | null;
  online: boolean;
  lastSeen: string | null;
  harnesses: Harness[];
  /** Git is missing there, and nothing works without it. */
  noGit: boolean;
}

export type CheckoutState = "ready" | "preparing" | "failed";

export interface Checkout {
  computerId: string;
  path: string | null;
  state: CheckoutState;
  detail: string | null;
}

export interface Project {
  id: string;
  slug: string;
  name: string;
  /** Where a computer clones it from. Null for a folder that lives on one computer only. */
  remote: string | null;
  /** "owner/repo" when the remote is on GitHub. */
  github: string | null;
  defaultBranch: string;
  /** Standing notes every agent on this project reads first. */
  guide: string;
  /** Runs once in each new working copy, e.g. "npm install". */
  setup: string;
  /** Starts it, to try out what an agent did, e.g. "npm run dev". Empty while nobody has said. */
  run: string;
  createdAt: string;
  createdBy: string | null;
  checkouts: Checkout[];
}

/** How much an agent may do before it has to ask. */
export type Leash = "short" | "normal" | "off";

export const LEASHES: readonly { id: Leash; label: string; help: string }[] = [
  { id: "short", label: "Ask me first", help: "It asks before every edit and every command." },
  { id: "normal", label: "Edit freely", help: "It edits its own copy of the project and asks before anything riskier." },
  { id: "off", label: "Don't ask", help: "It runs anything it wants. Only for computers you would trust it with." },
];

export type AgentState =
  | "starting"
  | "working"
  /** Waiting on an answer. `ask` is set. */
  | "asking"
  /** Finished its turn. Someone should look at the result. */
  | "ready"
  | "failed"
  | "stopped"
  /** Merged or closed. The working copy is gone. */
  | "done";

export const LIVE_STATES: readonly AgentState[] = ["starting", "working", "asking"];

export interface AskOption {
  id: string;
  label: string;
  help?: string;
  tone?: "yes" | "no";
}

export interface AskQuestion {
  id: string;
  question: string;
  header?: string;
  options: AskOption[];
  multi?: boolean;
}

export interface Ask {
  id: string;
  kind: "permission" | "question" | "plan";
  /** "Run a command", "Edit a file", or the question itself. */
  title: string;
  /** The command, path or patch in question. For `plan`: the plan, in markdown. */
  detail: string | null;
  /** For `permission` and `plan`. */
  options: AskOption[];
  /** For `question`. */
  questions: AskQuestion[];
  at: string;
  /** The agent ended its turn to wait for this. The answer reaches it as a new message. */
  later?: boolean;
}

export interface Answer {
  /** For `permission` and `plan`: the chosen option. */
  option?: string;
  /** With a refusal: what to do instead. For `plan`: what should be different. */
  note?: string;
  /** For `plan`, when someone changed it by hand before saying yes: how it reads now. */
  plan?: string;
  /** For `question`: question id to the chosen labels or free text. */
  answers?: Record<string, string[]>;
}

export interface ChangeCount {
  files: number;
  added: number;
  removed: number;
}

/** The project, started from an agent's copy to see whether its work is any good. */
export interface Trial {
  state: "running" | "ended";
  /** Where to open it, once that is known. Only on the agent's computer. */
  url: string | null;
  /** The end of what it has printed. */
  output: string;
  /** When it ended. */
  code?: number;
}

export interface PullRequest {
  number: number;
  url: string;
  state: "open" | "merged" | "closed";
  checks: "pending" | "passing" | "failing" | null;
  /** The checks that failed, by name. */
  failed?: string[];
  /** The agent has done more since the last push. */
  behind?: boolean;
  /** GitHub cannot bring it together with the main branch. */
  clash?: boolean;
}

export interface Agent {
  id: string;
  /** A short given name, e.g. "Wren", so people can talk about it. */
  name: string;
  projectId: string;
  taskId: string;
  computerId: string;
  ownerId: string;
  /** The agent that started this one, if any. */
  parentId: string | null;
  harness: string;
  model: string | null;
  /** How hard it thinks. Null: whatever is usual for the program. */
  effort: string | null;
  leash: Leash;
  /** It only looks around, and shows a plan before it changes anything. */
  planning: boolean;
  state: AgentState;
  /** What it is doing this moment, in a few words. */
  doing: string | null;
  /** Its computer is not connected right now, so nobody knows what it is doing. */
  away: boolean;
  ask: Ask | null;
  branch: string | null;
  changes: ChangeCount;
  pr: PullRequest | null;
  /** For those who may read the conversation. */
  trial: Trial | null;
  /** The team may read the conversation. Off: only the owner. */
  open: boolean;
  /** Something happened since its owner last looked. */
  unseen: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A picture or a file that goes along with a message or a task. */
export interface Attachment {
  id: string;
  name: string;
  /** "image/png" and so on for a picture that can be shown. */
  type: string;
  size: number;
}

/** What a person wrote next to the code an agent changed. */
export interface CodeComment {
  path: string;
  /** "line 14", "lines 3 to 5", or empty when the whole file is meant. */
  where: string;
  /** What stood there. */
  code: string;
  text: string;
}

export interface Task {
  id: string;
  /** Per project: #1, #2… */
  number: number;
  projectId: string;
  title: string;
  notes: string;
  files: Attachment[];
  done: boolean;
  /** Task ids that have to be done first. */
  needs: string[];
  /** The agent on it now, or the last one. */
  agentId: string | null;
  assigneeId: string | null;
  issue: { number: number; url: string } | null;
  position: number;
  createdBy: string | null;
  createdAt: string;
  doneAt: string | null;
}

/** One file that more than one agent is changing. */
export interface Overlap {
  projectId: string;
  path: string;
  agentIds: string[];
}

/** One file reserved for one agent. Others are refused when they try to edit it. */
export interface Lock {
  projectId: string;
  path: string;
  agentId: string;
}

export interface Activity {
  id: string;
  at: string;
  projectId: string | null;
  personId: string | null;
  agentId: string | null;
  text: string;
}

export type ItemKind = "person" | "agent" | "step" | "ask" | "note" | "plan";
export type StepKind = "edit" | "run" | "read" | "search" | "web" | "board" | "other";

/** One entry in the conversation with an agent. */
export interface Item {
  id: string;
  agentId: string;
  at: string;
  kind: ItemKind;
  /** person, agent, note: the text (markdown). */
  text?: string;
  /** person: who wrote it. */
  by?: string;
  /** person: what came with it. */
  files?: Attachment[];
  comments?: CodeComment[];
  /** person, note: waits until the current turn ends. False once it was sent to the agent. */
  queued?: boolean;
  /** Queued because the computer was offline. Goes out by itself when it is back. */
  forLater?: boolean;
  /** step */
  step?: StepKind;
  label?: string;
  status?: "running" | "ok" | "failed";
  /** step: what it printed. person: what goes along with the message, like a log. */
  output?: string;
  added?: number;
  removed?: number;
  /** ask */
  ask?: Ask;
  answer?: Answer;
  answeredBy?: string;
  /** plan */
  plan?: { text: string; status: "todo" | "doing" | "done" }[];
  tone?: "info" | "good" | "bad";
  /** note: everything above is forgotten. */
  fresh?: true;
}

/** Something to type after a slash. */
export interface Command {
  name: string;
  about: string;
  /** What goes behind it, like "<where>". */
  hint?: string;
}

/** How much of what an agent can keep in mind is used, and of what the subscription allows. */
export interface Gauge {
  context: { used: number; max: number; parts: { label: string; tokens: number }[] } | null;
  limits: { label: string; percent: number; resets: string | null }[];
  /** Programs that give the agent more tools. */
  servers: { name: string; state: "on" | "off" | "login" | "failed" }[];
}

export interface FileChange {
  path: string;
  /** Its name before, when that was another one. */
  was?: string;
  status: "added" | "modified" | "deleted" | "renamed";
  added: number;
  removed: number;
  /** Unified diff for this file. Null for binary or very large files. */
  patch: string | null;
}

export interface Snapshot {
  me: Person;
  team: { name: string };
  server: { version: string; local: boolean; agentsOnServer: boolean };
  people: Person[];
  computers: Computer[];
  projects: Project[];
  tasks: Task[];
  agents: Agent[];
  overlaps: Overlap[];
  locks: Lock[];
  activity: Activity[];
  github: { login: string } | null;
  pushKey: string | null;
}

/** Sent to browsers over /api/live. */
export type LiveEvent =
  /** Every `every` milliseconds, so the page notices when the line is dead. */
  | { type: "hello" | "beat"; every: number }
  | { type: "person"; row: Person }
  | { type: "computer"; row: Computer }
  | { type: "project"; row: Project }
  | { type: "task"; row: Task }
  | { type: "agent"; row: Agent }
  | { type: "activity"; row: Activity }
  | { type: "gone"; what: "person" | "computer" | "project" | "task" | "agent"; id: string }
  | { type: "files"; projectId: string; overlaps: Overlap[]; locks: Lock[] }
  | { type: "team"; name: string }
  | { type: "item"; row: Item }
  /** More of what an agent is writing. `at` is how much of it came before, so nothing is ever added twice. */
  | { type: "delta"; agentId: string; itemId: string; at: number; text: string }
  | { type: "itemGone"; agentId: string; itemId: string };
