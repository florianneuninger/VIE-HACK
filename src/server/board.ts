/** Reads rows into the shapes browsers use, and tells open browsers when one changed. */
import type {
  Activity,
  Agent,
  AgentState,
  Ask,
  Attachment,
  Checkout,
  Computer,
  Harness,
  Item,
  Leash,
  LiveEvent,
  Lock,
  Overlap,
  Person,
  Project,
  PullRequest,
  Trial,
  Snapshot,
  Task,
} from "../shared/types.ts";
import { agentsHere, isLocal, type PersonRow } from "./auth.ts";
import { updateFor } from "./build.ts";
import { all, newId, now, one, run, setting } from "./db.ts";
import { isOnline, onPresence, publish } from "./live.ts";
import { must } from "./oops.ts";

export const VERSION = "2.0.0";

// ------------------------------------------------------------------ people

export function personView(row: PersonRow): Person {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    github: one<{ login: string }>("select login from github where person_id = ?", row.id)?.login ?? null,
    createdAt: row.created_at,
    lastSeen: row.last_seen,
    online: isOnline(row.id),
  };
}

export function touchPerson(id: string): void {
  const row = one<PersonRow>("select * from people where id = ?", id);
  if (!row || row.removed_at) publish({ type: "gone", what: "person", id });
  else publish({ type: "person", row: personView(row) });
}

onPresence((personId) => {
  run("update people set last_seen = ? where id = ?", now(), personId);
  touchPerson(personId);
});

// ------------------------------------------------------------------ computers

export interface ComputerRow {
  id: string;
  name: string;
  owner_id: string | null;
  is_server: number;
  shared: number;
  token_hash: string | null;
  platform: string | null;
  version: string | null;
  harnesses: string;
  git: number | null;
  created_at: string;
  last_seen: string | null;
  removed_at: string | null;
}

const presence = globalThis as unknown as { crowdComputers?: Set<string>; crowdTrials?: Map<string, Trial> };
/** Ids of computers with an open connection right now. */
/** What people are trying out right now. The computers know it too, and say so again after a restart. */
export const trials = (): Map<string, Trial> => (presence.crowdTrials ??= new Map());

export const connectedComputers = (): Set<string> => (presence.crowdComputers ??= new Set());

export function computerView(row: ComputerRow): Computer {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    isServer: row.is_server === 1,
    shared: row.is_server === 1 || row.shared === 1,
    platform: row.platform,
    update: row.is_server === 1 ? null : updateFor(row.version),
    online: connectedComputers().has(row.id),
    lastSeen: row.last_seen,
    harnesses: JSON.parse(row.harnesses) as Harness[],
    noGit: row.git === 0,
  };
}

export function computerRow(id: string): ComputerRow {
  return must(one<ComputerRow>("select * from computers where id = ?", id), "That computer");
}

export function touchComputer(id: string): void {
  const row = one<ComputerRow>("select * from computers where id = ?", id);
  if (row && !row.removed_at) publish({ type: "computer", row: computerView(row) });
  else publish({ type: "gone", what: "computer", id });
}

// ------------------------------------------------------------------ projects

export interface ProjectRow {
  id: string;
  slug: string;
  name: string;
  remote: string | null;
  github: string | null;
  default_branch: string;
  guide: string;
  setup: string;
  run: string;
  created_at: string;
  created_by: string | null;
}

export function projectView(row: ProjectRow): Project {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    remote: row.remote,
    github: row.github,
    defaultBranch: row.default_branch,
    guide: row.guide,
    setup: row.setup,
    run: row.run,
    createdAt: row.created_at,
    createdBy: row.created_by,
    checkouts: all<Checkout>(
      `select computer_id as computerId, path, state, detail from checkouts where project_id = ?`,
      row.id,
    ).map((checkout) => ({ ...checkout })),
  };
}

export function projectRow(id: string): ProjectRow {
  return must(one<ProjectRow>("select * from projects where id = ?", id), "That project");
}

export function touchProject(id: string): void {
  const row = one<ProjectRow>("select * from projects where id = ?", id);
  if (row) publish({ type: "project", row: projectView(row) });
  else publish({ type: "gone", what: "project", id });
}

// ------------------------------------------------------------------ tasks

export interface TaskRow {
  id: string;
  number: number;
  project_id: string;
  title: string;
  notes: string;
  done: number;
  needs: string;
  agent_id: string | null;
  assignee_id: string | null;
  issue: string | null;
  position: number;
  created_by: string | null;
  created_at: string;
  done_at: string | null;
}

export interface AttachmentRow extends Attachment {
  person_id: string | null;
  task_id: string | null;
  agent_id: string | null;
}

export function attachmentsOf(owner: "task_id" | "agent_id", id: string): Attachment[] {
  return all<Attachment>(`select id, name, type, size from attachments where ${owner} = ? order by created_at, rowid`, id).map((row) => ({ ...row }));
}

export function taskView(row: TaskRow): Task {
  return {
    id: row.id,
    number: row.number,
    projectId: row.project_id,
    title: row.title,
    notes: row.notes,
    files: attachmentsOf("task_id", row.id),
    done: row.done === 1,
    needs: JSON.parse(row.needs) as string[],
    agentId: row.agent_id,
    assigneeId: row.assignee_id,
    issue: row.issue ? (JSON.parse(row.issue) as Task["issue"]) : null,
    position: row.position,
    createdBy: row.created_by,
    createdAt: row.created_at,
    doneAt: row.done_at,
  };
}

export function taskRow(id: string): TaskRow {
  return must(one<TaskRow>("select * from tasks where id = ?", id), "That task");
}

export function touchTask(id: string): void {
  const row = one<TaskRow>("select * from tasks where id = ?", id);
  if (row) publish({ type: "task", row: taskView(row) });
  else publish({ type: "gone", what: "task", id });
}

// ------------------------------------------------------------------ agents

export interface AgentRow {
  id: string;
  name: string;
  project_id: string;
  task_id: string;
  computer_id: string;
  owner_id: string;
  parent_id: string | null;
  harness: string;
  model: string | null;
  effort: string | null;
  leash: Leash;
  planning: number;
  state: AgentState;
  doing: string | null;
  ask: string | null;
  branch: string | null;
  folder: string | null;
  session: string | null;
  token_hash: string | null;
  token: string | null;
  added: number;
  removed: number;
  files: number;
  pr: string | null;
  open: number;
  unseen: number;
  created_at: string;
  updated_at: string;
}

export function mayRead(row: AgentRow, personId: string): boolean {
  return row.owner_id === personId || row.open === 1;
}

/** Teammates see what an agent works on. What was said, and what it asks, stays with its owner unless shared. */
/** Without what only the server needs to remember. */
const pullView = ({ number, url, state, checks, failed, behind, clash }: PullRequest): PullRequest => ({ number, url, state, checks, failed, behind, clash });

export function agentView(row: AgentRow, viewerId: string): Agent {
  const reads = mayRead(row, viewerId);
  return {
    id: row.id,
    name: row.name,
    projectId: row.project_id,
    taskId: row.task_id,
    computerId: row.computer_id,
    ownerId: row.owner_id,
    parentId: row.parent_id,
    harness: row.harness,
    model: row.model,
    effort: row.effort,
    leash: row.leash,
    planning: row.planning === 1,
    state: row.state,
    doing: row.doing,
    away: row.state !== "done" && !connectedComputers().has(row.computer_id),
    ask: reads && row.ask ? (JSON.parse(row.ask) as Ask) : null,
    branch: row.branch,
    changes: { files: row.files, added: row.added, removed: row.removed },
    pr: row.pr ? pullView(JSON.parse(row.pr) as PullRequest) : null,
    trial: (reads && trials().get(row.id)) || null,
    open: row.open === 1,
    unseen: row.owner_id === viewerId && row.unseen === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function agentRow(id: string): AgentRow {
  return must(one<AgentRow>("select * from agents where id = ?", id), "That agent");
}

export function touchAgent(id: string): void {
  const row = one<AgentRow>("select * from agents where id = ?", id);
  if (row) publish((viewer) => ({ type: "agent", row: agentView(row, viewer) }));
  else publish({ type: "gone", what: "agent", id });
}

/** Its computer came or went, which changes what can be said about the agents on it. */
export function touchAgentsOn(computerId: string): void {
  for (const { id } of all<{ id: string }>("select id from agents where computer_id = ? and state <> 'done'", computerId)) touchAgent(id);
}

/** Change some columns of an agent and show it. */
export function saveAgent(id: string, patch: Partial<Omit<AgentRow, "id">>, quiet = false): void {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (keys.length > 0) {
    run(
      `update agents set ${keys.map((key) => `${key} = ?`).join(", ")}, updated_at = ? where id = ?`,
      ...keys.map((key) => patch[key] ?? null),
      now(),
      id,
    );
  }
  if (!quiet) touchAgent(id);
}

// ------------------------------------------------------------------ conversation

export function publishItem(event: LiveEvent, agentId: string): void {
  const row = one<AgentRow>("select * from agents where id = ?", agentId);
  if (!row) return;
  publish((viewer) => (mayRead(row, viewer) ? event : null));
}

export function saveItem(item: Item): void {
  run(
    "insert into items (id, agent_id, at, data) values (?, ?, ?, ?) on conflict (id) do update set data = excluded.data where agent_id = excluded.agent_id",
    item.id,
    item.agentId,
    item.at,
    JSON.stringify(item),
  );
  publishItem({ type: "item", row: item }, item.agentId);
}

export function addItem(agentId: string, item: Omit<Item, "id" | "agentId" | "at">): Item {
  const made: Item = { id: newId("itm"), agentId, at: now(), ...item };
  saveItem(made);
  return made;
}

/** The newest entries, or the ones right before a given entry. */
export function itemsOf(agentId: string, limit = 1000, before?: string): Item[] {
  return all<{ data: string }>(
    "select data from (select seq, data from items where agent_id = ?1 and (?3 is null or seq < (select seq from items where agent_id = ?1 and id = ?3)) order by seq desc limit ?2) order by seq",
    agentId,
    limit,
    before ?? null,
  ).map((row) => JSON.parse(row.data) as Item);
}

// ------------------------------------------------------------------ files

export function filesOf(projectId: string): { overlaps: Overlap[]; locks: Lock[] } {
  const rows = all<{ path: string; agent_id: string; locked: number }>(
    `select files.path, files.agent_id, files.locked from files join agents on agents.id = files.agent_id
     where files.project_id = ? and agents.state not in ('done') order by files.path, files.agent_id`,
    projectId,
  );
  const allowed = new Map(
    all<{ path: string; agents: string }>("select path, agents from allowed_overlaps where project_id = ?", projectId).map((row) => [row.path, row.agents]),
  );
  const byPath = new Map<string, string[]>();
  const locks: Lock[] = [];
  for (const row of rows) {
    byPath.set(row.path, [...(byPath.get(row.path) ?? []), row.agent_id]);
    if (row.locked === 1) locks.push({ projectId, path: row.path, agentId: row.agent_id });
  }
  const locked = new Set(locks.map((lock) => lock.path));
  const overlaps = [...byPath]
    .filter(([path, agentIds]) => agentIds.length > 1 && !locked.has(path) && allowed.get(path) !== agentIds.join(","))
    .map(([path, agentIds]) => ({ projectId, path, agentIds }));
  return { overlaps, locks };
}

export function touchFiles(projectId: string): void {
  publish({ type: "files", projectId, ...filesOf(projectId) });
}

// ------------------------------------------------------------------ activity

export function note(text: string, about: { projectId?: string | null; personId?: string | null; agentId?: string | null }): void {
  const row: Activity = {
    id: newId("act"),
    at: now(),
    text,
    projectId: about.projectId ?? null,
    personId: about.personId ?? null,
    agentId: about.agentId ?? null,
  };
  run(
    "insert into activity (id, at, project_id, person_id, agent_id, text) values (?, ?, ?, ?, ?, ?)",
    row.id,
    row.at,
    row.projectId,
    row.personId,
    row.agentId,
    row.text,
  );
  publish({ type: "activity", row });
}

// ------------------------------------------------------------------ everything

export function snapshot(viewer: PersonRow): Snapshot {
  const projects = all<ProjectRow>("select * from projects order by name collate nocase").map(projectView);
  const files = projects.map((project) => filesOf(project.id));
  return {
    me: { ...personView(viewer), online: true },
    team: { name: setting("team") ?? "Crowd Controll" },
    server: { version: VERSION, local: isLocal(), agentsOnServer: agentsHere() !== "off" },
    people: all<PersonRow>("select * from people where removed_at is null order by created_at").map(personView),
    computers: all<ComputerRow>("select * from computers where removed_at is null order by is_server desc, created_at").map(computerView),
    projects,
    tasks: all<TaskRow>("select * from tasks order by position").map(taskView),
    agents: all<AgentRow>("select * from agents order by created_at").map((row) => agentView(row, viewer.id)),
    overlaps: files.flatMap((item) => item.overlaps),
    locks: files.flatMap((item) => item.locks),
    activity: all<Activity>(
      "select id, at, project_id as projectId, person_id as personId, agent_id as agentId, text from activity order by seq desc limit 200",
    ).map((row) => ({ ...row })),
    github: one<{ login: string }>("select login from github where person_id = ?", viewer.id) ?? null,
    pushKey: setting("push.public"),
  };
}
