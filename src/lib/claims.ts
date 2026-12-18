import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FileClaim } from "@/src/types/control-plane";

/** ISO-8601 timestamps in the same offset compare correctly as strings. */
export function isExpired(claim: FileClaim, now: string): boolean {
  return claim.expiresAt <= now;
}

let foldsCase: boolean | undefined;

/** macOS and Windows volumes usually treat README.md and readme.md as one file. */
export function filesystemFoldsCase(): boolean {
  if (foldsCase !== undefined) return foldsCase;
  const dir = mkdtempSync(path.join(tmpdir(), "vie-case-"));
  try {
    writeFileSync(path.join(dir, "A"), "a");
    foldsCase = existsSync(path.join(dir, "a"));
  } catch {
    foldsCase = process.platform === "darwin" || process.platform === "win32";
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return foldsCase;
}

export function claimPathsEqual(left: string, right: string, foldCase = filesystemFoldsCase()): boolean {
  if (!foldCase) return left === right;
  return left.localeCompare(right, "en", { sensitivity: "accent" }) === 0;
}

function claimPathKey(file: string, foldCase: boolean): string {
  return foldCase ? file.toLocaleLowerCase("en") : file;
}

/**
 * Files announced by more than one active claim.
 * Expired claims drop out. Strict locks do not change the set;
 * they only change how the overlap is treated.
 */
export function overlappingFiles(
  claims: readonly FileClaim[],
  now: string,
  foldCase = filesystemFoldsCase(),
): Set<string> {
  const counts = new Map<string, { file: string; count: number }>();

  for (const claim of claims) {
    if (isExpired(claim, now)) continue;
    const seen = new Set<string>();
    for (const file of claim.files) {
      const key = claimPathKey(file, foldCase);
      if (seen.has(key)) continue;
      seen.add(key);
      const current = counts.get(key);
      counts.set(key, { file: current?.file ?? file, count: (current?.count ?? 0) + 1 });
    }
  }

  const overlap = new Set<string>();
  for (const { file, count } of counts.values()) {
    if (count > 1) overlap.add(file);
  }
  return overlap;
}
