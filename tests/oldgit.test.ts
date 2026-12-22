/** The same merges with a Git from before 2.36, as Ubuntu 22.04 has it. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";

const base = realpathSync(mkdtempSync(join(tmpdir(), "crowd-oldgit-")));
const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
mkdirSync(join(base, "bin"));
writeFileSync(
  join(base, "bin/git"),
  `#!/bin/sh
case " $* " in
  " --version ") echo "git version 2.34.1"; exit 0 ;;
  *" --write-tree "*) echo "usage: git merge-tree <base-tree> <branch1> <branch2>" >&2; exit 129 ;;
  *" worktree list "*" -z "*) echo "usage: git worktree list [<options>]" >&2; exit 129 ;;
esac
exec "${real}" "$@"
`,
);
chmodSync(join(base, "bin/git"), 0o755);
process.env.PATH = `${join(base, "bin")}${delimiter}${process.env.PATH}`;
process.env.CROWD_PLAIN_PATH = "1";
process.env.CROWD_HOME = join(base, "home");
const git = await import("../src/runner/git.ts");
after(() => rmSync(base, { recursive: true, force: true }));

const run = (folder: string, ...args: string[]) =>
  execFileSync(real, args, { cwd: folder, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" } }).trim();

test("Git counts wherever it was installed from, also on a Mac without Apple's tools", async () => {
  // The folder from above comes first in PATH, as one from MacPorts or Nix would.
  assert.equal(await git.hasGit(async () => false), true);
});

test("an old Git merges too, sees conflicts first, and leaves nothing behind", async () => {
  assert.equal(await git.gitVersion(), 2034);
  const repo = join(base, "repo");
  mkdirSync(repo);
  run(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "one\ntwo\n");
  run(repo, "add", "-A");
  run(repo, "commit", "-q", "-m", "first");
  const [one, two, three] = await Promise.all(["wren/a", "dot/b", "kit/c"].map((branch) => git.addWorktree(repo, { slug: "p", branch, base: "main", token: null })));
  const merge = ({ folder, branch }: { folder: string; branch: string }) => git.merge({ repo, folder, branch, base: "main", message: "Work", token: null });
  writeFileSync(join(one!.folder, "a.txt"), "1\ntwo\n");
  writeFileSync(join(two!.folder, "a.txt"), "uno\ntwo\n");
  writeFileSync(join(three!.folder, "c.txt"), "new\n");
  const before = readdirSync(tmpdir()).filter((name) => name.startsWith("crowd-merge-")).length;

  // With the main branch open in the project's folder.
  await merge(one!);
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "1\ntwo\n");
  await assert.rejects(merge(two!), /CONFLICT main changed the same lines.*a\.txt/);
  assert.equal(run(repo, "status", "--porcelain"), "");

  // And with it open nowhere.
  run(repo, "checkout", "-q", "-b", "elsewhere");
  await merge(three!);
  assert.equal(run(repo, "show", "main:c.txt"), "new");
  assert.equal(run(repo, "show", "main:a.txt"), "1\ntwo");
  assert.equal(run(repo, "worktree", "list").split("\n").length, 4);
  assert.equal(readdirSync(tmpdir()).filter((name) => name.startsWith("crowd-merge-")).length, before);
});
