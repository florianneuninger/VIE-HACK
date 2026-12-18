import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { ControlPlaneError } from "@/src/control-plane/errors";
import type { CodingAgentKind } from "@/src/types/control-plane";

const exec = promisify(execFile);

async function git(repoPath: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await exec("git", args, {
      cwd: repoPath,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout.trim();
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? "";
    const message = stderr.trim() || (error instanceof Error ? error.message : "git failed");
    throw new ControlPlaneError("git", message);
  }
}

export async function assertGitRepo(repoPath: string): Promise<void> {
  const inside = await git(repoPath, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") throw new ControlPlaneError("not_a_repo", `${repoPath} is not a git checkout.`);
}

export function agentBranch(kind: CodingAgentKind, agentId: string): string {
  const kindSlug = kind.replace(/[^a-zA-Z0-9._-]+/g, "-");
  const idSlug = agentId.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const branch = `agent/${kindSlug}/${idSlug}`;
  if (branch === "main" || branch === "master" || branch.endsWith("/main") || branch.endsWith("/master")) {
    throw new ControlPlaneError("default_branch", "Refusing to use the default branch.");
  }
  return branch;
}

export async function createAgentWorktree(input: {
  repoPath: string;
  agentId: string;
  kind: CodingAgentKind;
  baseBranch: string;
  worktreesRoot: string;
}): Promise<{ branch: string; worktreePath: string }> {
  await assertGitRepo(input.repoPath);
  if (input.baseBranch === "HEAD" || input.baseBranch.includes("..")) {
    throw new ControlPlaneError("invalid", "Invalid base branch.");
  }
  const branch = agentBranch(input.kind, input.agentId);
  if (branch === input.baseBranch) {
    throw new ControlPlaneError("default_branch", "Refusing to check out the base branch.");
  }
  const worktreePath = path.resolve(input.worktreesRoot, input.agentId);
  const root = path.resolve(input.worktreesRoot);
  if (worktreePath !== root && !worktreePath.startsWith(`${root}${path.sep}`)) {
    throw new ControlPlaneError("invalid_path", "Worktree path leaves the worktree root.");
  }
  await mkdir(root, { recursive: true });
  await git(input.repoPath, ["worktree", "add", "-b", branch, worktreePath, input.baseBranch]);
  const head = await git(worktreePath, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (head === input.baseBranch || head === "main" || head === "master") {
    await git(input.repoPath, ["worktree", "remove", "--force", worktreePath]).catch(() => undefined);
    throw new ControlPlaneError("default_branch", `Worktree landed on ${head}.`);
  }
  return { branch, worktreePath };
}

export async function removeAgentWorktree(repoPath: string, worktreePath: string, branch?: string): Promise<void> {
  if (branch !== undefined) {
    if (!branch.startsWith("agent/") || branch === "main" || branch === "master") {
      throw new ControlPlaneError("default_branch", "Refusing to delete that branch.");
    }
  }
  await git(repoPath, ["worktree", "remove", "--force", worktreePath]);
  if (branch !== undefined) await git(repoPath, ["branch", "-D", branch]);
}

export async function changedFiles(repoPath: string, baseBranch: string, branch: string): Promise<string[]> {
  const stdout = await git(repoPath, ["diff", "--name-only", `${baseBranch}...${branch}`]);
  return stdout.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
}
