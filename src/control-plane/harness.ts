import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CodingAgentKind } from "@/src/types/control-plane";
import { repoRoot } from "./paths";
import type { DelegationRole, LaunchResult } from "./types";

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
    return bin === null ? null : { bin, args: ["-p", "--permission-mode", "acceptEdits"] };
  }
  if (kind === "codex") {
    const bin = findBin(["codex"]);
    return bin === null ? null : { bin, args: ["exec"] };
  }
  const bin = findBin(["grok"]);
  return bin === null ? null : { bin, args: [] };
}

export async function writeMcpConfig(input: {
  worktreePath: string;
  agentId: string;
  projectId: string;
  dataPath: string;
}): Promise<string> {
  const script = path.join(repoRoot(), "src", "mcp", "stdio.ts");
  const configPath = path.join(input.worktreePath, ".mcp.json");
  const config = {
    mcpServers: {
      vie: {
        command: process.execPath,
        args: ["--experimental-strip-types", script],
        env: {
          VIE_AGENT_ID: input.agentId,
          VIE_PROJECT_ID: input.projectId,
          VIE_DATA_PATH: input.dataPath,
          VIE_REPO_ROOT: repoRoot(),
        },
      },
    },
  };
  await mkdir(input.worktreePath, { recursive: true });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configPath;
}

/**
 * Starts the harness in the agent's worktree.
 * The stdin payload is the role plus the task. Parent history is not included.
 * Claude Code also receives `--mcp-config` so the child can call these tools.
 */
export async function launchHarness(input: {
  kind: CodingAgentKind;
  cwd: string;
  task: string;
  role: DelegationRole;
  mcpConfigPath: string | null;
}): Promise<LaunchResult> {
  const command = harnessBinary(input.kind);
  if (command === null) {
    return {
      started: false,
      detail: `No ${input.kind} executable on PATH. The worktree is ready.`,
      pid: null,
    };
  }
  const args = [...command.args];
  if (input.kind === "claude-code" && input.mcpConfigPath) {
    args.push("--mcp-config", input.mcpConfigPath);
  }
  const child = spawn(command.bin, args, {
    cwd: input.cwd,
    detached: true,
    stdio: ["pipe", "ignore", "ignore"],
    env: process.env,
  });
  child.stdin?.write(`Role: ${input.role}\n\n${input.task}`);
  child.stdin?.end();
  child.unref();
  return { started: true, detail: `Started ${input.kind} (${child.pid ?? "unknown pid"}).`, pid: child.pid ?? null };
}
