import { readFileSync } from "node:fs";

/** Clock ticks since boot for this pid, or null when /proc is missing. */
export function processStartTicks(pid: number): number | null {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const end = stat.lastIndexOf(")");
    if (end < 0) return null;
    const fields = stat.slice(end + 2).trim().split(" ");
    const start = Number(fields[19]);
    return Number.isFinite(start) ? start : null;
  } catch {
    return null;
  }
}

/**
 * Signal the agent's process group only when the pid still belongs to the
 * process we started. A recycled pid is left alone.
 */
export function stopAgentProcess(pid: number | null, startTicks: number | null): void {
  if (pid === null || startTicks === null || !Number.isInteger(pid) || pid <= 1) return;
  if (processStartTicks(pid) !== startTicks) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // The process has already exited.
    }
  }
}
