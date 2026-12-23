import { createHash } from "node:crypto";
import type { FolderListing } from "../shared/protocol.ts";
import { inSentence, isBranchName, isRemote, slugify } from "../shared/names.ts";
import type { FileChange, PullRequest } from "../shared/types.ts";
import {
  mayUse,
  discard,
  ending,
  finish,
  isLive,
  keepResult,
  merge,
  nextTaskNumber,
  ownedAgent,
  projectBrief,
  readable,
  savePullRequest,
  say,
  stay,
  steerable,
  tidy,
  touched,
} from "./agents.ts";
import { attach, changeTaskFiles, pictureType } from "./attachments.ts";
import { atLeast, requireRole, type PersonRow } from "./auth.ts";
import {
  addItem,
  agentRow,
  computerRow,
  note,
  projectRow,
  saveAgent,
  taskRow,
  touchFiles,
  touchProject,
  touchTask,
  type AgentRow,
  type ComputerRow,
  type ProjectRow,
  type TaskRow,
} from "./board.ts";
import { all, atomic, newId, now, one, run } from "./db.ts";
import { getRepo, githubName, githubToken, listIssues, mergePullRequest, openPullRequest, readPullRequest, tokenOn, whatFailed, type KeptPull } from "./github.ts";
import { ask, isConnected } from "./hub.ts";
import { notAllowed, Oops } from "./oops.ts";
import { notify } from "./push.ts";

// ------------------------------------------------------------------ computers a person may look into

/** Looking through folders is for the computer's owner. On the server itself: admins. */
function browsable(person: PersonRow, computerId: string): ComputerRow {
  const computer = computerRow(computerId);
  const allowed = computer.is_server === 1 ? atLeast(person, "admin") : computer.owner_id === person.id;
  if (!allowed) throw notAllowed(`Only ${computer.is_server === 1 ? "an admin" : "its owner"} can add folders from ${inSentence(computer.name)}.`);
  return computer;
}

export async function browse(person: PersonRow, computerId: string, path: string | null): Promise<FolderListing> {
  browsable(person, computerId);
  return ask(computerId, "browse", { path }, 15_000);
}

// ------------------------------------------------------------------ add

function freeSlug(name: string): string {
  const base = slugify(name) || "project";
  if (!one("select 1 from projects where slug = ?", base)) return base;
  for (let index = 2; ; index += 1) if (!one("select 1 from projects where slug = ?", `${base}-${index}`)) return `${base}-${index}`;
}

function insertProject(person: PersonRow, input: { name: string; remote: string | null; defaultBranch: string }): string {
  const id = newId("prj");
  run(
    "insert into projects (id, slug, name, remote, github, default_branch, created_at, created_by) values (?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    freeSlug(input.name),
    input.name,
    input.remote,
    githubName(input.remote),
    isBranchName(input.defaultBranch) ? input.defaultBranch : "main",
    now(),
    person.id,
  );
  return id;
}

function saveCheckout(projectId: string, computerId: string, state: "ready" | "preparing" | "failed", path: string | null, detail: string | null = null): void {
  run(
    `insert into checkouts (project_id, computer_id, path, state, detail) values (?, ?, ?, ?, ?)
     on conflict (project_id, computer_id) do update set path = excluded.path, state = excluded.state, detail = excluded.detail`,
    projectId,
    computerId,
    path,
    state,
    detail,
  );
  touchProject(projectId);
}

export async function addFolder(person: PersonRow, computerId: string, path: string, init = false): Promise<string> {
  requireRole(person, "member");
  browsable(person, computerId);
  const here = all<{ path: string }>("select path from checkouts where computer_id = ? and path is not null", computerId).map((row) => row.path);
  const found = await ask(computerId, "inspect", { path, init, known: here }, 60_000);
  const remote = found.remote && isRemote(found.remote) ? found.remote : null;
  // The same folder, the same repository somewhere else, or a folder that was moved.
  const known = one<ProjectRow>(
    `select projects.* from projects left join checkouts on checkouts.project_id = projects.id and checkouts.computer_id = ?
     where checkouts.path = ? or projects.github = ? collate nocase or projects.remote = ?
       or (projects.remote is null and projects.root = ? and checkouts.path in (select value from json_each(?)))
     order by checkouts.path = ? desc limit 1`,
    computerId,
    found.path,
    githubName(remote),
    remote,
    found.root ?? null,
    JSON.stringify(found.gone ?? []),
    found.path,
  );
  const id = known?.id ?? insertProject(person, { name: found.name, remote, defaultBranch: found.defaultBranch });
  if (found.root) run("update projects set root = ? where id = ?", found.root, id);
  saveCheckout(id, computerId, "ready", found.path);
  // Closing an agent may have waited for this.
  void tidy(computerId);
  if (!known) note(`${person.name} added the project ${found.name}`, { projectId: id, personId: person.id });
  return id;
}

export async function addRemote(person: PersonRow, computerId: string, source: { github?: string; url?: string }): Promise<string> {
  requireRole(person, "member");
  const computer = computerRow(computerId);
  if (!mayUse(person, computer)) throw notAllowed(`${computer.name} is not shared with the team.`);
  let name: string;
  let remote: string;
  let defaultBranch = "main";
  if (source.github) {
    const repo = await getRepo(person.id, source.github);
    ({ name, cloneUrl: remote, defaultBranch } = repo);
  } else {
    remote = (source.url ?? "").trim();
    if (!isRemote(remote)) throw new Oops("invalid", "Paste an address that starts with https:// or git@.");
    if (/^https?:\/\/[^/]*@/.test(remote)) throw new Oops("invalid", "Leave the password out of the address. Connect GitHub in Settings instead.");
    name = remote.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).pop() || "project";
  }
  const hub = githubName(remote);
  const known = one<ProjectRow>("select * from projects where remote = ? or (github is not null and github = ? collate nocase)", remote, hub);
  const id = known?.id ?? insertProject(person, { name, remote, defaultBranch });
  if (!known) note(`${person.name} added the project ${name}`, { projectId: id, personId: person.id });
  void prepare(person, id, computerId);
  return id;
}

/**
 * Clones the project onto a computer, unless it is there already.
 * Says right away when it is not allowed. The copying itself goes on in the background.
 */
export function prepare(person: PersonRow, projectId: string, computerId: string): Promise<void> {
  requireRole(person, "member");
  const project = projectRow(projectId);
  const computer = computerRow(computerId);
  if (!mayUse(person, computer)) throw notAllowed(`${computer.name} is not shared with the team.`);
  if (projectBrief(project, computerId).path || !project.remote) return Promise.resolve();
  saveCheckout(projectId, computerId, "preparing", null);
  return copyProject(person, project, project.remote, computer);
}

async function copyProject(person: PersonRow, project: ProjectRow, remote: string, computer: ComputerRow): Promise<void> {
  const projectId = project.id;
  const computerId = computer.id;
  try {
    const cloned = await ask(
      computerId,
      "clone",
      { slug: project.slug, remote, token: project.github ? tokenOn(person.id, computer) : null },
      15 * 60_000,
    );
    run("update projects set default_branch = ? where id = ?", isBranchName(cloned.defaultBranch) ? cloned.defaultBranch : "main", projectId);
    saveCheckout(projectId, computerId, "ready", cloned.path);
  } catch (error) {
    if (one("select 1 from projects where id = ?", projectId)) saveCheckout(projectId, computerId, "failed", null, (error as Error).message);
  }
}

/** A small repository with three tasks, to try things out without touching real code. */
export async function addSample(person: PersonRow, computerId: string): Promise<string> {
  requireRole(person, "member");
  const computer = computerRow(computerId);
  if (!mayUse(person, computer)) throw notAllowed(`${computer.name} is not shared with the team.`);
  const slug = freeSlug("tide-clock");
  const made = await ask(computerId, "sample", { slug }, 30_000);
  const id = insertProject(person, { name: "tide-clock", remote: null, defaultBranch: made.defaultBranch });
  saveCheckout(id, computerId, "ready", made.path);
  run("update projects set guide = ?, run = ? where id = ?", "A tiny command line clock. No dependencies. Run the tests with `npm test`.", "node clock.js", id);
  const first = addTask(person, { projectId: id, title: "Show the time left until high tide", notes: "`node clock.js` prints the next high tide. Also print how long that is from now, like “in 2 h 14 min”." });
  addTask(person, { projectId: id, title: "Reject times that do not exist", notes: "`parseTime(\"25:70\")` should throw. Add a test." });
  addTask(person, { projectId: id, title: "Write a short README", notes: "What it does, how to run it, how to test it.", needs: [first] });
  touchProject(id);
  return id;
}

export function updateProject(person: PersonRow, projectId: string, patch: { name?: string; guide?: string; setup?: string; run?: string; defaultBranch?: string }): void {
  requireRole(person, "member");
  const project = projectRow(projectId);
  // These run on teammates' computers.
  for (const key of ["setup", "run"] as const) if (patch[key] !== undefined && patch[key].trim() !== project[key]) requireRole(person, "admin");
  const name = patch.name?.trim() || project.name;
  const main = patch.defaultBranch?.trim() || project.default_branch;
  if (!isBranchName(main)) throw new Oops("invalid", `“${main}” is not a name for a branch.`);
  run(
    "update projects set name = ?, guide = ?, setup = ?, run = ?, default_branch = ? where id = ?",
    name.slice(0, 80),
    (patch.guide ?? project.guide).slice(0, 20_000),
    (patch.setup ?? project.setup).trim().slice(0, 2000),
    (patch.run ?? project.run).trim().slice(0, 2000),
    main,
    projectId,
  );
  touchProject(projectId);
}

export async function removeProject(person: PersonRow, projectId: string): Promise<void> {
  const project = projectRow(projectId);
  requireRole(person, project.created_by === person.id ? "member" : "admin");
  // Asked again after each one: someone may start an agent here in the meantime.
  for (;;) {
    const agents = all<AgentRow>("select * from agents where project_id = ? and state <> 'done'", projectId);
    const other = agents.find((row) => row.owner_id !== person.id);
    if (other && !atLeast(person, "admin")) throw notAllowed(`${other.name} belongs to a teammate and is still on this project.`);
    if (!agents[0]) break;
    await discard(person, agents[0].id);
  }
  run("delete from projects where id = ?", projectId);
  run("delete from activity where project_id = ?", projectId);
  touchProject(projectId);
  note(`${person.name} removed the project ${project.name}`, { personId: person.id });
}

// ------------------------------------------------------------------ tasks

export function addTask(
  person: PersonRow,
  input: { projectId: string; title: string; notes?: string; needs?: string[]; files?: string[]; issue?: { number: number; url: string } | null },
): string {
  requireRole(person, "member");
  projectRow(input.projectId);
  const title = input.title.replace(/\s+/g, " ").trim();
  if (!title) throw new Oops("invalid", "Give the task a title.");
  const id = newId("tsk");
  atomic(() => {
    const needs = checkNeeds(input.projectId, id, input.needs ?? []);
    const number = nextTaskNumber(input.projectId);
    run(
      "insert into tasks (id, number, project_id, title, notes, needs, issue, position, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      number,
      input.projectId,
      title.slice(0, 200),
      (input.notes ?? "").slice(0, 20_000),
      JSON.stringify(needs),
      input.issue ? JSON.stringify(input.issue) : null,
      number,
      person.id,
      now(),
    );
    attach(person, input.files ?? [], { taskId: id });
  });
  touchTask(id);
  return id;
}

function checkNeeds(projectId: string, taskId: string, needs: string[]): string[] {
  const unique = [...new Set(needs)];
  const rows = new Map(all<TaskRow>("select * from tasks where project_id = ?", projectId).map((row) => [row.id, JSON.parse(row.needs) as string[]]));
  rows.set(taskId, unique);
  for (const id of unique) if (id === taskId || !rows.has(id)) throw new Oops("invalid", "A task can only wait for other tasks in the same project.");
  const seen = new Set<string>();
  const reaches = (id: string): boolean => {
    if (id === taskId) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (rows.get(id) ?? []).some(reaches);
  };
  if (unique.some(reaches)) throw new Oops("loop", "Those tasks would wait for each other forever.");
  return unique;
}

export function updateTask(
  person: PersonRow,
  taskId: string,
  patch: { title?: string; notes?: string; needs?: string[]; addFiles?: string[]; dropFiles?: string[]; assigneeId?: string | null; done?: boolean; position?: number },
): void {
  requireRole(person, "member");
  const task = taskRow(taskId);
  const agent = task.agent_id ? one<AgentRow>("select * from agents where id = ?", task.agent_id) : undefined;
  if (patch.done && agent && agent.state !== "done") throw new Oops("busy", `${agent.name} is still on this task. Finish it from there.`);
  if (patch.assigneeId && !one("select 1 from people where id = ? and removed_at is null", patch.assigneeId)) throw new Oops("invalid", "That person is not on the team.");
  const done = patch.done ?? task.done === 1;
  if (patch.addFiles || patch.dropFiles) changeTaskFiles(person, taskId, patch.addFiles ?? [], patch.dropFiles ?? []);
  run(
    "update tasks set title = ?, notes = ?, needs = ?, assignee_id = ?, done = ?, done_at = ?, position = ?, agent_id = ? where id = ?",
    patch.title?.trim().slice(0, 200) || task.title,
    (patch.notes ?? task.notes).slice(0, 20_000),
    patch.needs ? JSON.stringify(checkNeeds(task.project_id, taskId, patch.needs)) : task.needs,
    patch.assigneeId === undefined ? task.assignee_id : patch.assigneeId,
    done ? 1 : 0,
    done ? (task.done_at ?? now()) : null,
    patch.position ?? task.position,
    // Reopened: the old agent is gone, so the task is free again.
    done ? task.agent_id : agent?.state === "done" ? null : task.agent_id,
    taskId,
  );
  touchTask(taskId);
  if (patch.done !== undefined && patch.done !== (task.done === 1)) {
    note(`${person.name} ${patch.done ? "ticked off" : "reopened"} “${task.title}”`, { projectId: task.project_id, personId: person.id });
  }
}

export async function removeTask(person: PersonRow, taskId: string): Promise<void> {
  requireRole(person, "member");
  const task = taskRow(taskId);
  for (let row; (row = one<AgentRow>("select * from agents where task_id = ? and state <> 'done'", taskId)); ) await discard(person, row.id);
  atomic(() => {
    for (const other of all<TaskRow>("select * from tasks where project_id = ?", task.project_id)) {
      const needs = JSON.parse(other.needs) as string[];
      if (needs.includes(taskId)) {
        run("update tasks set needs = ? where id = ?", JSON.stringify(needs.filter((id) => id !== taskId)), other.id);
        touchTask(other.id);
      }
    }
    run("delete from tasks where id = ?", taskId);
  });
  touchTask(taskId);
  touchFiles(task.project_id);
}

const importedIssues = (projectId: string): Set<number> =>
  new Set(all<{ issue: string }>("select issue from tasks where project_id = ? and issue is not null", projectId).map((row) => (JSON.parse(row.issue) as { number: number }).number));

export async function issuesFor(person: PersonRow, projectId: string) {
  const project = projectRow(projectId);
  if (!project.github) throw new Oops("no_github", "This project is not on GitHub.");
  const issues = await listIssues(person.id, project.github);
  const taken = importedIssues(projectId);
  return issues.map((issue) => ({ ...issue, added: taken.has(issue.number) }));
}

export async function importIssues(person: PersonRow, projectId: string, numbers: number[]): Promise<number> {
  requireRole(person, "member");
  const wanted = new Set(numbers);
  const found = await issuesFor(person, projectId);
  // Looked up now, in case a teammate imported the same ones a moment ago.
  const taken = importedIssues(projectId);
  const issues = found.filter((issue) => wanted.has(issue.number) && !taken.has(issue.number));
  for (const issue of issues.reverse()) {
    addTask(person, { projectId, title: issue.title, notes: issue.body, issue: { number: issue.number, url: issue.url } });
  }
  return issues.length;
}

// ------------------------------------------------------------------ the result

/** `old`: its computer is offline, so this is how it looked after the last turn. */
export async function changesOf(person: PersonRow, agentId: string): Promise<{ files: FileChange[]; truncated: boolean; old?: boolean }> {
  const row = agentRow(agentId);
  // Code is the team's business even when the conversation is private.
  void person;
  if (row.state === "done" || !isConnected(row.computer_id)) {
    const kept = one<{ data: string }>("select data from results where agent_id = ?", row.id);
    if (kept) return { ...JSON.parse(kept.data), old: row.state !== "done" };
    if (row.state === "done") return { files: [], truncated: false };
  }
  if (!row.folder) return { files: [], truncated: false };
  return ask(row.computer_id, "changes", { folder: row.folder, base: projectRow(row.project_id).default_branch }, 30_000);
}

/** `before`: how it was when the agent began. Only what is part of the change, because next to it lies what people sent in private. */
export async function pictureOf(agentId: string, path: string, before: boolean): Promise<{ id: string; name: string; type: string; data: Uint8Array }> {
  const row = agentRow(agentId);
  const none = new Oops("not_found", "There is no picture to show.", 404);
  if (!row.folder || row.state === "done") throw none;
  const place = { folder: row.folder, base: projectRow(row.project_id).default_branch };
  // Whoever looks at the changes may see a new picture a moment before the computer has reported it.
  const changed = () => one("select 1 from files where agent_id = ? and path = ? and changed = 1", row.id, path) !== undefined;
  if (!before && !changed() && !(await ask(row.computer_id, "changes", place, 20_000)).files.some((file) => file.path === path)) throw none;
  const { data } = await ask(row.computer_id, "picture", { ...place, path, before }, 20_000);
  const bytes = Buffer.from(data ?? "", "base64");
  const type = pictureType(bytes);
  if (!type) throw none;
  return { id: createHash("sha256").update(bytes).digest("hex").slice(0, 32), name: path.split("/").at(-1)!, type, data: bytes };
}

export async function revertFile(person: PersonRow, agentId: string, path: string): Promise<void> {
  const row = ownedAgent(person, agentId);
  if (!row.folder || row.state === "done") return;
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Wait for it, or stop it first.`);
  stay(row);
  const now = await ask(row.computer_id, "revert", { folder: row.folder, base: projectRow(row.project_id).default_branch, path }, 15_000);
  // A runner from before an update does not say what is left.
  if (now.files && agentRow(agentId).state !== "done") touched(agentRow(agentId), now);
}

/** GitHub takes no more than this in a description. */
const MAX_BODY = 60_000;

export async function publishWork(person: PersonRow, agentId: string, input: { title?: string; body?: string }): Promise<PullRequest> {
  const row = ownedAgent(person, agentId);
  if (row.state === "done") throw new Oops("done", `${row.name} is already finished.`);
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Wait for it, or stop it first.`);
  return (await ending(row, () => publishNow(person, agentId, input))).pr;
}

async function publishNow(person: PersonRow, agentId: string, input: { title?: string; body?: string }): Promise<{ pr: PullRequest; head: string }> {
  const row = ownedAgent(person, agentId);
  const project = projectRow(row.project_id);
  const task = taskRow(row.task_id);
  if (!project.github || !project.remote) throw new Oops("no_github", "This project is not on GitHub, so there is nowhere to open a pull request. You can merge it here instead.");
  if (!githubToken(person.id)) throw new Oops("no_github", "Connect your GitHub account first, in Settings.");
  if (!row.folder || !row.branch) throw new Oops("nothing", `${row.name} has nothing to publish yet.`);
  const pushed = await ask(
    row.computer_id,
    "push",
    { folder: row.folder, branch: row.branch, base: project.default_branch, remote: `https://github.com/${project.github}.git`, message: task.title, token: tokenOn(person.id, computerRow(row.computer_id)) },
    120_000,
  );
  if (pushed.commits === 0) throw new Oops("nothing", `${row.name} has not changed anything yet.`);
  const issue = task.issue ? (JSON.parse(task.issue) as { number: number }) : null;
  const before = row.pr ? (JSON.parse(row.pr) as KeptPull) : null;
  const had = before !== null;
  const pr = await openPullRequest(person.id, project.github, {
    title: input.title?.trim() || task.title,
    body: [(input.body?.trim() || task.notes).slice(0, MAX_BODY), issue ? `Closes #${issue.number}` : ""].filter(Boolean).join("\n\n"),
    head: row.branch,
    base: project.default_branch,
  });
  // After a push the checks start over.
  const same = before?.number === pr.number && !pushed.pushed ? before : null;
  savePullRequest(agentId, {
    ...pr,
    checks: same?.checks ?? null,
    failed: same?.failed ?? [],
    behind: false,
    clash: same?.clash ?? false,
    tree: pushed.tree,
    head: pushed.head,
    previous: pushed.pushed && before?.head !== pushed.head ? before?.head : before?.previous,
  });
  if (pushed.pushed || !had) addItem(agentId, { kind: "note", tone: "good", text: had ? `Pushed to pull request [#${pr.number}](${pr.url}).` : `Opened pull request [#${pr.number}](${pr.url}).` });
  if (!had) note(`${person.name} opened pull request #${pr.number} from ${row.name}`, { projectId: project.id, personId: person.id, agentId });
  return { pr, head: pushed.head };
}

/** Brings the work into the main branch: through its pull request if there is one, otherwise right here. */
export async function mergeWork(person: PersonRow, agentId: string): Promise<void> {
  const row = ownedAgent(person, agentId);
  const pr = row.pr ? (JSON.parse(row.pr) as KeptPull) : null;
  const project = projectRow(row.project_id);
  if (pr?.state !== "open" || !project.github) return merge(person, agentId);
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Wait for it, or stop it first.`);
  const { github } = project;
  await ending(row, async () => {
    const { head } = await publishNow(person, agentId, {});
    await keepResult(row);
    await mergePullRequest(person.id, github, pr.number, head);
    savePullRequest(agentId, { ...pr, state: "merged", behind: false, clash: false });
    await finish(agentRow(agentId), `Pull request #${pr.number} was merged by ${person.name}.`, person.id, false);
  });
}

/** The main branch moved on and touches the same lines. The agent knows its own change best, so it gets to fix that. */
export function sortOut(person: PersonRow, agentId: string): void {
  const row = ownedAgent(person, agentId);
  const base = projectRow(row.project_id).default_branch;
  const viaGithub = row.pr !== null && (JSON.parse(row.pr) as KeptPull).state === "open";
  const how = viaGithub ? `\`git fetch origin ${base}\` and then \`git merge origin/${base}\`` : `\`git merge ${base}\``;
  say(person, agentId, { text: `\`${base}\` has changed since you started, and your work does not fit on top of it any more. Commit what you have, run ${how}, and resolve the conflicts so that both changes keep working. Then run the tests and commit the merge.` });
}

/** The checks on GitHub failed. The agent gets to see what they printed. */
export async function fixChecks(person: PersonRow, agentId: string): Promise<void> {
  const row = steerable(person, agentId);
  const pr = row.pr ? (JSON.parse(row.pr) as KeptPull) : null;
  const { github } = projectRow(row.project_id);
  if (pr?.state !== "open" || !github) throw new Oops("no_pr", `${row.name} has no open pull request.`);
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Wait for it, or stop it first.`);
  const bad = await whatFailed(person.id, github, pr.number);
  if (!bad) throw new Oops("settled", "Nothing is failing on GitHub any more.", 409);
  // Two people may have had the same idea while GitHub was answering.
  if (isLive(agentRow(agentId))) throw new Oops("busy", `${row.name} is already at work.`, 409);
  const [first, ...others] = bad.names;
  const names = others.length === 0 ? `The check “${first}”` : `${bad.names.length} checks`;
  say(person, agentId, { text: `${names} failed on pull request #${pr.number}. Find out why, fix it, and make sure it works here before you stop.`, along: bad.log });
}

/** Keeps pull requests in step with GitHub. A merged one finishes its agent. */
export async function syncPullRequests(): Promise<void> {
  for (const row of all<AgentRow>("select * from agents where pr is not null and state <> 'done'")) {
    const before = JSON.parse(row.pr!) as KeptPull;
    const project = one<ProjectRow>("select * from projects where id = ?", row.project_id);
    if (!project?.github || before.state !== "open") continue;
    try {
      const pr = await readPullRequest(row.owner_id, project.github, before);
      // Someone pushed, merged or discarded it here while GitHub was answering.
      if (one<{ pr: string }>("select pr from agents where id = ? and state <> 'done'", row.id)?.pr !== row.pr) continue;
      const after = { ...before, ...pr };
      if (JSON.stringify(after) !== row.pr) savePullRequest(row.id, after);
      if (pr.state === "open" && !before.behind && !isLive(row)) {
        const news = pr.checks === "failing" && before.checks !== "failing" ? `Checks failed on pull request #${pr.number}` : pr.clash && !before.clash ? `Pull request #${pr.number} has conflicts` : null;
        if (news) {
          saveAgent(row.id, { unseen: 1 });
          notify(row.owner_id, { title: news, body: `${row.name} can sort it out. ${pr.failed?.join(", ") ?? ""}`.trim(), url: `/a/${row.id}`, tag: row.id });
        }
      }
      if (pr.state !== "merged") continue;
      await keepResult(row);
      if (agentRow(row.id).state !== "done") await finish(agentRow(row.id), `Pull request #${pr.number} was merged.`, null, false);
    } catch (error) {
      if (!(error instanceof Oops)) throw error;
    }
  }
}

// ------------------------------------------------------------------ reading files

/** Any computer that has the project and is on right now. The caller's own first. */
function anyCopy(person: PersonRow, projectId: string): { computerId: string; folder: string } {
  projectRow(projectId);
  const rows = all<{ computer_id: string; path: string }>("select computer_id, path from checkouts where project_id = ? and path is not null", projectId)
    .filter((row) => isConnected(row.computer_id))
    .map((row) => ({ computerId: row.computer_id, folder: row.path, mine: computerRow(row.computer_id).owner_id === person.id }));
  const best = rows.find((row) => row.mine) ?? rows[0];
  if (!best) throw new Oops("offline", "No computer that has this project is on right now.", 503);
  return best;
}

export async function listFiles(person: PersonRow, projectId: string, agentId?: string): Promise<string[]> {
  if (agentId) {
    const row = readable(person, agentId);
    if (row.folder && row.state !== "done") return (await ask(row.computer_id, "files", { folder: row.folder }, 15_000)).files;
  }
  const copy = anyCopy(person, projectId);
  return (await ask(copy.computerId, "files", { folder: copy.folder }, 15_000)).files;
}

export async function readDoc(person: PersonRow, projectId: string, path: string): Promise<string> {
  if (!/\.(md|mdx|markdown|txt)$/i.test(path)) throw new Oops("invalid", "Only text documents open here.");
  const copy = anyCopy(person, projectId);
  return (await ask(copy.computerId, "readDoc", { folder: copy.folder, path }, 15_000)).text;
}
