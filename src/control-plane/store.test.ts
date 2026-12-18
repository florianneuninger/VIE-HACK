import assert from "node:assert/strict";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { ControlPlaneError } from "./errors";
import { readControlPlane } from "./store";

const now = "2026-12-18T15:00:00.000Z";

test("a fresh empty lock is not treated as dead", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-lock-"));
  const file = path.join(dir, "state.json");
  try {
    await writeFile(`${file}.lock`, "");
    const started = Date.now();
    await assert.rejects(
      () => readControlPlane(file, now),
      (error: unknown) => error instanceof ControlPlaneError && error.code === "lock_timeout",
    );
    assert.ok(Date.now() - started >= 1500);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a lock older than 10s can be replaced", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-stale-"));
  const file = path.join(dir, "state.json");
  const lock = `${file}.lock`;
  try {
    await writeFile(lock, "");
    const old = new Date(Date.now() - 15_000);
    await utimes(lock, old, old);
    const state = await readControlPlane(file, now);
    assert.ok(state.projects.length > 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
