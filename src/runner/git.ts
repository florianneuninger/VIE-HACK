import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isBranchName } from "../shared/names.ts";
import type { Touched } from "../shared/protocol.ts";
import type { FileChange } from "../shared/types.ts";
import { agentEnv, home } from "./env.ts";

export class GitError extends Error {}

export const lostProject = (folder: string) => `The project folder ${folder} is gone from this computer. If it was moved or renamed, add it again from its new place.`;

interface Options {
  env?: Record<string, string>;
  /** Exit codes that are an answer, not a failure. */
  ok?: number[];
  timeout?: number;
}

export function git(folder: string, args: string[], options: Options = {}): Promise<string> {
  return new Promise((done, fail) => {
    execFile(
      "git",
      args,
      {
        cwd: folder,
        env: agentEnv({ GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes", GIT_EDITOR: "true", LC_ALL: "C", ...options.env }),
        maxBuffer: 64 * 1024 * 1024,
        timeout: options.timeout ?? 60_000,
      },
      (error, stdout, stderr) => {
        if (!error) return done(stdout);
        const code = (error as { code?: unknown }).code;
        if (typeof code === "number" && options.ok?.includes(code)) return done(stdout);
        if (code === "ENOENT" && !existsSync(folder)) return fail(new GitError(`The folder ${folder} is gone.`));
        // A Mac has a "git" that only offers to install the real one.
        if (code === "ENOENT" || /^xcode-select: |^xcrun: error/m.test(stderr)) {
          return fail(new GitError(`Git is not installed on this computer. Install it there with: ${process.platform === "darwin" ? "xcode-select --install" : "sudo apt install git"}`));
        }
        const lost = /not a git repository: \(?(.+?)\/\.git\/worktrees\//.exec(stderr);
        if (lost) return fail(new GitError(lostProject(lost[1]!)));
        const text = (stderr.trim() || stdout.trim() || error.message).split("\n").slice(-6).join("\n");
        fail(new GitError(text.replace(/^(fatal|error): /i, "")));
      },
    );
  });
}

const line = async (folder: string, args: string[], options?: Options) => (await git(folder, args, options)).trim();
const attempt = async (folder: string, args: string[], options?: Options) => line(folder, args, options).catch(() => null);

const turns = new Map<string, Promise<unknown>>();
/** Two merges into one repository at the same moment would trip over each other. The second one waits. */
function inTurn<T>(repo: string, work: () => Promise<T>): Promise<T> {
  const mine = (turns.get(repo) ?? Promise.resolve()).then(work, work);
  const settled = mine.catch(() => {}).then(() => void (turns.get(repo) === settled && turns.delete(repo)));
  turns.set(repo, settled);
  return mine;
}

/** Some people sign every commit. Where nobody is there to unlock the key, an unsigned commit beats lost work. */
async function signedIfPossible(folder: string, args: string[], options: Options, undo?: () => Promise<unknown>): Promise<void> {
  try {
    await git(folder, args, options);
  } catch (error) {
    if (!/failed to sign|signing failed|gpg.*fail|ssh-keygen/i.test((error as Error).message)) throw error;
    await undo?.();
    await git(folder, ["-c", "commit.gpgsign=false", ...args], options);
  }
}

/** Lets one git command use a GitHub token without showing it in the process list or saving it. */
export function withToken(token: string | null): Record<string, string> {
  if (!token) return {};
  return {
    CROWD_GIT_TOKEN: token,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "credential.https://github.com.helper",
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: "credential.https://github.com.helper",
    GIT_CONFIG_VALUE_1: '!f() { test "$1" = get && echo username=x-access-token && echo "password=$CROWD_GIT_TOKEN"; }; f',
  };
}

export async function defaultBranch(repo: string): Promise<string> {
  const remote = await attempt(repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (remote) return remote.replace(/^origin\//, "");
  for (const name of ["main", "master"]) if ((await attempt(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`])) !== null) return name;
  return (await attempt(repo, ["symbolic-ref", "--short", "HEAD"])) ?? "main";
}

/** The home folder and everything above it: too much to be one project. The home folder may be a link to somewhere else. */
export async function holdsHome(folder: string): Promise<boolean> {
  const inside = folder === "/" ? "/" : `${folder}/`;
  return [homedir(), await realpath(homedir()).catch(() => homedir())].some((own) => `${own}/`.startsWith(inside));
}

/**
 * An agent's copy and the project it came from point at each other. After the project was moved, that no longer fits.
 * Only links that lead nowhere are changed: when a project was copied, the agents still belong to the original.
 */
async function relink(repo: string): Promise<void> {
  const own = await attempt(repo, ["rev-parse", "--git-common-dir"]);
  if (!own) return;
  const links = join(await realpath(resolve(repo, own)), "worktrees");
  const work = await realpath(join(home(), "work")).catch(() => null);
  if (!work) return;
  for (const name of await readdir(links).catch(() => [])) {
    const back = (await readFile(join(links, name, "gitdir"), "utf8").catch(() => "")).trim();
    if (!back) continue;
    const link = resolve(links, name, back);
    if (!link.startsWith(work + sep)) continue;
    const to = /^gitdir: (.+)$/m.exec(await readFile(link, "utf8").catch(() => ""))?.[1];
    if (to && !existsSync(resolve(dirname(link), to))) await writeFile(link, `gitdir: ${join(links, name)}\n`);
  }
}

/** The repository an agent's copy was made from. The project may have another folder by now. */
async function cameFrom(folder: string): Promise<string> {
  const list = await git(folder, ["worktree", "list", "--porcelain"]);
  return /^worktree (.+)$/m.exec(list)![1]!;
}

/** Copied here from a remote, not picked by a person. */
export const madeHere = (folder: string) => [join(home(), "projects"), real(join(home(), "projects"))].includes(dirname(folder));
const real = (folder: string) => {
  try {
    return realpathSync(folder);
  } catch {
    return folder;
  }
};

export async function inspect(path: string, init: boolean): Promise<{ path: string; name: string; remote: string | null; defaultBranch: string; root: string | null }> {
  if (!isAbsolute(path)) throw new GitError("Pick a folder by its full path.");
  const info = await stat(path).catch(() => null);
  if (!info?.isDirectory()) throw new GitError("That folder does not exist.");
  let top = await attempt(path, ["rev-parse", "--show-toplevel"]);
  if (!top) {
    if (!init) throw new GitError("That folder has no version history yet. Agents need one, so that every change can be undone.");
    if (await holdsHome(await realpath(path))) throw new GitError("That folder holds everything you have. Pick the folder of one project.");
    await git(path, ["init", "-b", "main"]);
    top = await line(path, ["rev-parse", "--show-toplevel"]);
  }
  if (top.startsWith(join(home(), "work"))) throw new GitError("That is an agent's working copy. Pick the project itself.");
  if ((await attempt(top, ["rev-parse", "--verify", "--quiet", "HEAD"])) === null) {
    if (!init) throw new GitError("That repository has no commits yet. Agents need a first one to start from.");
    // The first commit takes everything, so keep out what never belongs in one.
    if (!existsSync(join(top, ".gitignore"))) await writeFile(join(top, ".gitignore"), "node_modules/\n.venv/\n__pycache__/\ndist/\nbuild/\n.DS_Store\n.env\n.env.*\n!.env.example\n*.pem\n*.key\n");
    await git(top, ["add", "-A"]);
    await git(top, ["commit", "--allow-empty", "-m", "First version"], { env: await author(top, "Crowd Controll") });
  }
  await relink(top);
  const remote = await attempt(top, ["remote", "get-url", "origin"]);
  return {
    path: await realpath(top),
    root: remote ? null : ((await attempt(top, ["rev-list", "--max-parents=0", "HEAD"]))?.split("\n").at(-1) ?? null),
    name: basename(top),
    // Never pass on a password someone left in the address.
    remote: remote ? remote.replace(/^(https?:\/\/)[^/@]*@/, "$1") : null,
    defaultBranch: await defaultBranch(top),
  };
}

/** The address without a password someone left in it, and however it ends. */
const plainAddress = (address: string) => address.trim().replace(/^(https?:\/\/)[^/@]*@/, "$1").replace(/\/+$/, "").replace(/\.git$/, "");

/** New projects are made in a folder on the side and move to their place when they are complete. */
async function aside(): Promise<string> {
  const projects = join(home(), "projects");
  await mkdir(projects, { recursive: true });
  // What a power cut left behind. No copy takes this long.
  for (const name of await readdir(projects)) {
    if (!name.startsWith(".new-")) continue;
    const old = await stat(join(projects, name)).catch(() => null);
    if (old && Date.now() - old.mtimeMs > 60 * 60_000) await rm(join(projects, name), { recursive: true, force: true });
  }
  const folder = join(projects, `.new-${randomUUID()}`);
  await mkdir(folder);
  return folder;
}

/** Folders of removed projects stay, because they hold someone's work. So the name may be taken. */
async function moveIn(folder: string, slug: string): Promise<string> {
  for (let round = 1; ; round += 1) {
    const target = join(home(), "projects", round === 1 ? slug : `${slug}-${round}`);
    if (existsSync(target)) continue;
    try {
      await rename(folder, target);
      return await realpath(target);
    } catch (error) {
      // Someone else was faster.
      if (!["ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
  }
}

/** A complete copy of this very repository from before. */
async function copyOf(remote: string, slug: string): Promise<string | null> {
  for (let round = 1; ; round += 1) {
    const folder = join(home(), "projects", round === 1 ? slug : `${slug}-${round}`);
    if (!existsSync(folder)) return null;
    if (!existsSync(join(folder, ".git"))) continue;
    const origin = await attempt(folder, ["remote", "get-url", "origin"]);
    if (origin && plainAddress(origin) === plainAddress(remote) && (await attempt(folder, ["rev-parse", "--verify", "--quiet", "HEAD"])) !== null) return await realpath(folder);
  }
}

type Made = { path: string; defaultBranch: string };
const underway = new Map<string, Promise<Made>>();

/** Gets a repository onto this computer. Whoever asks for the same one meanwhile gets the same copy. */
export function clone(slug: string, remote: string, token: string | null): Promise<Made> {
  const key = `${slug} ${plainAddress(remote)}`;
  const making = underway.get(key) ?? cloneNow(slug, remote, token).finally(() => underway.delete(key));
  underway.set(key, making);
  return making;
}

/** What Git says when it cannot copy a project, in words that lead somewhere. */
export function whyNoCopy(said: string, remote: string): string {
  const host = /^(?:\w+:\/\/)?(?:[^@/]+@)?([^:/]+)/.exec(remote)?.[1] ?? "that address";
  if (/Host key verification failed/i.test(said)) return `This computer does not know ${host} yet. Run \`ssh -T git@${host}\` there once and answer yes, or use an address that starts with https://.`;
  if (/could not read Username|Authentication failed|Permission denied|Repository not found/i.test(said)) return "There is no such repository, or this computer has no access to it. Check the address, connect GitHub in Settings, or give the computer an SSH key.";
  if (/Could not resolve host(name)?|Failed to connect|Couldn't connect|Connection (refused|timed out|reset)|Network is unreachable/i.test(said)) return `This computer cannot reach ${host}. Check the address and its internet connection.`;
  if (/repository .* not found|does not appear to be a git repository/i.test(said)) return "There is no Git repository at that address.";
  return said;
}

async function cloneNow(slug: string, remote: string, token: string | null): Promise<Made> {
  const before = await copyOf(remote, slug);
  if (before) return { path: before, defaultBranch: await defaultBranch(before) };
  const folder = await aside();
  try {
    await git(dirname(folder), ["clone", "--quiet", "--", remote, folder], { env: withToken(token), timeout: 14 * 60_000 });
    if ((await attempt(folder, ["rev-parse", "--verify", "--quiet", "HEAD"])) === null) {
      throw new GitError("That repository is empty. Push a first commit, then add it again.");
    }
    const path = await moveIn(folder, slug);
    return { path, defaultBranch: await defaultBranch(path) };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw new GitError(whyNoCopy((error as Error).message, remote));
  }
}

/** Git refuses to commit without a name. Use the person's own when there is one. */
async function author(folder: string, name: string): Promise<Record<string, string>> {
  if ((await attempt(folder, ["config", "user.email"])) && (await attempt(folder, ["config", "user.name"]))) return {};
  return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: "agent@crowdcontroll.local", GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: "agent@crowdcontroll.local" };
}

/** The server passes names on that teammates typed. This computer does not take its word for it. */
function checkBranches(...names: string[]): void {
  for (const name of names) if (!isBranchName(name)) throw new GitError(`“${name}” is not a name for a branch. Correct it in the project's settings.`);
}

/** The newest state of the main branch this computer knows: local, or from the remote when that is ahead. */
async function startPoint(repo: string, base: string, token: string | null): Promise<string> {
  const hasRemote = (await attempt(repo, ["remote", "get-url", "origin"])) !== null;
  if (hasRemote) await attempt(repo, ["fetch", "--quiet", "origin", `refs/heads/${base}`], { env: withToken(token), timeout: 25_000 });
  const local = await attempt(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${base}`]);
  const remote = await attempt(repo, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${base}`]);
  if (!local) return remote ?? (await line(repo, ["rev-parse", "HEAD"]));
  if (!remote || local === remote) return local;
  const behind = (await attempt(repo, ["merge-base", "--is-ancestor", local, remote])) !== null;
  return behind ? remote : local;
}

export async function addWorktree(
  repo: string,
  input: { slug: string; branch: string; base: string; token: string | null },
): Promise<{ folder: string; branch: string }> {
  checkBranches(input.base, input.branch);
  const from = await startPoint(repo, input.base, input.token);
  return inTurn(repo, async () => {
    await attempt(repo, ["worktree", "prune"]);
    for (let round = 1; ; round += 1) {
      const branch = round === 1 ? input.branch : `${input.branch}-${round}`;
      const folder = join(home(), "work", input.slug, branch.replaceAll("/", "-"));
      if (existsSync(folder) || (await attempt(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) !== null) continue;
      await mkdir(dirname(folder), { recursive: true });
      await git(repo, ["worktree", "add", "--quiet", "-b", branch, folder, from], { timeout: 5 * 60_000 });
      return { folder: await realpath(folder), branch };
    }
  });
}

export async function removeWorktree(project: string, folder: string, branch: string, keepBranch: boolean): Promise<void> {
  // Only ever delete what was made here.
  const inside = relative(await realpath(join(home(), "work")).catch(() => join(home(), "work")), folder);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) throw new GitError("That folder was not made by Crowd Controll.");
  const repo = await cameFrom(folder).catch(() => project);
  if (existsSync(folder)) {
    // The project's own checks may refuse half-done work. It is kept all the same, and if that fails, so does this.
    if (keepBranch) await commitAll(folder, "Unfinished work", "Crowd Controll", ["--no-verify"]);
    await attempt(repo, ["worktree", "remove", "--force", folder]);
    await rm(folder, { recursive: true, force: true });
  }
  await attempt(repo, ["worktree", "prune"]);
  if (!keepBranch) await attempt(repo, ["branch", "-D", branch]);
}

/** Folders that are needed for a moment. They also go when the program is stopped in the middle of it. */
const moments = new Set<string>();
process.once("exit", () => {
  for (const folder of moments) {
    try {
      // A git that is still running may be writing there.
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
    } catch {
      // The system clears that place now and then.
    }
  }
});

async function forAMoment<T>(name: string, work: (folder: string) => Promise<T>): Promise<T> {
  // In one go, so that no moment is left in which nobody knows of it.
  const folder = realpathSync(mkdtempSync(join(tmpdir(), name)));
  moments.add(folder);
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
    moments.delete(folder);
  }
}

/** Runs `work` with an index that also holds new files, without touching the agent's own index. */
const withEverything = <T>(folder: string, work: (env: Record<string, string>) => Promise<T>): Promise<T> =>
  forAMoment("crowd-index-", async (temp) => {
    const index = join(temp, "index");
    const current = resolve(folder, await line(folder, ["rev-parse", "--git-path", "index"]));
    await copyFile(current, index).catch(() => {});
    const env = { GIT_INDEX_FILE: index };
    await git(folder, ["add", "-A", "--", "."], { env });
    return work(env);
  });

/** Where this branch left the main branch, also after the main branch was merged into it. */
async function forkPoint(folder: string, base: string): Promise<string> {
  checkBranches(base);
  let best: { commit: string; distance: number } | null = null;
  for (const ref of [`refs/heads/${base}`, `refs/remotes/origin/${base}`]) {
    const commit = await attempt(folder, ["merge-base", "HEAD", ref]);
    if (!commit) continue;
    const distance = Number(await line(folder, ["rev-list", "--count", `${commit}..HEAD`]));
    if (!best || distance < best.distance) best = { commit, distance };
  }
  return best?.commit ?? (await line(folder, ["rev-parse", "HEAD"]));
}

export async function touchedFiles(folder: string, base: string): Promise<Touched & { tree: string }> {
  const from = await forkPoint(folder, base);
  return withEverything(folder, async (env) => {
    const out = await git(folder, [...PLAIN, "--numstat", "--no-renames", "-z", from], { env });
    const files = out
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        const [added, removed, ...path] = entry.split("\t");
        return { path: path.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 };
      });
    return { files, tree: await line(folder, ["write-tree"], { env }) };
  });
}

/** People set up git to their taste. What the app reads must look the same everywhere. */
const PLAIN = ["-c", "core.quotePath=false", "diff", "--cached", "--no-color", "--no-ext-diff", "--no-textconv", "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/"];
const literal = (path: string) => `:(literal)${path}`;

const MAX_FILES = 300;
const MAX_PATCH = 200_000;

export async function changes(folder: string, base: string): Promise<{ files: FileChange[]; truncated: boolean }> {
  const from = await forkPoint(folder, base);
  return withEverything(folder, async (env) => {
    const flags = [...PLAIN, "--unified=3", "--find-renames", from];
    const names = (await git(folder, [...flags, "--name-status", "-z"], { env })).split("\0");
    const counts = (await git(folder, [...flags, "--numstat", "-z"], { env })).split("\0");
    const byPath = new Map<string, { added: number; removed: number; binary: boolean }>();
    for (let at = 0; at < counts.length; at += 1) {
      const [added, removed, ...path] = counts[at]!.split("\t");
      if (added === undefined || removed === undefined) continue;
      // A rename has an empty path here, followed by the old and the new one.
      const name = path.join("\t") || counts[(at += 2)]!;
      byPath.set(name, { added: Number(added) || 0, removed: Number(removed) || 0, binary: added === "-" });
    }
    const files: FileChange[] = [];
    for (let at = 0; at < names.length && names[at]; at += 1) {
      const code = names[at]![0]!;
      const old = names[(at += 1)]!;
      const path = code === "R" || code === "C" ? names[(at += 1)]! : old;
      const count = byPath.get(path) ?? { added: 0, removed: 0, binary: false };
      files.push({
        path,
        ...(old !== path && { was: old }),
        status: code === "A" || code === "C" ? "added" : code === "D" ? "deleted" : code === "R" ? "renamed" : "modified",
        added: count.added,
        removed: count.removed,
        patch: null,
      });
      if (files.length > MAX_FILES || count.binary) continue;
      const patch = await git(folder, [...flags, "--", ...(old === path ? [path] : [old, path]).map(literal)], { env });
      if (patch.length <= MAX_PATCH) files.at(-1)!.patch = patch;
    }
    return { files: files.slice(0, MAX_FILES), truncated: files.length > MAX_FILES };
  });
}

function inside(folder: string, path: string): string {
  const full = resolve(folder, path);
  const rest = relative(folder, full);
  if (!rest || rest.startsWith("..") || isAbsolute(rest)) throw new GitError("That path is outside the project.");
  return rest;
}

export async function revert(folder: string, base: string, path: string): Promise<void> {
  const clean = inside(folder, path);
  const from = await forkPoint(folder, base);
  if ((await attempt(folder, ["cat-file", "-e", `${from}:${clean}`])) !== null) await git(folder, ["checkout", from, "--", literal(clean)]);
  else {
    // Behind a link are files that do not belong to the project.
    for (let parent = dirname(clean); parent !== "."; parent = dirname(parent)) {
      if ((await lstat(join(folder, parent)).catch(() => null))?.isSymbolicLink()) throw new GitError("That path is outside the project.");
    }
    await attempt(folder, ["rm", "--cached", "--quiet", "--ignore-unmatch", "--", literal(clean)]);
    await rm(join(folder, clean), { recursive: true, force: true });
  }
}

async function commitAll(folder: string, message: string, name: string, flags: string[] = []): Promise<boolean> {
  await git(folder, ["add", "-A"]);
  if ((await attempt(folder, ["diff", "--cached", "--quiet"])) !== null) return false;
  await signedIfPossible(folder, ["commit", "--quiet", ...flags, "-m", message], { env: await author(folder, name), timeout: 5 * 60_000 });
  return true;
}

const agentName = (branch: string) => {
  const first = branch.split("/")[0]!;
  return first.charAt(0).toUpperCase() + first.slice(1);
};

export async function push(input: { folder: string; branch: string; base: string; remote: string; message: string; token: string | null }): Promise<{ commits: number; pushed: boolean; head: string; tree: string }> {
  checkBranches(input.base, input.branch);
  await commitAll(input.folder, input.message, agentName(input.branch));
  const commits = Number(await line(input.folder, ["rev-list", "--count", `${await forkPoint(input.folder, input.base)}..HEAD`]));
  let pushed = false;
  if (commits > 0) {
    // A line that starts with "=" means the other side already had it.
    const said = await git(input.folder, ["push", "--porcelain", input.remote, `HEAD:refs/heads/${input.branch}`], { env: withToken(input.token), timeout: 110_000 }).catch((error: Error) => {
      if (/\[rejected\]|fetch first|non-fast-forward/i.test(error.message)) {
        throw new GitError(`Someone added commits to this pull request on GitHub. Tell the agent to run \`git pull ${input.remote} ${input.branch}\`, look at the result, then try again.`);
      }
      if (!/could not read Username|Invalid username or token|Authentication failed|Permission|denied|not found/i.test(error.message)) throw error;
      throw new GitError(
        input.token
          ? "GitHub does not let your login push to this repository. Ask its owner for write access, or connect GitHub again in Settings."
          : "This computer belongs to a teammate, so your GitHub login stays away from it, and its own git login may not push there. Its owner can run `gh auth setup-git` on it.",
      );
    });
    pushed = !/^=\t/m.test(said);
  }
  return { commits, pushed, head: await line(input.folder, ["rev-parse", "HEAD"]), tree: await line(input.folder, ["rev-parse", "HEAD^{tree}"]) };
}

/** The folder that has this branch open, if any. That need not be the project's own folder. */
async function whereOpen(repo: string, branch: string): Promise<string | null> {
  // Without "-z", which Git only knows since 2.36.
  const list = await git(repo, ["worktree", "list", "--porcelain"]);
  for (const entry of list.split("\n\n")) {
    const lines = entry.split("\n");
    const folder = lines.find((item) => item.startsWith("worktree "))?.slice(9);
    if (folder && lines.includes(`branch refs/heads/${branch}`) && existsSync(folder)) return folder;
  }
  return null;
}

/** Someone who is resolving a conflict by hand must not lose that because an agent's work arrives. */
async function notInterrupting(repo: string, base: string, open: string | null): Promise<void> {
  if (open) {
    const own = await line(open, ["rev-parse", "--absolute-git-dir"]);
    for (const [file, what] of [["MERGE_HEAD", "a merge"], ["CHERRY_PICK_HEAD", "a cherry-pick"], ["REVERT_HEAD", "a revert"]] as const) {
      if (existsSync(join(own, file))) throw new GitError(`You are in the middle of ${what} in ${open}. Finish it, then merge this.`);
    }
  }
  // While a branch is being rebased, git does not say that it is open anywhere.
  const common = resolve(repo, await line(repo, ["rev-parse", "--git-common-dir"]));
  const others = await readdir(join(common, "worktrees")).catch(() => []);
  for (const place of [common, ...others.map((name) => join(common, "worktrees", name))]) {
    for (const kind of ["rebase-merge", "rebase-apply"]) {
      const branch = await readFile(join(place, kind, "head-name"), "utf8").catch(() => "");
      if (branch.trim() === `refs/heads/${base}`) throw new GitError(`You are in the middle of a rebase of ${base}. Finish it, then merge this.`);
    }
  }
}

/** "2.43" as 2043, so that versions can be compared. Null without Git. */
export async function gitVersion(): Promise<number | null> {
  const found = /(\d+)\.(\d+)/.exec((await attempt(homedir(), ["--version"])) ?? "");
  return found ? Number(found[1]) * 1000 + Number(found[2]) : null;
}

/** The "git" a Mac comes with opens a window that offers to install the real one. Asking for the tools behind it does not. */
const macTools = () => new Promise<boolean>((done) => execFile("/usr/bin/xcode-select", ["-p"], (error) => done(!error)));

export async function hasGit(tools = macTools): Promise<boolean> {
  const first = agentEnv().PATH!.split(delimiter).map((folder) => join(folder, "git")).find((file) => existsSync(file));
  if (process.platform === "darwin" && first === "/usr/bin/git" && !(await tools())) return false;
  return (await gitVersion()) !== null;
}

/** What a merge would give, without touching anyone's folder. */
async function dryRun(repo: string, base: string, branch: string, env: Record<string, string>): Promise<{ tree: string; conflicts: string[] }> {
  if (((await gitVersion()) ?? 0) >= 2038) {
    const [tree = "", ...conflicts] = (await git(repo, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", base, branch], { ok: [1] })).split("\0").filter(Boolean);
    return { tree, conflicts };
  }
  // Older Git, as on Ubuntu 22.04, needs a folder for that.
  try {
    return await forAMoment("crowd-merge-", async (folder) => {
      await git(repo, ["worktree", "add", "--quiet", "--detach", folder, base], { timeout: 5 * 60_000 });
      await git(folder, ["merge", "--no-commit", "--no-ff", "--quiet", branch], { env, ok: [1], timeout: 5 * 60_000 });
      const conflicts = (await git(folder, ["diff", "--name-only", "--diff-filter=U", "-z"])).split("\0").filter(Boolean);
      return { tree: conflicts.length > 0 ? "" : await line(folder, ["write-tree"]), conflicts };
    });
  } finally {
    await attempt(repo, ["worktree", "prune"]);
  }
}

export async function merge(input: MergeInput): Promise<{ commit: string }> {
  const repo = await cameFrom(input.folder);
  return inTurn(repo, () => mergeNow({ ...input, repo }));
}

interface MergeInput {
  folder: string;
  branch: string;
  base: string;
  repo: string;
  message: string;
  token: string | null;
}

async function mergeNow(input: MergeInput): Promise<{ commit: string }> {
  const { repo, branch, base } = input;
  checkBranches(base, branch);
  const open = await whereOpen(repo, base);
  await notInterrupting(repo, base, open);
  await commitAll(input.folder, input.message, agentName(branch));
  const env = await author(repo, "Crowd Controll");
  const baseRef = `refs/heads/${base}`;
  const before = await line(repo, ["rev-parse", baseRef]);
  if ((await attempt(repo, ["merge-base", "--is-ancestor", branch, baseRef])) !== null) throw new GitError("There is nothing new to merge.");
  const message = `${input.message}\n\nBy ${agentName(branch)}, from ${branch}`;
  // A dry run first, so a conflict never leaves half a merge in someone's folder.
  const { tree, conflicts } = await dryRun(repo, baseRef, `refs/heads/${branch}`, env);
  if (conflicts.length > 0) {
    throw new GitError(`CONFLICT ${base} changed the same lines since this work started: ${conflicts.slice(0, 5).join(", ")}${conflicts.length > 5 ? "…" : ""}`);
  }
  if (open) {
    try {
      await signedIfPossible(open, ["merge", "--no-ff", "--quiet", "-m", message, branch], { env, timeout: 5 * 60_000 }, () => attempt(open, ["merge", "--abort"]));
    } catch (error) {
      // There was no other merge going on here, so this can only take back our own.
      await attempt(open, ["merge", "--abort"]);
      if (/local changes|untracked working tree/i.test((error as Error).message)) {
        throw new GitError(`You have unsaved changes in ${open} to files this work also changes. Commit or stash them, then merge again.`);
      }
      throw error;
    }
  } else {
    // No folder has the main branch open. Move it without touching any files.
    const commit = await line(repo, ["commit-tree", tree, "-p", before, "-p", branch, "-m", message], { env });
    await git(repo, ["update-ref", baseRef, commit, before]);
  }
  // Nobody sits in front of a clone made here, so its result has to travel on.
  if (repo.startsWith(await realpath(join(home(), "projects")).catch(() => "\0")) && (await attempt(repo, ["remote", "get-url", "origin"])) !== null) {
    try {
      await git(repo, ["push", "origin", `${baseRef}:${baseRef}`], { env: withToken(input.token), timeout: 110_000 });
    } catch (error) {
      if (open) await attempt(open, ["reset", "--keep", before]);
      else await attempt(repo, ["update-ref", baseRef, before]);
      throw new GitError(`The merge worked, but the remote refused it, so it was taken back. ${(error as Error).message}`);
    }
  }
  return { commit: await line(repo, ["rev-parse", baseRef]) };
}

export async function listFiles(folder: string): Promise<string[]> {
  const out = await git(folder, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return [...new Set(out.split("\0").filter(Boolean))].slice(0, 20_000);
}

/** Where a file of the project really is, or null. A link may point outside, and that is not shown. */
async function locate(folder: string, path: string): Promise<string | null> {
  const root = await realpath(folder);
  const full = await realpath(join(root, inside(root, path))).catch(() => null);
  return !full || relative(root, full).startsWith("..") ? null : full;
}

const SHOWN = 6 * 1024 * 1024;

export async function fileNow(folder: string, path: string): Promise<Buffer | null> {
  const full = await locate(folder, path);
  return full && (await stat(full)).size <= SHOWN ? readFile(full) : null;
}

export async function fileBefore(folder: string, base: string, path: string): Promise<Buffer | null> {
  const name = `${await forkPoint(folder, base)}:${inside(folder, path)}`;
  if (!(Number(await attempt(folder, ["cat-file", "-s", name])) <= SHOWN)) return null;
  return new Promise((done) => execFile("git", ["cat-file", "blob", name], { cwd: folder, env: agentEnv(), encoding: "buffer", maxBuffer: SHOWN + 1024, timeout: 20_000 }, (error, bytes) => done(error ? null : bytes)));
}

export async function readDoc(folder: string, path: string): Promise<string> {
  const full = await locate(folder, path);
  if (!full) throw new GitError("That file does not exist.");
  if ((await stat(full)).size > 2 * 1024 * 1024) throw new GitError("That file is too large to show here.");
  return readFile(full, "utf8");
}

export async function sample(slug: string): Promise<Made> {
  const { SAMPLE_FILES } = await import("./sample.ts");
  const folder = await aside();
  for (const [path, text] of Object.entries(SAMPLE_FILES)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  }
  const { defaultBranch } = await inspect(folder, true);
  return { path: await moveIn(folder, slug), defaultBranch };
}
