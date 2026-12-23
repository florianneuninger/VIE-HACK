/**
 * What the server and a runner say to each other.
 *
 * A runner opens GET /api/runner/stream (server-sent events) and gets `Order`s.
 * It answers with POST /api/runner/report: a batch of `Report`s, in order.
 * It never listens on a port, so it works behind any firewall.
 */
import type { Answer, Ask, Attachment, Command, FileChange, Gauge, Harness, Item, Leash, Trial } from "./types.ts";

export interface ProjectBrief {
  id: string;
  slug: string;
  name: string;
  /** The folder on this computer, or null when it has to be cloned. */
  path: string | null;
  remote: string | null;
  defaultBranch: string;
  guide: string;
  setup: string;
}

export interface AgentBrief {
  id: string;
  name: string;
  title: string;
  harness: string;
  /** For a harness the team added: the command line. */
  command: string[] | null;
  model: string | null;
  effort: string | null;
  leash: Leash;
  /** Show a plan first. */
  planning: boolean;
  /** Lets the agent's board tools talk to the server. */
  token: string;
  branch: string | null;
  folder: string | null;
  /** Session id of the harness, to continue the conversation. */
  session: string | null;
}

export interface Methods {
  /** Look for installed coding agents again. */
  probe: { params: { custom: CustomHarness[] }; result: { harnesses: Harness[]; git?: boolean } };
  browse: { params: { path: string | null }; result: FolderListing };
  /** `known`: project folders this computer had. `gone`: which of them are not there any more. `root`: the first commit, where there is no remote to know a project by. */
  inspect: {
    params: { path: string; init: boolean; known?: string[] };
    result: { path: string; name: string; remote: string | null; defaultBranch: string; root?: string | null; gone?: string[] };
  };
  clone: { params: { slug: string; remote: string; token: string | null }; result: { path: string; defaultBranch: string } };
  sample: { params: { slug: string }; result: { path: string; defaultBranch: string } };
  changes: { params: { folder: string; base: string }; result: { files: FileChange[]; truncated: boolean } };
  revert: { params: { folder: string; base: string; path: string }; result: Touched };
  /** As base64. Null when there is none, or when it is too large to show. */
  picture: { params: { folder: string; base: string; path: string; before: boolean }; result: { data: string | null } };
  push: { params: { folder: string; branch: string; base: string; remote: string; message: string; token: string | null }; result: { commits: number; pushed: boolean; head: string; tree?: string } };
  merge: {
    params: { folder: string; branch: string; base: string; repo: string; message: string; token: string | null };
    result: { commit: string };
  };
  cleanup: { params: { repo: string; folder: string; branch: string; keepBranch: boolean }; result: Record<string, never> };
  files: { params: { folder: string }; result: { files: string[] } };
  readDoc: { params: { folder: string; path: string }; result: { text: string } };
  /** Commands that probably start what is in this folder. */
  ways: { params: { folder: string }; result: { commands: string[] } };
  githubToken: { params: Record<string, never>; result: { token: string } };
  /** What can be typed after a slash. With an agent, what its program says itself. */
  commands: { params: { agentId: string | null; harness: string; folder: string | null }; result: { commands: Command[] } };
  /** A question that is not part of the conversation. */
  aside: { params: Visit & { question: string }; result: { text: string } };
  gauge: { params: Visit; result: Gauge };
}
export type Method = keyof Methods;

/** Enough to wake up an agent whose program is not running. */
export interface Visit {
  agent: AgentBrief;
  project: ProjectBrief;
}

export interface FolderListing {
  path: string;
  parent: string | null;
  entries: { name: string; path: string; repo: boolean }[];
  repo: boolean;
  /** Too broad to be one project: the home folder and everything above it. */
  broad: boolean;
  /** Git projects near the home folder, last used first. Only when no folder was asked for. */
  found?: { name: string; path: string; near: string }[];
}

export interface CustomHarness {
  id: string;
  label: string;
  command: string[];
}

export type Order =
  /** `beat`: how often the server says something, in milliseconds. */
  | { type: "hello"; computerId: string; custom: CustomHarness[]; build: string | null; beat: number }
  | { type: "call"; id: string; method: Method; params: unknown }
  /** Give the agent a message. Starts its working copy and process when needed. The runner fetches `files` from GET /api/runner/file. `earlier`: what was said before, for a program that does not know. */
  | { type: "prompt"; agent: AgentBrief; project: ProjectBrief; text: string; files?: Attachment[]; earlier?: string; cloneToken: string | null }
  | { type: "answer"; agentId: string; askId: string; answer: Answer }
  | { type: "interrupt"; agentId: string }
  | { type: "close"; agentId: string }
  | { type: "leash"; agentId: string; leash: Leash }
  /** Files other agents have locked, so an edit can be refused before it happens. */
  | { type: "locks"; agentId: string; paths: { path: string; holder: string }[] }
  /** Start the project from the agent's copy, or end that. */
  | { type: "try"; agentId: string; folder: string; command: string }
  | { type: "tryOver"; agentId: string }
  | { type: "ping" };

/** Orders are numbered, so that after a lost connection the missing ones can be sent again. */
export type Numbered = Order & { n?: number };

/** One delivery of reports. `run` is one start of the program, `first` the number of the first report since then. */
export interface Reports {
  run?: string;
  first?: number;
  /** The number of the last order that arrived. */
  got?: number;
  reports: Report[];
}

/** What an agent has changed so far. `tree` is Git's name for exactly this state of all files. */
export interface Touched {
  files: { path: string; added: number; removed: number }[];
  tree?: string;
}

export type Report =
  | { type: "harnesses"; harnesses: Harness[]; git?: boolean; platform: string; name: string; version: string }
  /** Agents this runner still has running. Anything else on this computer was cut off. */
  /** After connecting: who is in the middle of a turn, and which questions still wait for an answer. */
  | { type: "running"; agentIds: string[]; askIds?: string[]; trialIds?: string[] }
  | { type: "trial"; agentId: string; trial: Trial | null }
  | { type: "reply"; id: string; ok: true; result: unknown }
  | { type: "reply"; id: string; ok: false; error: string }
  | { type: "placed"; agentId: string; folder: string; branch: string; projectPath: string; defaultBranch: string }
  | { type: "session"; agentId: string; session: string }
  | { type: "doing"; agentId: string; doing: string | null }
  | { type: "item"; item: Item }
  | { type: "delta"; agentId: string; itemId: string; text: string }
  | { type: "ask"; agentId: string; ask: Ask }
  | { type: "askGone"; agentId: string; askId: string }
  /** It said it was done, and now goes on by itself. Another "turn" follows. */
  | { type: "again"; agentId: string }
  /** It began to plan by itself, or stopped planning. */
  | { type: "planning"; agentId: string; on: boolean }
  | ({ type: "touched"; agentId: string } & Touched)
  | { type: "turn"; agentId: string; outcome: "ready" | "stopped" | "failed"; error?: string };
