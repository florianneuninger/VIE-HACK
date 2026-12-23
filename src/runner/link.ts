/** The line to the server. Opens it, keeps it open, and never loses the order of reports. */
import { randomUUID } from "node:crypto";
import { hostname, homedir } from "node:os";
import { readdir, realpath, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { FolderListing, Method, Methods, Numbered, Order, Report, Reports } from "../shared/protocol.ts";
import { agentEnv, BUILD, VERSION } from "./env.ts";
import * as git from "./git.ts";
import { probe } from "./harnesses.ts";
import { waysToStart } from "./trial.ts";
import { Work } from "./work.ts";
import { execFile } from "node:child_process";

export class Unlinked extends Error {}

/** macOS asks the person before a program may look into these. Nobody expects that question here. */
const LEAVE_ALONE = new Set(["Applications", "Desktop", "Documents", "Downloads", "Library", "Movies", "Music", "Pictures", "Public", "node_modules", "vendor", "dist", "build", "target", "venv"]);
const FOUND_MAX = 30;

/** Looks a few folders deep for Git projects. Stops early, a slow answer helps nobody. */
export async function findRepos(home: string, limit = { ms: 1500, folders: 4000, depth: 4 }): Promise<NonNullable<FolderListing["found"]>> {
  const until = Date.now() + limit.ms;
  const found: { path: string; at: number }[] = [];
  let level = [home];
  let seen = 0;
  for (let depth = 0; depth < limit.depth && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (let from = 0; from < level.length && seen < limit.folders && Date.now() < until; from += 32) {
      const batch = level.slice(from, from + 32);
      seen += batch.length;
      await Promise.all(
        batch.map(async (folder) => {
          const names = await readdir(folder, { withFileTypes: true }).catch(() => []);
          for (const entry of names) {
            if (!entry.isDirectory() || entry.name.startsWith(".") || LEAVE_ALONE.has(entry.name)) continue;
            const full = join(folder, entry.name);
            // In a worktree .git is a file. Only the project itself counts.
            const git = await stat(join(full, ".git")).catch(() => null);
            if (git === null) next.push(full);
            else if (git.isDirectory()) found.push({ path: full, at: (await stat(join(full, ".git", "index")).catch(() => git)).mtimeMs });
          }
        }),
      );
    }
    level = next;
  }
  return found
    .sort((a, b) => b.at - a.at)
    .slice(0, FOUND_MAX)
    .map(({ path }) => ({ name: basename(path), path, near: dirname(path).replace(home, "~") }));
}

async function browse(path: string | null): Promise<FolderListing> {
  const folder = await realpath(resolve(path ?? homedir()));
  const names = await readdir(folder, { withFileTypes: true });
  const entries = await Promise.all(
    names
      .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules")
      .map(async (entry) => {
        const full = join(folder, entry.name);
        const directory = entry.isDirectory() || (entry.isSymbolicLink() && (await stat(full).then((info) => info.isDirectory(), () => false)));
        return directory ? { name: entry.name, path: full, repo: existsSync(join(full, ".git")) } : null;
      }),
  );
  return {
    path: folder,
    parent: dirname(folder) === folder ? null : dirname(folder),
    entries: entries.filter((entry) => entry !== null).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    repo: existsSync(join(folder, ".git")),
    broad: await git.holdsHome(folder),
    ...(path === null && { found: await findRepos(folder) }),
  };
}

async function waitForGit(over: () => boolean): Promise<boolean> {
  while (!over()) {
    if (await git.hasGit()) return true;
    await new Promise((done) => setTimeout(done, 3000).unref());
  }
  return false;
}

/** These need the agents that run here. The others only need the disk. */
type WithAgents = "commands" | "aside" | "gauge";
const methods: { [M in Exclude<Method, WithAgents>]: (params: Methods[M]["params"]) => Promise<Methods[M]["result"]> } = {
  probe: async ({ custom }) => ({ harnesses: await probe(custom), git: await git.hasGit() }),
  browse: ({ path }) => browse(path),
  inspect: async ({ path, init, known }) => ({ ...(await git.inspect(path, init)), gone: (known ?? []).filter((folder) => !existsSync(folder)) }),
  clone: ({ slug, remote, token }) => git.clone(slug, remote, token),
  sample: ({ slug }) => git.sample(slug),
  changes: ({ folder, base }) => git.changes(folder, base),
  revert: async ({ folder, base, path }) => (await git.revert(folder, base, path), git.touchedFiles(folder, base)),
  picture: async ({ folder, base, path, before }) => ({ data: (await (before ? git.fileBefore(folder, base, path) : git.fileNow(folder, path)))?.toString("base64") ?? null }),
  push: (params) => git.push(params),
  merge: (params) => git.merge(params),
  cleanup: async ({ repo, folder, branch, keepBranch }) => (await git.removeWorktree(repo, folder, branch, keepBranch), {}),
  files: async ({ folder }) => ({ files: await git.listFiles(folder) }),
  readDoc: async ({ folder, path }) => ({ text: await git.readDoc(folder, path) }),
  ways: async ({ folder }) => ({ commands: await waysToStart(folder) }),
  githubToken: () =>
    new Promise((done, fail) => {
      execFile("gh", ["auth", "token"], { env: agentEnv(), timeout: 10_000 }, (error, stdout) => {
        const token = stdout?.trim();
        if (error || !token) fail(new Error("The GitHub program `gh` is not signed in on this computer. Run `gh auth login` there, or paste a token instead."));
        else done({ token });
      });
    }),
};

export interface LinkOptions {
  url: string;
  token: string;
  onState?(state: "connected" | "waiting" | "outdated", detail?: string): void;
  signal: AbortSignal;
}

/** Stays connected until `signal` fires. Throws `Unlinked` when the server no longer knows this computer. */
export async function stayLinked({ url, token, onState, signal }: LinkOptions): Promise<void> {
  const headers = { authorization: `Bearer ${token}` };
  const queue: Report[] = [];
  // Reports are numbered. When an answer gets lost they are sent again, and the server knows which ones it already had.
  const run = randomUUID();
  let first = 0;
  // So many at the front may have arrived already. They must stay as they are.
  let sent = 0;
  let sending = false;
  // The same the other way round: the number of the last order that arrived.
  let got = 0;
  let beat = 20_000;
  let spoke = 0;
  let unlinked = false;

  const report = (item: Report) => {
    const last = queue.at(-1);
    // Words come in faster than requests go out: join them.
    if (item.type === "trial" && last?.type === "trial" && last.agentId === item.agentId && queue.length > sent) last.trial = item.trial;
    else if (item.type === "delta" && last?.type === "delta" && last.itemId === item.itemId && queue.length > sent) last.text += item.text;
    else queue.push(item);
    void send();
  };

  function deliver(reports: Reports): Promise<Response> {
    spoke = Date.now();
    return fetch(`${url}/api/runner/report`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(reports),
      signal: AbortSignal.timeout(30_000),
    });
  }

  async function send(): Promise<void> {
    if (sending) return;
    sending = true;
    await new Promise((done) => setTimeout(done, 40));
    while (queue.length > 0 && !unlinked) {
      const batch = queue.slice(0, 200);
      sent = Math.max(sent, batch.length);
      try {
        const response = await deliver({ run, first, got, reports: batch });
        if (response.status === 401) unlinked = true;
        // The server read it and could not use it. Sending it again would block everything behind it.
        else if (response.status >= 500 && response.status !== 500) throw new Error(`status ${response.status}`);
        queue.splice(0, batch.length);
        first += batch.length;
        sent = 0;
      } catch {
        await new Promise((done) => setTimeout(done, 1500));
      }
      await new Promise((done) => setTimeout(done, 40));
    }
    sending = false;
  }

  async function fetchFile(id: string): Promise<Buffer> {
    for (let left = 5; ; left -= 1) {
      try {
        const response = await fetch(`${url}/api/runner/file?id=${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(60_000) });
        if (response.ok) return Buffer.from(await response.arrayBuffer());
        if (response.status < 500) throw Object.assign(new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? `It answered with status ${response.status}.`), { final: true });
        throw new Error(`It answered with status ${response.status}.`);
      } catch (error) {
        if (left <= 1 || (error as { final?: boolean }).final) throw error;
        await new Promise((done) => setTimeout(done, 1500));
      }
    }
  }

  const work = new Work(url, report, fetchFile);
  const all: { [M in Method]: (params: Methods[M]["params"]) => Promise<Methods[M]["result"]> } = { ...methods, commands: (params) => work.commands(params), aside: (params) => work.aside(params), gauge: (params) => work.gauge(params) };
  let looks = 0;

  async function obey(order: Order): Promise<void> {
    if (order.type === "hello") {
      if (order.beat) beat = order.beat;
      if (order.build && order.build !== BUILD) onState?.("outdated");
      report({ type: "running", agentIds: work.busy(), askIds: work.waiting(), trialIds: work.trials.ids() });
      work.trials.repeat();
      const look = ++looks;
      const [harnesses, found] = await Promise.all([probe(order.custom), git.hasGit()]);
      // Asked again in the meantime: that answer is the newer one, even if this one took longer.
      if (look !== looks) return;
      // Someone is probably installing it right now, and the page waits for it.
      if (!found) void waitForGit(() => look !== looks || signal.aborted).then((there) => (there ? obey(order) : undefined));
      report({ type: "harnesses", harnesses, git: found, platform: process.platform, name: hostname(), version: `${VERSION}+${BUILD}${process.versions.electron ? ".app" : ""}` });
    } else if (order.type === "call") {
      try {
        if (order.method === "cleanup") await work.trials.leave((order.params as Methods["cleanup"]["params"]).folder);
        const result = await (all[order.method] as (params: unknown) => Promise<unknown>)(order.params);
        report({ type: "reply", id: order.id, ok: true, result });
      } catch (error) {
        report({ type: "reply", id: order.id, ok: false, error: (error as Error).message });
      }
    } else if (order.type === "prompt") await work.prompt(order);
    else if (order.type === "answer") work.answer(order.agentId, order.askId, order.answer);
    else if (order.type === "interrupt") work.interrupt(order.agentId);
    else if (order.type === "close") work.close(order.agentId);
    else if (order.type === "leash") work.leash(order.agentId, order.leash);
    else if (order.type === "locks") work.locks(order.agentId, order.paths);
    else if (order.type === "try") await work.trials.start(order.agentId, order.folder, order.command);
    else if (order.type === "tryOver") await work.trials.stop(order.agentId);
  }

  let pause = 500;
  while (!signal.aborted) {
    const connection = new AbortController();
    const stop = () => connection.abort();
    signal.addEventListener("abort", stop);
    // The server says something all the time. Silence means the line is dead.
    let quiet = setTimeout(stop, beat * 2.5);
    try {
      const response = await fetch(`${url}/api/runner/stream?run=${run}&got=${got}`, { headers, signal: connection.signal });
      if (response.status === 401) throw new Unlinked("The server no longer knows this computer. Link it again.");
      if (!response.ok || !response.body) throw new Error(`the server answered with status ${response.status}`);
      onState?.("connected");
      pause = 500;
      const decoder = new TextDecoder();
      let rest = "";
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(quiet);
        quiet = setTimeout(stop, beat * 2.5);
        // And the server wants to know that someone is still listening.
        if (Date.now() - spoke > beat / 2) void deliver({ run, got, reports: [] }).then((answer) => answer.body?.cancel(), () => {});
        rest += decoder.decode(chunk, { stream: true });
        const events = rest.split("\n\n");
        rest = events.pop()!;
        for (const event of events) {
          const data = event.split("\n").find((line) => line.startsWith("data: "));
          if (!data) continue;
          const order = JSON.parse(data.slice(6)) as Numbered;
          if (order.n) got = order.n;
          void obey(order).catch((error: Error) => console.error(error.message));
        }
      }
      throw new Error("the server closed the line");
    } catch (error) {
      if (error instanceof Unlinked || unlinked) {
        work.closeAll();
        throw error instanceof Unlinked ? error : new Unlinked("The server no longer knows this computer. Link it again.");
      }
      if (!signal.aborted) onState?.("waiting", (error as Error).message);
    } finally {
      clearTimeout(quiet);
      signal.removeEventListener("abort", stop);
    }
    if (signal.aborted) break;
    await new Promise((done) => setTimeout(done, pause));
    pause = Math.min(pause * 2, 15_000);
  }
  work.closeAll();
}

export const computerName = () => basename(hostname()).replace(/\.(local|lan|home|fritz\.box)$/i, "") || "Computer";
