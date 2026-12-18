import { randomBytes } from "node:crypto";
import { mkdir, link, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ControlPlaneError } from "./errors";
import { seedState } from "./seed";
import type { PlaneState } from "./types";

interface Mutation<T> {
  state: PlaneState;
  result: T;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const STALE_LOCK_MS = 10_000;

/** The lock appears only after its contents exist, via link(2). Returns the token we wrote. */
async function acquireLock(lock: string): Promise<string | null> {
  const token = `${process.pid} ${Date.now()} ${randomBytes(8).toString("hex")}`;
  const temporary = `${lock}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(temporary, `${token}\n`, { mode: 0o600 });
  try {
    await link(temporary, lock);
    return token;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EEXIST") throw error;
    return null;
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

/** Drop our lock. A replacement with a different token is left in place. */
async function releaseOwnLock(lock: string, token: string): Promise<void> {
  const victim = `${lock}.${process.pid}.release`;
  try {
    const current = (await readFile(lock, "utf8")).trim();
    if (current !== token) return;
    await rename(lock, victim);
  } catch {
    return;
  }
  try {
    const moved = (await readFile(victim, "utf8")).trim();
    if (moved !== token) {
      try {
        await link(victim, lock);
      } catch {
        return;
      }
    }
  } catch {
    // The moved file is unreadable. Remove it below.
  }
  await unlink(victim).catch(() => undefined);
}

/**
 * Move a lock aside before deleting it. Two waiters cannot both rename the
 * same file, so one of them cannot delete the lock the other just created.
 * A lock younger than 10s is in use, even when it is still empty.
 */
async function releaseStaleLock(lock: string): Promise<void> {
  let info;
  try {
    info = await stat(lock);
  } catch {
    return;
  }
  if (Date.now() - info.mtimeMs <= STALE_LOCK_MS) return;
  const victim = `${lock}.${process.pid}.${Date.now()}.stale`;
  try {
    await rename(lock, victim);
  } catch {
    return;
  }
  await unlink(victim).catch(() => undefined);
}

async function withLock<T>(file: string, body: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  await mkdir(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const token = await acquireLock(lock);
    if (token !== null) {
      try {
        return await body();
      } finally {
        await releaseOwnLock(lock, token);
      }
    }
    await releaseStaleLock(lock);
    await sleep(25);
  }
  throw new ControlPlaneError("lock_timeout", "The control plane is busy.");
}

async function readState(file: string, now: string): Promise<PlaneState> {
  try {
    const raw = await readFile(file, "utf8");
    return JSON.parse(raw) as PlaneState;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
    const seeded = seedState(now);
    await writeState(file, seeded);
    return seeded;
  }
}

async function writeState(file: string, state: PlaneState): Promise<void> {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temporary, file);
}

function planeInDatabase(): boolean {
  return (process.env.DATABASE_URL?.trim() ?? "") !== "" || (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

function asPlane(raw: unknown, now: string): PlaneState {
  if (raw !== null && typeof raw === "object") return raw as PlaneState;
  return seedState(now);
}

async function inDatabase<T>(now: string, read: (state: PlaneState) => { next: PlaneState; result: T }): Promise<T> {
  const { withPlaneDocument } = await import("../lib/db");
  return withPlaneDocument((raw) => read(asPlane(raw, now)));
}

export async function updateState<T>(
  file: string,
  now: string,
  change: (state: PlaneState) => Mutation<T>,
): Promise<T> {
  if (planeInDatabase()) {
    return inDatabase(now, (current) => {
      const mutation = change(current);
      return { next: mutation.state, result: mutation.result };
    });
  }
  return withLock(file, async () => {
    const current = await readState(file, now);
    const mutation = change(current);
    await writeState(file, mutation.state);
    return mutation.result;
  });
}

export async function readControlPlane(file: string, now: string): Promise<PlaneState> {
  if (planeInDatabase()) {
    return inDatabase(now, (current) => ({ next: current, result: current }));
  }
  return withLock(file, () => readState(file, now));
}
