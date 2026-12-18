import { spawn } from "node:child_process";
import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { ControlPlaneError } from "./errors";
import { agentRules, type SessionInput } from "./harnesses";
import type { ChatEntry, ChatThread, HarnessInfo } from "./setup-types";

/**
 * The conversation with your own agent, inside the app.
 * Each message runs one turn of the harness in the agent's worktree, without a terminal.
 * Claude Code keeps its session id, so the next turn resumes the same conversation.
 * The thread is stored next to the board, per agent, on this machine only.
 */

interface StoredThread extends ChatThread {
  sessionId: string | null;
  pid: number | null;
}

/** Tools a background turn may use without asking. It works in its own worktree. */
const CLAUDE_ALLOWED = [
  "mcp__vie__*",
  "Read",
  "Edit",
  "Write",
  "MultiEdit",
  "Glob",
  "Grep",
  "LS",
  "TodoWrite",
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git add:*)",
  "Bash(git commit:*)",
  "Bash(git show:*)",
  "Bash(npm test:*)",
  "Bash(npm run:*)",
  "Bash(node:*)",
  "Bash(ls:*)",
  "Bash(cat:*)",
];

const live = new Map<string, StoredThread>();
const writes = new Map<string, Promise<void>>();

export function chatFile(home: string, agentId: string): string {
  return path.join(home, "chats", `${agentId}.json`);
}

function entry(role: ChatEntry["role"], text: string): ChatEntry {
  return { id: `msg_${randomBytes(5).toString("hex")}`, role, text, at: new Date().toISOString() };
}

function alive(pid: number | null): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function load(home: string, agentId: string): Promise<StoredThread> {
  const cached = live.get(agentId);
  if (cached) return cached;
  try {
    const parsed = JSON.parse(await readFile(chatFile(home, agentId), "utf8")) as StoredThread;
    if (parsed.running && !alive(parsed.pid)) {
      parsed.running = false;
      parsed.pid = null;
      parsed.items.push(entry("error", "The agent stopped before it finished. Send the message again."));
    }
    return parsed;
  } catch {
    return { agentId, running: false, items: [], sessionId: null, pid: null };
  }
}

function save(home: string, thread: StoredThread): Promise<void> {
  const file = chatFile(home, thread.agentId);
  const previous = writes.get(thread.agentId) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await mkdir(path.dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, `${JSON.stringify(thread, null, 2)}\n`, "utf8");
      await rename(temp, file);
    });
  writes.set(thread.agentId, next);
  return next;
}

export async function readChat(home: string, agentId: string): Promise<ChatThread> {
  const thread = await load(home, agentId);
  return { agentId, running: thread.running, items: thread.items };
}

/** One line for a tool call, e.g. "Edit src/gateway/socket.js" or "Board: announce_claim". */
export function toolLine(name: string, input: Record<string, unknown> | undefined): string {
  const args = input ?? {};
  if (name.startsWith("mcp__vie__")) {
    const op = name.slice("mcp__vie__".length);
    const files = Array.isArray(args.files) ? ` ${(args.files as unknown[]).join(", ")}` : "";
    const task = typeof args.taskId === "string" ? ` ${args.taskId}` : "";
    const action = typeof args.action === "string" ? ` ${args.action}` : "";
    return `Board: ${op}${action}${task}${files}`;
  }
  const target =
    (typeof args.file_path === "string" && args.file_path) ||
    (typeof args.path === "string" && args.path) ||
    (typeof args.command === "string" && args.command) ||
    (typeof args.pattern === "string" && args.pattern) ||
    "";
  return target ? `${name} ${String(target).replace(/^.*\/worktrees\/[^/]+\/[^/]+\//, "")}` : name;
}

export interface ChatTurnInput {
  harness: HarnessInfo;
  session: SessionInput;
  logPath: string;
  env: NodeJS.ProcessEnv;
}

function claudeArgs(harness: HarnessInfo, session: SessionInput, resume: string | null): string[] {
  return [
    ...harness.args,
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--mcp-config",
    session.mcpConfigPath,
    "--permission-mode",
    "acceptEdits",
    "--allowedTools",
    CLAUDE_ALLOWED.join(","),
    "--append-system-prompt",
    agentRules(session),
    ...(resume ? ["--resume", resume] : []),
  ];
}

function codexArgs(harness: HarnessInfo, session: SessionInput): string[] {
  const env = {
    VIE_AGENT_ID: session.agentId,
    VIE_PROJECT_ID: session.projectId,
    VIE_DATA_PATH: session.dataPath,
    VIE_REPO_ROOT: session.repoRoot,
  };
  const overrides: string[] = [
    "-c",
    `mcp_servers.vie.command=${JSON.stringify(session.nodePath)}`,
    "-c",
    `mcp_servers.vie.args=${JSON.stringify([session.mcpBundlePath])}`,
  ];
  for (const [key, value] of Object.entries(env)) overrides.push("-c", `mcp_servers.vie.env.${key}=${JSON.stringify(value)}`);
  return [...harness.args, "exec", "--json", "--sandbox", "workspace-write", "--skip-git-repo-check", ...overrides, "-"];
}

/** Starts one turn in the background and returns once the message is stored. */
export async function sendChat(home: string, agentId: string, text: string, input: ChatTurnInput): Promise<{ ok: true }> {
  const thread = await load(home, agentId);
  if (thread.running && alive(thread.pid)) {
    throw new ControlPlaneError("agent_busy", "The agent is still working on the last message.");
  }
  const message = text.trim();
  if (message.length === 0) throw new ControlPlaneError("invalid", "Write a message first.");
  thread.running = true;
  thread.items.push(entry("user", message));
  live.set(agentId, thread);
  await save(home, thread);

  const { harness, session } = input;
  const kind = harness.kind;
  const bin = harness.resolvedPath ?? harness.command;
  const prior = thread.items
    .slice(0, -1)
    .filter((item) => item.role === "user" || item.role === "agent")
    .slice(-10)
    .map((item) => `${item.role === "user" ? "Person" : "You"}: ${item.text}`)
    .join("\n\n");
  let args: string[];
  let stdin: string;
  if (kind === "claude-code") {
    args = claudeArgs(harness, session, thread.sessionId);
    stdin = message;
  } else if (kind === "codex") {
    args = codexArgs(harness, session);
    stdin = `${agentRules(session)}\n\n${prior ? `Earlier in this conversation:\n${prior}\n\n` : ""}Person: ${message}`;
  } else {
    args = [...harness.args, message];
    stdin = "";
  }

  await mkdir(path.dirname(input.logPath), { recursive: true });
  const log = await open(input.logPath, "a");
  let child;
  try {
    child = spawn(/*turbopackIgnore: true*/ bin, args, {
      cwd: session.worktree,
      env: input.env,
      stdio: ["pipe", "pipe", log.fd],
      detached: true,
    });
  } catch (error) {
    await log.close();
    thread.running = false;
    thread.items.push(entry("error", `${harness.label} did not start: ${error instanceof Error ? error.message : String(error)}`));
    live.delete(agentId);
    await save(home, thread);
    return { ok: true };
  }
  thread.pid = child.pid ?? null;
  void save(home, thread);
  child.stdin?.end(stdin);

  let buffer = "";
  let lastAgentText = "";
  let plain = "";
  const push = (role: ChatEntry["role"], value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (role === "agent") {
      if (trimmed === lastAgentText) return;
      lastAgentText = trimmed;
    }
    thread.items.push(entry(role, trimmed));
    void save(home, thread);
  };
  const handle = (line: string) => {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      plain += `${line}\n`;
      return;
    }
    if (typeof event.session_id === "string" && kind === "claude-code") thread.sessionId = event.session_id;
    if (event.type === "assistant" && event.message && typeof event.message === "object") {
      const content = (event.message as { content?: unknown }).content;
      for (const block of Array.isArray(content) ? content : []) {
        const part = block as { type?: string; text?: string; name?: string; input?: Record<string, unknown> };
        if (part.type === "text" && part.text) push("agent", part.text);
        if (part.type === "tool_use" && part.name) push("tool", toolLine(part.name, part.input).split(`${session.worktree}/`).join(""));
      }
      return;
    }
    if (event.type === "result") {
      if (event.is_error === true) push("error", typeof event.result === "string" ? event.result : "The turn failed.");
      else if (typeof event.result === "string") push("agent", event.result);
      return;
    }
    // Codex `exec --json`: a failed turn, then item events.
    if (event.type === "error" || event.type === "turn.failed") {
      const raw = event.type === "error" ? event.message : (event.error as { message?: unknown } | undefined)?.message;
      let detail = typeof raw === "string" ? raw : "The turn failed.";
      try {
        const parsed = JSON.parse(detail) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        /* plain text */
      }
      if (!thread.items.slice(-1).some((item) => item.role === "error" && item.text === detail)) push("error", detail);
      return;
    }
    const item = (event.item ?? (event.msg as Record<string, unknown> | undefined)) as Record<string, unknown> | undefined;
    if (item && typeof item === "object") {
      const type = String(item.type ?? item.item_type ?? "");
      const done = event.type === "item.completed" || event.type === undefined || String(event.type).endsWith("completed");
      if (!done) return;
      if (type === "agent_message" || type === "assistant_message") push("agent", String(item.text ?? item.message ?? ""));
      else if (type === "command_execution" || type === "exec_command") push("tool", `Ran ${String(item.command ?? "")}`.split(`${session.worktree}/`).join(""));
      else if (type === "file_change" || type === "patch_apply") {
        const changes = Array.isArray(item.changes) ? (item.changes as Array<{ path?: string }>).map((change) => change.path).join(", ") : "";
        push("tool", `Edited ${changes}`.trim());
      } else if (type === "mcp_tool_call") push("tool", `Board: ${String(item.tool ?? "")}`);
      else if (type === "error") push("error", String(item.message ?? "Error"));
    }
  };
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) handle(line);
      index = buffer.indexOf("\n");
    }
  });
  const finish = (code: number | null, failure?: Error) => {
    if (buffer.trim()) handle(buffer.trim());
    buffer = "";
    if (failure) push("error", `${harness.label} did not start: ${failure.message}`);
    else if (!lastAgentText && plain.trim()) push("agent", plain);
    else if (code !== 0 && !thread.items.slice(-1).some((item) => item.role === "error")) {
      push("error", `${harness.label} stopped with exit code ${code}. Log: ${input.logPath}`);
    }
    thread.running = false;
    thread.pid = null;
    live.delete(agentId);
    void save(home, thread);
    void log.close().catch(() => undefined);
  };
  child.on("error", (error) => finish(null, error));
  child.on("close", (code) => finish(code));
  return { ok: true };
}

/** Stops a running turn, if there is one. */
export async function stopChat(home: string, agentId: string): Promise<void> {
  const thread = await load(home, agentId);
  if (thread.pid && alive(thread.pid)) {
    try {
      process.kill(-thread.pid, "SIGTERM");
    } catch {
      try {
        process.kill(thread.pid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
  }
}
