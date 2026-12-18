import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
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

async function withLock<T>(file: string, body: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  await mkdir(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const handle = await open(lock, "wx");
      try {
        return await body();
      } finally {
        await handle.close();
        await unlink(lock).catch(() => undefined);
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      await sleep(25);
    }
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

export async function updateState<T>(
  file: string,
  now: string,
  change: (state: PlaneState) => Mutation<T> | PlaneState,
): Promise<T> {
  return withLock(file, async () => {
    const current = await readState(file, now);
    const changed = change(current);
    const mutation = "result" in changed && "state" in changed ? changed : { state: changed, result: undefined as T };
    await writeState(file, mutation.state);
    return mutation.result;
  });
}

export async function readControlPlane(file: string, now: string): Promise<PlaneState> {
  return withLock(file, () => readState(file, now));
}
