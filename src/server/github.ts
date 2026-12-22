/** GitHub, through each person's own login. */
import type { PullRequest } from "../shared/types.ts";
import { seal, unseal } from "./crypto.ts";
import { now, one, run } from "./db.ts";
import { Oops } from "./oops.ts";

const API = () => process.env.CROWD_GITHUB_API?.replace(/\/$/, "") || "https://api.github.com";

export function githubToken(personId: string): string | null {
  const row = one<{ token: string }>("select token from github where person_id = ?", personId);
  return row ? unseal(row.token) : null;
}

/** A GitHub login only travels to the person's own computer or the team's server, never to a teammate's. */
export function tokenOn(personId: string, computer: { is_server: number; owner_id: string | null }): string | null {
  return computer.is_server === 1 || computer.owner_id === personId ? githubToken(personId) : null;
}

function requireToken(personId: string): string {
  const token = githubToken(personId);
  if (!token) throw new Oops("no_github", "Connect your GitHub account first, in Settings.");
  return token;
}

/** Answers that are asked for again and again. GitHub counts a "still the same" against no limit. */
const remembered = new Map<string, { etag: string; body: unknown }>();
const REMEMBER = 400;

async function api<T>(token: string, path: string, init: { method?: string; body?: unknown; again?: boolean } = {}): Promise<T> {
  const key = `${token} ${path}`;
  const known = init.again ? remembered.get(key) : undefined;
  let response: Response;
  try {
    response = await fetch(`${API()}${path}`, {
      method: init.method ?? "GET",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
        "user-agent": "crowd-controll",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(known ? { "if-none-match": known.etag } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Oops("github_offline", "GitHub did not answer. Check the server's internet connection and try again.", 502);
  }
  if (response.status === 304 && known) return known.body as T;
  if (response.ok) {
    const body: unknown = response.status === 204 ? undefined : await response.json();
    const etag = response.headers.get("etag");
    if (init.again && etag) {
      remembered.delete(key);
      remembered.set(key, { etag, body });
      if (remembered.size > REMEMBER) remembered.delete(remembered.keys().next().value!);
    }
    return body as T;
  }
  const detail = (await response.json().catch(() => ({}))) as { message?: string; errors?: { message?: string }[] };
  const message = detail.errors?.map((item) => item.message).filter(Boolean).join(" ") || detail.message || `status ${response.status}`;
  if (response.status === 401) throw new Oops("github_signed_out", "GitHub no longer accepts your login. Connect it again in Settings.");
  if (response.status === 404) throw new Oops("github_not_found", "GitHub cannot find that, or your login has no access to it.", 404);
  throw new Oops("github", `GitHub says: ${message}`, 502);
}

export async function connectGithub(personId: string, token: string): Promise<{ login: string }> {
  const clean = token.trim();
  if (!clean) throw new Oops("invalid", "Paste a token first.");
  const user = await api<{ login: string }>(clean, "/user");
  run(
    "insert into github (person_id, login, token, connected_at) values (?, ?, ?, ?) on conflict (person_id) do update set login = excluded.login, token = excluded.token, connected_at = excluded.connected_at",
    personId,
    user.login,
    seal(clean),
    now(),
  );
  return { login: user.login };
}

export function disconnectGithub(personId: string): void {
  run("delete from github where person_id = ?", personId);
}

/** The same thing can move to the next page while they are read. */
const once = <T, K>(list: T[], key: (item: T) => K): T[] => [...new Map(list.map((item) => [key(item), item])).values()];

export interface Repo {
  fullName: string;
  name: string;
  private: boolean;
  description: string | null;
  defaultBranch: string;
  pushedAt: string | null;
  cloneUrl: string;
}

interface RawRepo {
  full_name: string;
  name: string;
  private: boolean;
  description: string | null;
  default_branch: string;
  pushed_at: string | null;
  clone_url: string;
  archived: boolean;
}

const repoView = (repo: RawRepo): Repo => ({
  fullName: repo.full_name,
  name: repo.name,
  private: repo.private,
  description: repo.description,
  defaultBranch: repo.default_branch,
  pushedAt: repo.pushed_at,
  cloneUrl: repo.clone_url,
});

export async function listRepos(personId: string): Promise<Repo[]> {
  const token = requireToken(personId);
  const pages = await Promise.all(
    [1, 2, 3].map((page) => api<RawRepo[]>(token, `/user/repos?per_page=100&sort=pushed&page=${page}&affiliation=owner,collaborator,organization_member`)),
  );
  return once(pages.flat(), (repo) => repo.full_name).filter((repo) => !repo.archived).map(repoView);
}

export async function getRepo(personId: string, fullName: string): Promise<Repo> {
  return repoView(await api<RawRepo>(requireToken(personId), `/repos/${repoPath(fullName)}`));
}

/** "owner/repo" from any of the usual ways to write a GitHub remote. */
export function githubName(remote: string | null): string | null {
  if (!remote) return null;
  const match = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

function repoPath(fullName: string): string {
  const [owner, name, ...rest] = fullName.split("/");
  if (!owner || !name || rest.length > 0) throw new Oops("invalid", "Write the repository as owner/name.");
  return `${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

export interface Issue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: string[];
}

export async function listIssues(personId: string, fullName: string): Promise<Issue[]> {
  const token = requireToken(personId);
  // GitHub counts pull requests as issues, so a single page may hold nothing but those.
  const pages = await Promise.all(
    [1, 2, 3].map((page) =>
      api<{ number: number; title: string; body: string | null; html_url: string; pull_request?: unknown; labels: { name: string }[] }[]>(token, `/repos/${repoPath(fullName)}/issues?state=open&per_page=100&page=${page}`),
    ),
  );
  return once(pages.flat(), (issue) => issue.number)
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({ number: issue.number, title: issue.title, body: issue.body ?? "", url: issue.html_url, labels: issue.labels.map((label) => label.name) }));
}

interface RawPull {
  number: number;
  html_url: string;
  state: "open" | "closed";
  merged_at: string | null;
  /** Null while GitHub is still working it out. False means a conflict. */
  mergeable?: boolean | null;
  head: { sha: string };
}

export async function openPullRequest(
  personId: string,
  fullName: string,
  input: { title: string; body: string; head: string; base: string },
): Promise<PullRequest> {
  const token = requireToken(personId);
  const path = `/repos/${repoPath(fullName)}/pulls`;
  const owner = fullName.split("/")[0]!;
  const existing = await api<RawPull[]>(token, `${path}?state=open&head=${encodeURIComponent(`${owner}:${input.head}`)}`);
  const pull = existing[0] ?? (await api<RawPull>(token, path, { method: "POST", body: { ...input, maintainer_can_modify: true } }));
  return { number: pull.number, url: pull.html_url, state: "open", checks: null };
}

/** What the board keeps about a pull request, beyond what it shows. */
export interface KeptPull extends PullRequest {
  /** Git's name for the state of all files at the last push from here. */
  tree?: string;
  /** The commit pushed from here last, and the one before it. */
  head?: string;
  previous?: string;
}

export async function readPullRequest(personId: string, fullName: string, before: KeptPull): Promise<PullRequest> {
  const token = requireToken(personId);
  const repo = `/repos/${repoPath(fullName)}`;
  const pull = await api<RawPull>(token, `${repo}/pulls/${before.number}`, { again: true });
  const state: PullRequest["state"] = pull.merged_at ? "merged" : pull.state;
  const about = { number: pull.number, url: pull.html_url, state };
  if (state !== "open") return { ...about, checks: null, failed: [], clash: false };
  // GitHub notices a push a little late. What it says about the commit before that is no longer of interest.
  if (before.previous && pull.head.sha === before.previous) return { ...about, checks: null, failed: [], clash: false };
  const { checks, failed } = await readChecks(token, `${repo}/commits/${pull.head.sha}`);
  // While GitHub is still thinking about it, the last answer counts.
  return { ...about, checks, failed: failed.map((check) => check.name).slice(0, 20), clash: typeof pull.mergeable === "boolean" ? !pull.mergeable : (before.clash ?? false) };
}

interface RawCheck {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string | null;
  app: { slug?: string } | null;
  output: { title: string | null; summary: string | null; text: string | null } | null;
}
interface RawStatus {
  state: string;
  context: string;
  description: string | null;
  target_url: string | null;
}
interface BadCheck {
  name: string;
  url: string | null;
  /** The number of the job, when GitHub ran it itself. */
  job: number | null;
  /** What the service wrote about it. */
  said: string;
}

const BAD = ["failure", "timed_out", "cancelled", "action_required", "startup_failure"];

/** Test results reach GitHub in two ways: as check runs, and as the older statuses many services still send. */
async function readChecks(token: string, commit: string): Promise<{ checks: PullRequest["checks"]; failed: BadCheck[] }> {
  const page = (number: number) => api<{ total_count: number; check_runs: RawCheck[] }>(token, `${commit}/check-runs?per_page=100${number > 1 ? `&page=${number}` : ""}`, { again: true }).catch(() => ({ total_count: 0, check_runs: [] }));
  const [first, status] = await Promise.all([
    page(1),
    api<{ state: string; total_count: number; statuses: RawStatus[] }>(token, `${commit}/status`, { again: true }).catch(() => ({ state: "", total_count: 0, statuses: [] })),
  ]);
  const more = Math.min(Math.ceil(first.total_count / 100), 5) - 1;
  const rest = more > 0 ? await Promise.all(Array.from({ length: more }, (_, index) => page(index + 2))) : [];
  const runs = [first, ...rest].flatMap((part) => part.check_runs);
  // Without any status GitHub still says "pending".
  const old = status.total_count > 0 ? status.state : null;
  if (runs.length === 0 && !old) return { checks: null, failed: [] };
  const failed: BadCheck[] = [
    ...runs
      .filter((item) => BAD.includes(item.conclusion ?? ""))
      .map((item) => ({ name: item.name, url: item.html_url, job: item.app?.slug === "github-actions" ? item.id : null, said: [item.output?.title, item.output?.summary, item.output?.text].filter(Boolean).join("\n\n") })),
    ...status.statuses.filter((item) => item.state === "failure" || item.state === "error").map((item) => ({ name: item.context, url: item.target_url, job: null, said: item.description ?? "" })),
  ];
  if (failed.length > 0 || old === "failure" || old === "error") return { checks: "failing", failed };
  return { checks: runs.some((item) => item.status !== "completed") || old === "pending" ? "pending" : "passing", failed };
}

/** So many failed checks are told to the agent with what they printed. The others only by name. */
const WITH_LOG = 3;
const LOG = 6_000;

/** What went wrong on GitHub, written so that an agent can work with it. Null when nothing is failing any more. */
export async function whatFailed(personId: string, fullName: string, number: number): Promise<{ names: string[]; log: string } | null> {
  const token = requireToken(personId);
  const repo = `/repos/${repoPath(fullName)}`;
  const pull = await api<RawPull>(token, `${repo}/pulls/${number}`);
  const { failed } = await readChecks(token, `${repo}/commits/${pull.head.sha}`);
  if (failed.length === 0) return null;
  const parts = await Promise.all(
    failed.slice(0, 20).map(async (check, index) => {
      const head = [check.name, check.url].filter(Boolean).join("\n");
      if (index >= WITH_LOG) return head;
      const step = check.job === null ? null : await failedStep(token, repo, check.job);
      const log = check.job === null ? "" : await jobLog(token, repo, check.job);
      return [head, step && `Failed step: ${step}`, log || check.said.trim().slice(0, LOG)].filter(Boolean).join("\n");
    }),
  );
  return { names: failed.map((check) => check.name), log: parts.join("\n\n") };
}

const failedStep = (token: string, repo: string, job: number): Promise<string | null> =>
  api<{ steps?: { name: string; conclusion: string | null }[] }>(token, `${repo}/actions/jobs/${job}`).then(
    ({ steps }) => steps?.find((step) => BAD.includes(step.conclusion ?? ""))?.name ?? null,
    () => null,
  );

/** The end of what a job printed. It is a help, not a must: without it the agent still knows what failed. */
async function jobLog(token: string, repo: string, job: number): Promise<string> {
  try {
    const signal = AbortSignal.timeout(20_000);
    // GitHub answers with a short-lived address somewhere else. The login must not travel there.
    const answer = await fetch(`${API()}${repo}/actions/jobs/${job}/logs`, { headers: { authorization: `Bearer ${token}`, "user-agent": "crowd-controll" }, redirect: "manual", signal });
    const place = answer.headers.get("location");
    await answer.body?.cancel();
    if (!place) return "";
    const log = await fetch(new URL(place, answer.url), { headers: { "user-agent": "crowd-controll" }, signal });
    if (!log.ok || !log.body) return "";
    // Logs can be huge, and only the end matters.
    let end = "";
    const decoder = new TextDecoder();
    const reader = log.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) end = (end + decoder.decode(part.value, { stream: true })).slice(-400_000);
    return readLog(end);
  } catch {
    return "";
  }
}

/** Leaves out times, colours and what ran after the failure. */
export function readLog(text: string): string {
  const lines = text
    .replace(/\r/g, "")
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "")
    .split("\n")
    .map((line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ""));
  const last = lines.findLastIndex((line) => line.startsWith("##[error]"));
  const kept = (last === -1 ? lines : lines.slice(0, last + 1))
    .filter((line) => !/^##\[(end)?group\]/.test(line))
    .map((line) => line.replace(/^##\[(\w+)\]/, (_, kind: string) => (kind === "error" ? "Error: " : "")))
    .join("\n")
    .trim();
  return kept.length > LOG ? `…${kept.slice(kept.indexOf("\n", kept.length - LOG))}` : kept;
}

const pause = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));

/** Merges exactly the commit that was just looked at, never an older state GitHub still has in mind. */
export async function mergePullRequest(personId: string, fullName: string, number: number, head: string): Promise<void> {
  const token = requireToken(personId);
  const path = `/repos/${repoPath(fullName)}/pulls/${number}`;
  // After a push GitHub takes a moment to notice it, and another to see whether it still fits.
  let pull = await api<RawPull>(token, path);
  for (const wait of [1, 1, 2, 3, 4, 5]) {
    if (pull.merged_at) return;
    if (pull.state === "closed") throw new Oops("closed", "This pull request was closed on GitHub. Open it again there, or tell the agent to go on.", 409);
    if (pull.head.sha === head && pull.mergeable !== null) break;
    await pause(wait);
    pull = await api<RawPull>(token, path);
  }
  if (pull.mergeable === false) throw new Oops("conflict", "The main branch changed the same lines since this work started.", 409);
  // Some repositories only allow squashing or rebasing.
  let first: unknown = null;
  for (const how of ["merge", "squash", "rebase"]) {
    for (let round = 1; ; round += 1) {
      try {
        return await api(token, `${path}/merge`, { method: "PUT", body: { merge_method: how, sha: head } });
      } catch (error) {
        if (!(error instanceof Oops)) throw error;
        if (/head branch was modified/i.test(error.message)) throw new Oops("moved", "Someone added commits to this pull request on GitHub. Look at them there before you merge.", 409);
        // Another pull request went in at the same moment.
        if (/base branch was modified/i.test(error.message) && round < 4) {
          await pause(round);
          continue;
        }
        if (/not mergeable/i.test(error.message)) throw new Oops("github", "GitHub cannot merge this yet. Look at the pull request there to see what it waits for.", 409);
        first ??= error;
        if (!/not allowed/i.test(error.message)) throw error;
        break;
      }
    }
  }
  throw first;
}
