import { hostname } from "node:os";
import { inSentence } from "../shared/names.ts";
import { requireRole, atLeast, later, limit, type PersonRow } from "./auth.ts";
import { computerRow, touchComputer, touchPerson, touchProject, type AgentRow, type ComputerRow } from "./board.ts";
import { digest, secret, shortCode } from "./crypto.ts";
import { all, atomic, newId, now, one, run } from "./db.ts";
import { runnerBuild } from "./build.ts";
import { BEAT } from "./http.ts";
import { customHarnesses, disconnect, mention, isConnected, ask } from "./hub.ts";
import { notAllowed, Oops } from "./oops.ts";
import { connectGithub } from "./github.ts";

/** The row for this server itself. Its runner gets a fresh token on every start, unless it lives on its own and keeps one. */
export function serverComputer(token = secret()): { id: string; token: string } {
  const existing = one<ComputerRow>("select * from computers where is_server = 1");
  const id = existing?.id ?? newId("cmp");
  if (existing) run("update computers set token_hash = ? where id = ?", digest(token), id);
  else {
    const local = process.env.CROWD_LOCAL === "1";
    run(
      "insert into computers (id, name, is_server, shared, token_hash, created_at) values (?, ?, 1, 1, ?, ?)",
      id,
      local ? hostname().replace(/\.(local|lan|home)$/i, "") || "This computer" : "This server",
      digest(token),
      now(),
    );
  }
  return { id, token };
}

/** How many codes one person can have at a time. Someone may copy one here and then open the same dialog elsewhere. */
const CODES = 5;

/** Typed once on the computer that joins. Good for 15 minutes. */
export function createLinkCode(person: PersonRow): string {
  requireRole(person, "member");
  const code = shortCode(2);
  run("insert into link_codes (hash, person_id, expires_at) values (?, ?, ?)", digest(code), person.id, later(15 * 60 * 1000));
  run("delete from link_codes where person_id = ?1 and hash not in (select hash from link_codes where person_id = ?1 order by expires_at desc, rowid desc limit ?2)", person.id, CODES);
  return code;
}

export function redeemLinkCode(code: string, name: string, from: string): { computerId: string; token: string } {
  limit(`link:${from}`, 30);
  // Far too few to find one of 850 billion codes in the 15 minutes it is good for.
  limit("link", 10_000);
  const token = secret();
  const id = atomic(() => {
    const row = one<{ hash: string; person_id: string }>("select * from link_codes where hash = ? and expires_at > ?", digest(code.trim().toUpperCase()), now());
    if (!row) throw new Oops("bad_code", "This code was already used or has expired. Get a new one in Settings → Computers.", 403);
    run("delete from link_codes where hash = ?", row.hash);
    const made = newId("cmp");
    run(
      "insert into computers (id, name, owner_id, token_hash, created_at) values (?, ?, ?, ?, ?)",
      made,
      name.trim().slice(0, 60) || "Computer",
      row.person_id,
      digest(token),
      now(),
    );
    return made;
  });
  touchComputer(id);
  return { computerId: id, token };
}

export function computerForToken(token: string | null): ComputerRow | null {
  if (!token) return null;
  const row = one<ComputerRow>("select * from computers where token_hash = ?", digest(token));
  return row ?? null;
}

function managed(person: PersonRow, id: string): ComputerRow {
  const row = computerRow(id);
  if (row.removed_at) throw new Oops("not_found", `${row.name} is no longer connected.`, 404);
  if (row.owner_id !== person.id && !atLeast(person, "admin")) throw notAllowed(`Only the owner of ${inSentence(row.name)} or an admin can change it.`);
  return row;
}

export function updateComputer(person: PersonRow, id: string, patch: { name?: string; shared?: boolean }): void {
  const row = managed(person, id);
  if (patch.shared !== undefined && row.owner_id !== person.id) throw notAllowed(`Only the owner of ${inSentence(row.name)} can share it.`);
  run("update computers set name = ?, shared = ? where id = ?", patch.name?.trim().slice(0, 60) || row.name, (patch.shared ?? row.shared === 1) ? 1 : 0, id);
  touchComputer(id);
}

export function removeComputer(person: PersonRow, id: string): void {
  const row = managed(person, id);
  if (row.is_server === 1) throw notAllowed("The server itself cannot be removed.");
  const agents = all<AgentRow>("select * from agents where computer_id = ? and state <> 'done'", id);
  if (agents.length > 0) {
    throw new Oops("busy", `${agents.map((agent) => agent.name).join(", ")} ${agents.length === 1 ? "is" : "are"} still on ${inSentence(row.name)}. Finish or discard ${agents.length === 1 ? "it" : "them"} first.`);
  }
  letGo(id);
}

/** Its key stops working at once. The agents that ran there keep their place on the board, and people what was said with them. */
function letGo(id: string): void {
  const projects = all<{ id: string }>("select project_id as id from checkouts where computer_id = ?", id);
  run("update computers set removed_at = ?, token_hash = null, shared = 0 where id = ?", now(), id);
  run("delete from checkouts where computer_id = ?", id);
  run("delete from chores where computer_id = ?", id);
  disconnect(id);
  touchComputer(id);
  for (const project of projects) touchProject(project.id);
}

/** A computer leaves with its owner. */
export function letGoAllOf(personId: string): void {
  run("delete from link_codes where person_id = ?", personId);
  for (const { id } of all<{ id: string }>("select id from computers where owner_id = ? and removed_at is null", personId)) letGo(id);
}

export async function lookAgain(person: PersonRow, id: string): Promise<void> {
  managed(person, id);
  const { harnesses, git } = await ask(id, "probe", { custom: customHarnesses() }, 60_000);
  run("update computers set harnesses = ?, git = ? where id = ?", JSON.stringify(harnesses), git === undefined ? null : Number(git), id);
  touchComputer(id);
}

/** Uses the login of the `gh` program on a computer that belongs to this person. */
export async function githubFromComputer(person: PersonRow, id: string): Promise<{ login: string }> {
  const row = computerRow(id);
  const own = row.owner_id === person.id || (row.is_server === 1 && process.env.CROWD_LOCAL === "1" && person.role === "owner");
  if (!own) throw notAllowed("That login belongs to someone else.");
  const { token } = await ask(id, "githubToken", {}, 15_000);
  const connected = await connectGithub(person.id, token);
  touchPerson(person.id);
  return connected;
}

export function saveHarness(person: PersonRow, input: { label: string; command: string[] }): string {
  requireRole(person, "admin");
  const label = input.label.trim().slice(0, 40);
  const command = input.command.map((part) => part.trim()).filter(Boolean);
  if (!label || command.length === 0) throw new Oops("invalid", "Give it a name and a command.");
  if (command.some((part) => /[\0\n\r]/.test(part))) throw new Oops("invalid", "The command has to fit on one line.");
  const id = newId("har");
  run("insert into harnesses (id, label, command, created_by) values (?, ?, ?, ?)", id, label, JSON.stringify(command), person.id);
  announceHarnesses();
  return id;
}

export function removeHarness(person: PersonRow, id: string): void {
  requireRole(person, "admin");
  run("delete from harnesses where id = ?", id);
  announceHarnesses();
}

function announceHarnesses(): void {
  for (const row of all<ComputerRow>("select * from computers")) {
    if (isConnected(row.id)) mention(row.id, { type: "hello", computerId: row.id, custom: customHarnesses(), build: runnerBuild(), beat: BEAT });
  }
}
