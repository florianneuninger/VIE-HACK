import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CodingAgentKind } from "@/src/types/control-plane";
import { mcpBundlePath, repoRoot, vieHome } from "./paths";
import { processStartMark } from "./processes";
import type { DelegationRole, LaunchResult } from "./types";

const CLAUDE_TOOLS = [
  "mcp__vie__delegate_task",
  "mcp__vie__task_status",
  "mcp__vie__task_cancel",
  "mcp__vie__task_complete",
  "mcp__vie__message_agent",
  "mcp__vie__read_messages",
  "mcp__vie__read_plan",
  "mcp__vie__update_plan",
  "mcp__vie__announce_claim",
  "mcp__vie__resolve_conflict",
  "mcp__vie__list_conflicts",
  "mcp__vie__read_markdown",
  "mcp__vie__write_markdown",
  "Edit",
  "Write",
  "Read",
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git add:*)",
  "Bash(git commit:*)",
  "Bash(npm test:*)",
];

function findBin(names: string[]): string | null {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter((dir) => dir.length > 0);
  for (const name of names) {
    for (const dir of dirs) {
      const full = path.join(dir, name);
      try {
        accessSync(full, constants.X_OK);
        return full;
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function harnessBinary(kind: CodingAgentKind): { bin: string; args: string[] } | null {
  if (kind === "claude-code") {
    const bin = findBin(["claude"]);
    if (bin === null) return null;
    const args = ["-p", "--permission-mode", "acceptEdits"];
    for (const tool of CLAUDE_TOOLS) args.push("--allowedTools", tool);
    return { bin, args };
  }
  if (kind === "codex") {
    const bin = findBin(["codex"]);
    return bin === null
      ? null
      : { bin, args: ["exec", "--sandbox", "workspace-write", "--skip-git-repo-check"] };
  }
  return null;
}

export async function writeMcpConfig(input: {
  agentId: string;
  projectId: string;
  dataPath: string;
}): Promise<string> {
  const bundle = mcpBundlePath();
  const configPath = path.join(vieHome(), "mcp", `${input.agentId}.json`);
  const config = {
    mcpServers: {
      vie: {
        command: process.execPath,
        args: [bundle],
        env: {
          VIE_AGENT_ID: input.agentId,
          VIE_PROJECT_ID: input.projectId,
          VIE_DATA_PATH: input.dataPath,
          VIE_REPO_ROOT: repoRoot(),
        },
      },
    },
  };
  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configPath;
}

function codexMcpArgs(input: { agentId: string; projectId: string; dataPath: string }): string[] {
  const bundle = mcpBundlePath();
  const overrides: Array<[string, string]> = [
    ["mcp_servers.vie.command", JSON.stringify(process.execPath)],
    ["mcp_servers.vie.args", JSON.stringify([bundle])],
    ["mcp_servers.vie.env.VIE_AGENT_ID", JSON.stringify(input.agentId)],
    ["mcp_servers.vie.env.VIE_PROJECT_ID", JSON.stringify(input.projectId)],
    ["mcp_servers.vie.env.VIE_DATA_PATH", JSON.stringify(input.dataPath)],
    ["mcp_servers.vie.env.VIE_REPO_ROOT", JSON.stringify(repoRoot())],
  ];
  return overrides.flatMap(([key, value]) => ["-c", `${key}=${value}`]);
}

/**
 * Starts the harness in the agent's worktree.
 * The child receives the role and the task. Parent history is not included.
 * MCP config lives under ~/.vie, not in the worktree.
 */
export async function launchHarness(input: {
  kind: CodingAgentKind;
  cwd: string;
  task: string;
  role: DelegationRole;
  mcpConfigPath: string | null;
  agentId: string;
  projectId: string;
  dataPath: string;
}): Promise<LaunchResult> {
  if (input.kind === "grok-build") {
    return {
      started: false,
      detail: "Grok Build has no non-interactive launch wired yet.",
      pid: null,
    };
  }
  const command = harnessBinary(input.kind);
  if (command === null) {
    return {
      started: false,
      detail: `No ${input.kind} executable on PATH.`,
      pid: null,
    };
  }
  const args = [...command.args];
  if (input.kind === "claude-code" && input.mcpConfigPath) {
    args.push("--mcp-config", input.mcpConfigPath);
  }
  if (input.kind === "codex") args.push(...codexMcpArgs(input));
  const childEnv = { ...process.env };
  const logPath = path.join(vieHome(), "logs", `${input.agentId}.log`);
  await mkdir(path.dirname(logPath), { recursive: true });
  const log = await open(logPath, "a");
  try {
    const child = spawn(/*turbopackIgnore: true*/ command.bin, args, {
      cwd: input.cwd,
      detached: true,
      stdio: ["pipe", log.fd, log.fd],
      env: childEnv,
    });
    const prompt = input.kind === "codex" ? input.task : `Role: ${input.role}\n\n${input.task}`;
    child.stdin?.write(prompt);
    child.stdin?.end();
    const ticks = child.pid === undefined ? null : processStartMark(child.pid);
    child.unref();
    return {
      started: true,
      detail: `Started ${input.kind} (${child.pid ?? "unknown pid"}). Log: ${logPath}`,
      pid: child.pid ?? null,
      processStartTicks: ticks,
    };
  } finally {
    await log.close();
  }
}
