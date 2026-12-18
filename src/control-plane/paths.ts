import path from "node:path";
import { homedir } from "node:os";

export function vieHome(): string {
  return path.join(homedir(), ".vie", "vie-hack");
}

export function defaultDataPath(): string {
  return process.env.VIE_DATA_PATH ?? path.join(vieHome(), "control-plane.json");
}

export function worktreesRootFor(projectId: string, override?: string | null): string {
  if (override && override.length > 0) return path.join(override, projectId);
  if (process.env.VIE_WORKTREES_ROOT) return path.join(process.env.VIE_WORKTREES_ROOT, projectId);
  return path.join(vieHome(), "worktrees", projectId);
}

export function repoRoot(): string {
  return process.env.VIE_REPO_ROOT ?? process.cwd();
}

export function mcpBundlePath(): string {
  return path.join(repoRoot(), "dist", "mcp.mjs");
}

export function tokenPath(): string {
  return path.join(vieHome(), "token");
}
