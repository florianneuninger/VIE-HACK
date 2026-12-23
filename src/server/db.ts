import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/** Everything this server keeps lives in one folder: the database, its key, cloned repositories. */
export function crowdHome(): string {
  return process.env.CROWD_HOME?.trim() || path.join(homedir(), ".crowdcontroll");
}

export function now(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("base64url").replace(/[-_]/g, "x")}`;
}

/** Each entry runs once, in order. Add to the end, never edit one that shipped. */
const MIGRATIONS: string[] = [
  `
  create table settings (key text primary key, value text not null) strict;

  create table people (
    id text primary key,
    name text not null,
    email text unique collate nocase,
    password text,
    role text not null check (role in ('owner','admin','member','viewer')),
    created_at text not null,
    last_seen text,
    removed_at text
  ) strict;

  create table sessions (
    hash text primary key,
    person_id text not null references people(id) on delete cascade,
    device text,
    created_at text not null,
    seen_at text not null,
    expires_at text not null
  ) strict;
  create index sessions_person on sessions(person_id);

  -- Links that let someone in: a new teammate, or a person who lost their password.
  create table invites (
    hash text primary key,
    id text not null unique,
    kind text not null check (kind in ('join','reset')),
    role text,
    person_id text references people(id) on delete cascade,
    created_by text references people(id) on delete set null,
    created_at text not null,
    expires_at text not null,
    used_at text
  ) strict;

  create table computers (
    id text primary key,
    name text not null,
    owner_id text references people(id) on delete cascade,
    is_server integer not null default 0,
    shared integer not null default 0,
    token_hash text unique,
    platform text,
    version text,
    harnesses text not null default '[]',
    created_at text not null,
    last_seen text
  ) strict;

  create table link_codes (
    hash text primary key,
    person_id text not null references people(id) on delete cascade,
    expires_at text not null
  ) strict;

  create table harnesses (
    id text primary key,
    label text not null,
    command text not null,
    created_by text references people(id) on delete set null
  ) strict;

  create table projects (
    id text primary key,
    slug text not null unique,
    name text not null,
    remote text,
    github text,
    default_branch text not null default 'main',
    guide text not null default '',
    setup text not null default '',
    created_at text not null,
    created_by text references people(id) on delete set null
  ) strict;

  create table checkouts (
    project_id text not null references projects(id) on delete cascade,
    computer_id text not null references computers(id) on delete cascade,
    path text,
    state text not null,
    detail text,
    primary key (project_id, computer_id)
  ) strict;

  create table tasks (
    id text primary key,
    number integer not null,
    project_id text not null references projects(id) on delete cascade,
    title text not null,
    notes text not null default '',
    done integer not null default 0,
    needs text not null default '[]',
    agent_id text,
    assignee_id text references people(id) on delete set null,
    issue text,
    position real not null,
    created_by text references people(id) on delete set null,
    created_at text not null,
    done_at text,
    unique (project_id, number)
  ) strict;

  create table agents (
    id text primary key,
    name text not null,
    project_id text not null references projects(id) on delete cascade,
    task_id text not null references tasks(id) on delete cascade,
    computer_id text not null references computers(id) on delete cascade,
    owner_id text not null references people(id) on delete cascade,
    parent_id text,
    harness text not null,
    model text,
    leash text not null,
    state text not null,
    doing text,
    ask text,
    branch text,
    folder text,
    session text,
    token_hash text unique,
    token text,
    added integer not null default 0,
    removed integer not null default 0,
    files integer not null default 0,
    pr text,
    open integer not null default 0,
    unseen integer not null default 0,
    created_at text not null,
    updated_at text not null
  ) strict;
  create index agents_project on agents(project_id);
  create index agents_task on agents(task_id);

  create table items (
    seq integer primary key autoincrement,
    id text not null unique,
    agent_id text not null references agents(id) on delete cascade,
    at text not null,
    data text not null
  ) strict;
  create index items_agent on items(agent_id, seq);

  -- Which agent is changing or has reserved which file.
  create table files (
    agent_id text not null references agents(id) on delete cascade,
    project_id text not null references projects(id) on delete cascade,
    path text not null,
    changed integer not null default 0,
    claimed integer not null default 0,
    locked integer not null default 0,
    primary key (agent_id, path)
  ) strict;
  create index files_path on files(project_id, path);

  -- Overlaps someone looked at and allowed. The key lists the agents it was allowed for.
  create table allowed_overlaps (
    project_id text not null references projects(id) on delete cascade,
    path text not null,
    agents text not null,
    primary key (project_id, path)
  ) strict;

  create table activity (
    seq integer primary key autoincrement,
    id text not null,
    at text not null,
    project_id text,
    person_id text,
    agent_id text,
    text text not null
  ) strict;

  create table github (
    person_id text primary key references people(id) on delete cascade,
    login text not null,
    token text not null,
    connected_at text not null
  ) strict;

  create table push (
    endpoint text primary key,
    person_id text not null references people(id) on delete cascade,
    keys text not null,
    created_at text not null
  ) strict;
  `,
  `
  -- 0 when Git is missing there. Null when the computer did not say.
  alter table computers add column git integer;

  -- What an agent changed, for when its working copy is gone.
  create table results (
    agent_id text primary key references agents(id) on delete cascade,
    data text not null
  ) strict;
  `,
  `
  -- A computer that was disconnected. It stays here for the agents that ran on it and for what was said with them.
  alter table computers add column removed_at text;
  `,
  `
  -- Working copies whose agent went home. Their computer clears them away, if need be when it is back.
  create table chores (
    agent_id text primary key,
    computer_id text not null references computers(id) on delete cascade,
    repo text not null,
    folder text not null,
    branch text not null,
    keep_branch integer not null,
    problem text,
    created_at text not null
  ) strict;

  -- The first commit of a project without a remote. By this it is known again after it was moved.
  alter table projects add column root text;
  `,
  `
  -- Pictures and files. Of a task, of the conversation with an agent, or uploaded and not sent yet.
  create table attachments (
    id text primary key,
    name text not null,
    type text not null,
    size integer not null,
    data blob not null,
    person_id text references people(id) on delete set null,
    task_id text references tasks(id) on delete cascade,
    agent_id text references agents(id) on delete cascade,
    created_at text not null
  ) strict;
  create index attachments_task on attachments(task_id) where task_id is not null;
  create index attachments_agent on attachments(agent_id) where agent_id is not null;
  `,
  `
  -- The command that starts the project, to try out what an agent did.
  alter table projects add column run text not null default '';
  `,
  `
  -- How hard an agent thinks, and whether it shows a plan before it changes anything.
  alter table agents add column effort text;
  alter table agents add column planning integer not null default 0;
  `,
];

/** Without its database the server is of no use. The message says why, and what to do. */
export const CANNOT_OPEN = "CannotOpen";
const cannotOpen = (message: string) => Object.assign(new Error(message), { name: CANNOT_OPEN });

function open(): DatabaseSync {
  const home = crowdHome();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = path.join(home, "crowd.db");
  try {
    return upToDate(file);
  } catch (error) {
    if ((error as Error).name === CANNOT_OPEN) throw error;
    const copy = `${file}.before-${MIGRATIONS.length}`;
    throw cannotOpen(
      `Cannot open ${file}: ${(error as Error).message}.\nNothing in it was changed. ${existsSync(copy) ? `How it was before the update is in ${copy}.` : "If you have a backup, the readme says how to bring it back."}`,
    );
  }
}

function upToDate(file: string): DatabaseSync {
  const database = new DatabaseSync(file);
  database.exec("pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000; pragma synchronous = normal;");
  try {
    chmodSync(file, 0o600);
  } catch {
    // Some volumes do not support modes.
  }
  const version = (database.prepare("pragma user_version").get() as { user_version: number }).user_version;
  if (version > MIGRATIONS.length) {
    throw cannotOpen(`${file} was written by a newer Crowd Controll. Update this one, or go back to a backup from before.`);
  }
  if (version > 0 && version < MIGRATIONS.length) {
    // In case the update goes wrong, or someone wants to go back.
    const copy = `${file}.before-${MIGRATIONS.length}`;
    rmSync(copy, { force: true });
    database.prepare("vacuum into ?").run(copy);
    chmodSync(copy, 0o600);
  }
  // All of it or nothing, also when several versions were left out.
  database.exec("begin");
  try {
    for (const step of MIGRATIONS.slice(version)) database.exec(step);
    database.exec(`pragma user_version = ${MIGRATIONS.length}`);
    database.exec("commit");
  } catch (error) {
    database.exec("rollback");
    database.close();
    throw error;
  }
  return database;
}

// Next.js can load this module more than once in one process. All copies share one connection.
const shared = globalThis as unknown as { crowdDb?: DatabaseSync; crowdDbDepth?: number };

export function db(): DatabaseSync {
  shared.crowdDb ??= open();
  return shared.crowdDb;
}

export function all<T>(text: string, ...params: SQLInputValue[]): T[] {
  return db().prepare(text).all(...params) as T[];
}

export function one<T>(text: string, ...params: SQLInputValue[]): T | undefined {
  return db().prepare(text).get(...params) as T | undefined;
}

export function run(text: string, ...params: SQLInputValue[]): number {
  return Number(db().prepare(text).run(...params).changes);
}

/** Everything in `body` lands, or nothing does. Calls inside a call join the outer one. */
export function atomic<T>(body: () => T): T {
  const depth = shared.crowdDbDepth ?? 0;
  if (depth > 0) return body();
  db().exec("begin immediate");
  shared.crowdDbDepth = 1;
  try {
    const result = body();
    db().exec("commit");
    return result;
  } catch (error) {
    db().exec("rollback");
    throw error;
  } finally {
    shared.crowdDbDepth = 0;
  }
}

export function setting(key: string): string | null {
  return one<{ value: string }>("select value from settings where key = ?", key)?.value ?? null;
}

export function saveSetting(key: string, value: string): void {
  run("insert into settings (key, value) values (?, ?) on conflict (key) do update set value = excluded.value", key, value);
}
