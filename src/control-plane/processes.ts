import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * A value that identifies this process start.
 * Linux uses the /proc start-time tick. macOS uses `ps -o lstart=`.
 * Null means the start could not be read, so the pid must not be signalled.
 */
export function processStartMark(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  if (process.platform === "darwin") return darwinStartMark(pid);
  if (process.platform === "linux") return linuxStartMark(pid);
  return null;
}

function linuxStartMark(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const end = stat.lastIndexOf(")");
    if (end < 0) return null;
    const fields = stat.slice(end + 2).trim().split(" ");
    const start = fields[19];
    return start && Number.isFinite(Number(start)) ? start : null;
  } catch {
    return null;
  }
}

function darwinStartMark(pid: number): string | null {
  try {
    const stdout = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: 2000,
    });
    const mark = stdout.trim();
    return mark.length > 0 ? mark : null;
  } catch {
    return null;
  }
}

export function sameProcessStart(left: string | number | null | undefined, right: string | number | null | undefined): boolean {
  if (left === null || left === undefined || right === null || right === undefined) return false;
  const a = String(left).trim();
  const b = String(right).trim();
  return a.length > 0 && a === b;
}

/**
 * Stop the agent's process group when the pid is still that process.
 * Returns true when that process is gone, including when it had already exited.
 * Returns false when the start mark is unknown, so the caller must leave the worktree.
 */
export function stopAgentProcess(pid: number | null, startMark: string | number | null): boolean {
  if (pid === null || !Number.isInteger(pid) || pid <= 1) return true;
  if (startMark === null || String(startMark).trim().length === 0) return false;
  const current = processStartMark(pid);
  if (current === null) return true;
  if (!sameProcessStart(current, startMark)) return true;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // The process has already exited.
    }
  }
  return true;
}
