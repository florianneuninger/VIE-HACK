import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { changedFiles, createAgentWorktree, removeAgentWorktree } from "./worktree";

const exec = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", args, {
    cwd,
    env: { ...process.env, GIT_AUTHOR_NAME: "Vie Test", GIT_AUTHOR_EMAIL: "vie@example.com", GIT_COMMITTER_NAME: "Vie Test", GIT_COMMITTER_EMAIL: "vie@example.com" },
  });
  return stdout.trim();
}

test("each agent gets a branch and worktree, and main stays untouched", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-git-"));
  const repo = path.join(dir, "repo");
  const root = path.join(dir, "worktrees");
  await git(dir, ["init", "-b", "main", repo]);
  await writeFile(path.join(repo, "README.md"), "# Demo\n");
  await git(repo, ["add", "README.md"]);
  await git(repo, ["commit", "-m", "initial"]);
  try {
    const created = await createAgentWorktree({
      repoPath: repo,
      agentId: "agt_test",
      kind: "claude-code",
      baseBranch: "main",
      worktreesRoot: root,
    });
    assert.equal(created.branch, "agent/claude-code/agt_test");
    assert.equal(await git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]), "main");
    assert.equal(await git(created.worktreePath, ["rev-parse", "--abbrev-ref", "HEAD"]), created.branch);
    await writeFile(path.join(created.worktreePath, "NOTES.md"), "agent only\n");
    await git(created.worktreePath, ["add", "NOTES.md"]);
    await git(created.worktreePath, ["commit", "-m", "notes"]);
    assert.deepEqual(await changedFiles(repo, "main", created.branch), ["NOTES.md"]);
    const mainReadme = await git(repo, ["status", "--porcelain"]);
    assert.equal(mainReadme, "");
    await removeAgentWorktree(repo, created.worktreePath, created.branch);
    await assert.rejects(() => git(repo, ["rev-parse", "--verify", created.branch]));
    assert.equal(await git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]), "main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
