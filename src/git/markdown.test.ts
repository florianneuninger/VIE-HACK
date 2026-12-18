import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readMarkdown, writeMarkdown } from "./markdown";

test("a symlink cannot move a markdown write outside the checkout", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-md-"));
  const root = path.join(dir, "work");
  const outside = path.join(dir, "outside");
  await mkdir(root);
  await mkdir(outside);
  await writeFile(path.join(outside, "leak.md"), "secret\n");
  await symlink(outside, path.join(root, "docs"));
  await symlink(path.join(outside, "leak.md"), path.join(root, "LEAK.md"));
  try {
    await assert.rejects(() => writeMarkdown(root, "docs/note.md", "nope\n"), /leaves the checkout/);
    await assert.rejects(() => writeMarkdown(root, "LEAK.md", "nope\n"), /leaves the checkout/);
    await assert.rejects(() => readMarkdown(root, "LEAK.md"), /leaves the checkout/);
    assert.equal(await readFile(path.join(outside, "leak.md"), "utf8"), "secret\n");
    await writeMarkdown(root, "ok/note.md", "hello\n");
    assert.equal(await readMarkdown(root, "ok/note.md"), "hello\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
