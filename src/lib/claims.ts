import type { FileClaim } from "@/src/types/control-plane";

/** ISO-8601 timestamps in the same offset compare correctly as strings. */
export function isExpired(claim: FileClaim, now: string): boolean {
  return claim.expiresAt <= now;
}

/**
 * Files announced by more than one active claim.
 * Expired claims drop out. Strict locks do not change the set;
 * they only change how the overlap is treated.
 */
export function overlappingFiles(
  claims: readonly FileClaim[],
  now: string,
): Set<string> {
  const counts = new Map<string, number>();

  for (const claim of claims) {
    if (isExpired(claim, now)) continue;
    for (const file of new Set(claim.files)) {
      counts.set(file, (counts.get(file) ?? 0) + 1);
    }
  }

  const overlap = new Set<string>();
  for (const [file, count] of counts) {
    if (count > 1) overlap.add(file);
  }
  return overlap;
}
