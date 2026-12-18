/**
 * Contract between the desktop shell, the setup ops and the setup UI.
 *
 * Setup ops go through POST /api/control-plane with `{ op, ... }`, like every other op.
 * They need the local token cookie from GET /api/control-plane/session, and they are
 * refused on a hosted (published) copy.
 *
 *   setup_status                                   -> SetupStatus
 *   check_harnesses                                -> { harnesses: HarnessInfo[] }
 *   save_profile    { name, handle }               -> { profile: SetupProfile }
 *   add_harness     { label, command, args? }      -> { harness: HarnessInfo }
 *   remove_harness  { harnessId }                  -> { ok: true }
 *   add_project     { localPath }                  -> { project: SetupProject }
 *   remove_project  { projectId }                  -> { ok: true }
 *   start_agent     { projectId, harnessId, task? } -> StartAgentResult
 *   stop_agent      { agentId }                    -> { ok: true }
 *   chat_send       { agentId, text }              -> { ok: true }   (runs one turn of that agent in the background)
 *   chat_read       { agentId }                    -> ChatThread
 */

export type HarnessKind = "claude-code" | "codex" | "grok-build" | "custom";

export interface HarnessInfo {
  /** "claude-code", "codex", "grok-build", or "custom-<slug>" for one the user added. */
  id: string;
  label: string;
  kind: HarnessKind;
  builtIn: boolean;
  /** Executable name or absolute path, e.g. "claude". */
  command: string;
  /** Extra arguments placed before the ones the workspace adds. */
  args: string[];
  /** Absolute path found on the user's PATH, or null when it is not installed. */
  resolvedPath: string | null;
  version: string | null;
  available: boolean;
  /** How to install it, shown when `available` is false. */
  installHint: string | null;
}

export interface SetupProfile {
  employeeId: string;
  name: string;
  handle: string;
}

export interface SetupProject {
  id: string;
  name: string;
  localPath: string | null;
  defaultBranch: string;
  repoUrl: string;
  activeAgents: number;
}

export interface SetupStatus {
  platform: string;
  profile: SetupProfile | null;
  harnesses: HarnessInfo[];
  projects: SetupProject[];
  dataPath: string;
}

export interface StartAgentResult {
  agent: { id: string; projectId: string; branch: string | null; worktree: string | null; harnessId: string };
  launch: {
    started: boolean;
    /** One line for the person, e.g. "Claude Code opened in Terminal on agent/claude-code-ab12." */
    detail: string;
    /** The shell command that starts the session, so it can be copied when no terminal opened. */
    command: string;
  };
}

/** One line of the in-app conversation with your own agent. */
export interface ChatEntry {
  id: string;
  /** user: what you typed. agent: its reply (markdown). tool: one line per tool use, e.g. "Edit src/a.js". error: a failed turn. */
  role: "user" | "agent" | "tool" | "error";
  text: string;
  at: string;
}

export interface ChatThread {
  agentId: string;
  /** True while the agent is working on the last message. */
  running: boolean;
  items: ChatEntry[];
}

/** What the Electron preload puts on `window.vie`. Absent in a normal browser. */
export interface VieDesktopBridge {
  isDesktop: true;
  platform: string;
  version: string;
  /** Native folder picker. Resolves to an absolute path, or null when cancelled. */
  pickFolder(): Promise<string | null>;
  /** Reveal a file or folder in Finder / the file manager. */
  revealPath(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
}

declare global {
  interface Window {
    vie?: VieDesktopBridge;
  }
}
