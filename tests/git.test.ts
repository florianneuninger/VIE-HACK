/** Everything that touches someone's repository, on real repositories. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import * as git from "../src/runner/git.ts";
import { findRepos } from "../src/runner/link.ts";
import { isBranchName } from "../src/shared/names.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "crowd-git-")));
process.env.CROWD_HOME = join(base, "home");
after(() => rmSync(base, { recursive: true, force: true }));

let repo = "";
let round = 0;
const run = (folder: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: folder, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" } }).trim();
beforeEach(() => {
  repo = join(base, `repo-${(round += 1)}`);
  mkdirSync(repo);
  run(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "one\ntwo\nthree\n");
  run(repo, "add", "-A");
  run(repo, "commit", "-q", "-m", "first");
});
const copy = (branch: string) => git.addWorktree(repo, { slug: `p${round}`, branch, base: "main", token: null });

test("an agent's changes include new files and leave its index alone", async () => {
  const { folder } = await copy("wren/task");
  writeFileSync(join(folder, "a.txt"), "one\n2\nthree\n");
  writeFileSync(join(folder, "new file.txt"), "hello\n");
  const { files } = await git.changes(folder, "main");
  assert.deepEqual(files.map((file) => [file.path, file.status, file.added, file.removed]), [["a.txt", "modified", 1, 1], ["new file.txt", "added", 1, 0]]);
  assert.equal(run(folder, "diff", "--cached", "--name-only"), "");
  await git.revert(folder, "main", "a.txt");
  await git.revert(folder, "main", "new file.txt");
  assert.equal((await git.changes(folder, "main")).files.length, 0);
  assert.equal(existsSync(join(folder, "new file.txt")), false);
});

test("stopping in the middle of looking at changes leaves nothing behind", async () => {
  const { folder } = await copy("wren/task");
  const temp = join(base, "temp");
  mkdirSync(temp);
  const script = `
    import { readdirSync } from "node:fs";
    const git = await import(${JSON.stringify(new URL("../src/runner/git.ts", import.meta.url).href)});
    git.changes(${JSON.stringify(folder)}, "main").then(() => process.exit(3));
    setInterval(() => readdirSync(${JSON.stringify(temp)}).some((name) => name.startsWith("crowd-")) && process.exit(7), 0);`;
  assert.throws(() => execFileSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], { env: { ...process.env, TMPDIR: temp }, stdio: "ignore" }), { status: 7 });
  assert.deepEqual(readdirSync(temp).filter((name) => name.startsWith("crowd-")), []);
});

test("merging moves the main branch and never someone's open edits", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  writeFileSync(join(repo, "a.txt"), "my own edit\n");
  await git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null });
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "b\n");
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "my own edit\n");
  assert.match(run(repo, "log", "-1", "--format=%B"), /Add b\n\nBy Wren, from wren\/task/);
});

test("merging works while another branch is open in that folder", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  run(repo, "switch", "-q", "-c", "mine");
  await git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null });
  assert.equal(existsSync(join(repo, "b.txt")), false);
  assert.equal(run(repo, "show", "main:b.txt"), "b");
});

test("a conflict is found before anything changes", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "a.txt"), "ONE\ntwo\nthree\n");
  writeFileSync(join(repo, "a.txt"), "uno\ntwo\nthree\n");
  run(repo, "commit", "-qam", "theirs");
  const before = run(repo, "rev-parse", "main");
  await assert.rejects(git.merge({ folder, branch, base: "main", repo, message: "x", token: null }), /^Error: CONFLICT main changed the same lines.*a\.txt|CONFLICT/);
  assert.equal(run(repo, "rev-parse", "main"), before);
  assert.equal(run(repo, "status", "--porcelain"), "");
});

test("only working copies made here can be removed", async () => {
  await assert.rejects(git.removeWorktree(repo, repo, "main", false), /not made by/);
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  await git.removeWorktree(repo, folder, branch, true);
  assert.equal(existsSync(folder), false);
  assert.equal(run(repo, "show", "wren/task:b.txt"), "b", "unfinished work is kept on its branch");
});

test("two agents never share a branch", async () => {
  const one = await copy("wren/task");
  const two = await copy("wren/task");
  assert.equal(two.branch, "wren/task-2");
  assert.notEqual(one.folder, two.folder);
});

test("a plain folder becomes a project without its secrets", async () => {
  const plain = join(base, "plain");
  mkdirSync(plain);
  writeFileSync(join(plain, "app.js"), "1\n");
  writeFileSync(join(plain, ".env"), "KEY=secret\n");
  await assert.rejects(git.inspect(plain, false), /no version history/);
  await git.inspect(plain, true);
  assert.deepEqual(run(plain, "ls-files").split("\n"), [".gitignore", "app.js"]);
  await assert.rejects(git.inspect(homedir(), true), /everything you have|agent's working copy|no version history/);
});

test("projects are found near home, last used first, without worktrees", async () => {
  const home = join(base, "someone");
  for (const [index, path] of ["Work/old", "Work/new", "Documents/private", "node_modules/dep"].entries()) {
    mkdirSync(join(home, path), { recursive: true });
    run(join(home, path), "init", "-q");
    writeFileSync(join(home, path, "x"), "x");
    run(join(home, path), "add", "-A");
    execFileSync("touch", ["-t", `20260101000${index}`, join(home, path, ".git", "index")]);
  }
  mkdirSync(join(home, "Work/tree"));
  writeFileSync(join(home, "Work/tree/.git"), "gitdir: elsewhere\n");
  assert.deepEqual((await findRepos(home)).map((item) => `${item.near}/${item.name}`), ["~/Work/new", "~/Work/old"]);
});

// ------------------------------------------------------------------ bad days

test("a merge you are in the middle of is left alone", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  run(repo, "switch", "-q", "-c", "mine");
  writeFileSync(join(repo, "a.txt"), "mine\n");
  run(repo, "commit", "-qam", "mine");
  run(repo, "switch", "-q", "main");
  writeFileSync(join(repo, "a.txt"), "theirs\n");
  run(repo, "commit", "-qam", "theirs");
  assert.throws(() => run(repo, "merge", "mine"));
  writeFileSync(join(repo, "a.txt"), "worked out by hand\n");
  run(repo, "add", "a.txt");
  await assert.rejects(git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null }), /in the middle of/);
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "worked out by hand\n");
  run(repo, "commit", "-qm", "done");
  await git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null });
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "worked out by hand\n");
});

test("nothing is merged under a rebase", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  run(repo, "switch", "-q", "-c", "other");
  writeFileSync(join(repo, "a.txt"), "other\n");
  run(repo, "commit", "-qam", "other");
  run(repo, "switch", "-q", "main");
  writeFileSync(join(repo, "a.txt"), "main\n");
  run(repo, "commit", "-qam", "main");
  assert.throws(() => run(repo, "rebase", "other"));
  const before = run(repo, "rev-parse", "main");
  await assert.rejects(git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null }), /in the middle of/);
  assert.equal(run(repo, "rev-parse", "main"), before);
});

test("the main branch may be open in another folder", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  run(repo, "switch", "-q", "-c", "mine");
  const second = `${repo}-second`;
  run(repo, "worktree", "add", "-q", second, "main");
  await git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null });
  // Otherwise that folder would look as if someone had undone the merge.
  assert.equal(run(second, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(second, "b.txt"), "utf8"), "b\n");
});

test("several merges at once all arrive", async () => {
  const all = [];
  for (let i = 0; i < 6; i += 1) {
    const made = await copy(`wren/task-${i}`);
    writeFileSync(join(made.folder, `new-${i}.txt`), `${i}\n`);
    all.push(made);
  }
  await Promise.all(all.map(({ folder, branch }, i) => git.merge({ folder, branch, base: "main", repo, message: `Add ${i}`, token: null })));
  for (let i = 0; i < 6; i += 1) assert.equal(readFileSync(join(repo, `new-${i}.txt`), "utf8"), `${i}\n`);
  assert.equal(run(repo, "status", "--porcelain"), "");
});

test("work is kept even when a commit hook refuses it", async () => {
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(repo, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'lint: no' >&2\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(folder, "b.txt"), "half done\n");
  await assert.rejects(git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null }), /lint: no/);
  await git.removeWorktree(repo, folder, branch, true);
  assert.equal(run(repo, "show", `${branch}:b.txt`), "half done");
});

test("a signature nobody can give does not block an agent's work", async () => {
  const { folder, branch } = await copy("wren/task");
  run(repo, "config", "commit.gpgsign", "true");
  run(repo, "config", "gpg.program", "/usr/bin/false");
  writeFileSync(join(folder, "b.txt"), "b\n");
  await git.merge({ folder, branch, base: "main", repo, message: "Add b", token: null });
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "b\n");
});

test("changes read the same with any git settings and any file name", async () => {
  run(repo, "config", "diff.noprefix", "true");
  run(repo, "config", "diff.mnemonicPrefix", "true");
  run(repo, "config", "color.ui", "always");
  const { folder } = await copy("wren/task");
  const names = ["für später.txt", "app/[slug]/page.tsx", "app/s/page.tsx", "-dash.txt", "a \"quote\".txt", "tab\there.txt"];
  for (const name of names) {
    mkdirSync(join(folder, name, ".."), { recursive: true });
    writeFileSync(join(folder, name), "hello\n");
  }
  const { files } = await git.changes(folder, "main");
  assert.deepEqual(files.map((file) => file.path).sort(), [...names].sort());
  for (const file of files) {
    assert.equal(file.added, 1);
    assert.equal(file.patch!.match(/^diff --git/gm)!.length, 1, file.path);
    assert.match(file.patch!, /^diff --git "?a\/.* "?b\//, file.path);
  }
  assert.ok(files.find((file) => file.path === "für später.txt")!.patch!.includes("+++ b/für später.txt"));
  for (const name of names) await git.revert(folder, "main", name);
  assert.equal(run(folder, "status", "--porcelain"), "");
});

test("a link in a project does not lead out of it", async () => {
  const secret = join(base, `secret-${round}`);
  mkdirSync(secret);
  writeFileSync(join(secret, "key.md"), "secret\n");
  symlinkSync(secret, join(repo, "docs"));
  symlinkSync(join(secret, "key.md"), join(repo, "notes.md"));
  run(repo, "add", "-A");
  run(repo, "commit", "-qm", "links");
  await assert.rejects(git.readDoc(repo, "docs/key.md"));
  await assert.rejects(git.readDoc(repo, "notes.md"));
  const { folder } = await copy("wren/task");
  await assert.rejects(git.revert(folder, "main", "docs/key.md"));
  assert.ok(existsSync(join(secret, "key.md")));
});

test("a name for the main branch cannot carry orders for this computer", async () => {
  const hub = join(base, `hub-${round}`);
  run(repo, "branch", "evil");
  run(base, "clone", "-q", "--bare", repo, hub);
  run(repo, "remote", "add", "origin", hub);
  run(repo, "branch", "release");
  run(repo, "commit", "-q", "--allow-empty", "-m", "second");
  run(repo, "push", "-q", "origin", "main:evil");
  const before = run(repo, "rev-parse", "release");
  const mark = join(base, `ran-${round}`);
  const { folder, branch } = await copy("wren/task");
  writeFileSync(join(folder, "b.txt"), "b\n");
  for (const name of ["+refs/heads/evil:refs/heads/release", `--upload-pack=touch ${mark};git-upload-pack`, `--receive-pack=touch ${mark};git-receive-pack`, "main:release", ""]) {
    const refused = { message: /is not a name for a branch/ };
    await assert.rejects(git.addWorktree(repo, { slug: `p${round}`, branch: "wren/other", base: name, token: null }), refused, name);
    await assert.rejects(git.changes(folder, name), refused, name);
    await assert.rejects(git.merge({ folder, branch, base: name, repo, message: "x", token: null }), refused, name);
    await assert.rejects(git.push({ folder, branch, base: name, remote: hub, message: "x", token: null }), refused, name);
  }
  assert.equal(run(repo, "rev-parse", "release"), before);
  assert.equal(existsSync(mark), false);
});

test("branch names are judged the way git does", () => {
  const names = ["main", "feature/tide-clock", "größe", "日本", "v1.2", "a+b", "+a", "a@b", "x{y}", "a'b", "$(x)", "-a", "--upload-pack=x", "a:b", "a b", "a..b", "a~1", "a^", "a?", "a*", "a[b", "a\\b", "@{x", "a@{1}", ".a", "a/.b", "a.lock", "a.lock/b", "a.", "/a", "a/", "a//b", "a\tb", "a\x7fb"];
  for (const name of names) {
    let git = true;
    try {
      execFileSync("git", ["check-ref-format", "--branch", name], { cwd: tmpdir(), stdio: "ignore" });
    } catch {
      git = false;
    }
    assert.equal(isBranchName(name), git, name);
  }
  // Git would allow this one, and elsewhere read it as "where I am now".
  assert.equal(isBranchName("@"), false);
});

/** A repository to copy from, with one file that tells which one it is. */
function source(name: string): string {
  const folder = join(base, `${name}-${round}`);
  mkdirSync(folder);
  run(folder, "init", "-q", "-b", "main");
  writeFileSync(join(folder, "who.txt"), name);
  run(folder, "add", "-A");
  run(folder, "commit", "-q", "-m", name);
  return folder;
}
const who = (folder: string) => readFileSync(join(folder, "who.txt"), "utf8");

test("a project never gets the folder another one with the same name left behind", async () => {
  const [one, two] = [source("one"), source("two")];
  const first = await git.clone("app", one, null);
  assert.equal(who(first.path), "one");
  const second = await git.clone("app", two, null);
  assert.equal(who(second.path), "two");
  assert.notEqual(second.path, first.path);
  // The same one again finds what is already there.
  assert.equal((await git.clone("app", one, null)).path, first.path);
  assert.equal((await git.clone("app", two, null)).path, second.path);
});

test("a copy that was cut off is made again, and two at once share one", async () => {
  const one = source("whole");
  // What is left when the power goes while Git is copying.
  const half = join(process.env.CROWD_HOME!, "projects", "cut");
  mkdirSync(half, { recursive: true });
  run(half, "init", "-q");
  run(half, "remote", "add", "origin", one);
  const made = await git.clone("cut", one, null);
  assert.equal(who(made.path), "whole");
  const twins = await Promise.all([git.clone("twin", one, null), git.clone("twin", one, null)]);
  assert.deepEqual(twins.map((twin) => twin.path), [twins[0]!.path, twins[0]!.path]);
  assert.equal(who(twins[0]!.path), "whole");
  await assert.rejects(git.clone("nowhere", join(base, "not-there"), null));
  assert.deepEqual(readdirSync(join(process.env.CROWD_HOME!, "projects")).filter((name) => name.startsWith(".") || name === "nowhere"), []);
});

test("every example project starts fresh, also two at once", async () => {
  const [one, two] = await Promise.all([git.sample("tide-clock"), git.sample("tide-clock")]);
  assert.notEqual(one.path, two.path);
  writeFileSync(join(one.path, "clock.js"), "// changed\n");
  run(one.path, "commit", "-qam", "merged work");
  const three = await git.sample("tide-clock");
  assert.equal(new Set([one.path, two.path, three.path]).size, 3);
  assert.equal(run(three.path, "status", "--porcelain"), "");
  assert.equal(run(three.path, "log", "--oneline").split("\n").length, 1);
});

test("when a project cannot be copied, the reason leads somewhere", async () => {
  await assert.rejects(git.clone("nowhere", "http://127.0.0.1:1/x.git", null), { message: "This computer cannot reach 127.0.0.1. Check the address and its internet connection." });
  await assert.rejects(git.clone("nothing", `file://${tmpdir()}/nothing-here.git`, null), { message: "There is no Git repository at that address." });
  // Word for word what Git and SSH print.
  const cases = {
    "Host key verification failed.\nfatal: Could not read from remote repository.": /does not know github\.com yet\. Run `ssh -T git@github\.com`/,
    "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.": /no access to it/,
    "could not read Username for 'https://github.com': terminal prompts disabled": /no access to it/,
    "ssh: Could not resolve hostname github.com: nodename nor servname provided, or not known": /cannot reach github\.com/,
    "unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com": /cannot reach github\.com/,
    "repository 'https://github.com/a/b.git/' not found": /no Git repository at that address/,
    "write error: No space left on device": /^write error: No space left on device$/,
  };
  for (const [said, expected] of Object.entries(cases)) {
    assert.match(git.whyNoCopy(said, "git@github.com:a/b.git"), expected);
    assert.match(git.whyNoCopy(said, "https://someone@github.com/a/b.git"), expected);
  }
});
