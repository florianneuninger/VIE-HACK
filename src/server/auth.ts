import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Role } from "../shared/types.ts";
import { checkPassword, digest, hashPassword, same, secret, shortCode } from "./crypto.ts";
import { all, atomic, crowdHome, newId, now, one, run, saveSetting, setting } from "./db.ts";
import { hangUp } from "./live.ts";
import { notAllowed, Oops } from "./oops.ts";

export interface PersonRow {
  id: string;
  name: string;
  email: string | null;
  password: string | null;
  role: Role;
  created_at: string;
  last_seen: string | null;
  removed_at: string | null;
}

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 60;

/**
 * Agents on the server itself. "inside": as the same system user, so they could read this server's own files.
 * Fine alone, a choice for a team. "apart": in a container of their own, see compose.yaml.
 */
export function agentsHere(): "off" | "inside" | "apart" {
  const wish = process.env.CROWD_AGENTS_ON_SERVER?.trim();
  if (wish === "apart") return "apart";
  return wish === "1" || (isLocal() && wish !== "0") ? "inside" : "off";
}

/** Running for one person on their own computer: no password, the door key opens it. */
export function isLocal(): boolean {
  return process.env.CROWD_LOCAL === "1";
}

export function later(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

export function needsSetup(): boolean {
  return one("select 1 from people where removed_at is null") === undefined;
}

/**
 * Printed in the terminal when the server starts. It proves that whoever opens the page
 * can also see that terminal, so a fresh server on the internet cannot be claimed by a stranger.
 */
export function doorKey(): string {
  const file = path.join(crowdHome(), "door.key");
  if (existsSync(file)) {
    const kept = readFileSync(file, "utf8").trim();
    if (kept) return kept;
  }
  const key = shortCode(3);
  writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return key;
}

function checkDoor(key: string, from: string): void {
  limit(`door:${from}`, 20);
  if (!same(doorKey(), key.trim().toUpperCase())) {
    throw new Oops("bad_key", "That code does not match. Copy it again from the terminal where the server started.", 403);
  }
}

// ------------------------------------------------------------------ attempts

const holder = globalThis as unknown as { crowdAttempts?: Map<string, number[]> };

const WINDOW = 10 * 60 * 1000;
const REMEMBERED = 50_000;

/**
 * At most `max` tries per key in ten minutes. Whatever strangers can use up is counted per address first,
 * so that nobody can use up someone else's tries.
 */
export function limit(key: string, max: number): void {
  const attempts = (holder.crowdAttempts ??= new Map<string, number[]>());
  const since = Date.now() - WINDOW;
  const recent = (attempts.get(key) ?? []).filter((at) => at > since);
  const full = recent.length >= max;
  if (!full) recent.push(Date.now());
  // Taken out and put back: the map stays in order of use, and keys that are being tried are never the ones to go.
  attempts.delete(key);
  attempts.set(key, recent);
  if (attempts.size > REMEMBERED) attempts.delete(attempts.keys().next().value!);
  if (full) throw new Oops("slow_down", "Too many tries. Wait ten minutes and try again.", 429);
}

// ------------------------------------------------------------------ sessions

/** Every session ends here, and with it the lines that were opened with it. */
function endSessions(which: string, ...values: string[]): void {
  run(`delete from sessions where ${which}`, ...values);
  hangUp((session) => !one("select 1 from sessions where hash = ?", session));
}

export function startSession(personId: string, device: string | null): string {
  const token = secret();
  const at = now();
  run(
    "insert into sessions (hash, person_id, device, created_at, seen_at, expires_at) values (?, ?, ?, ?, ?, ?)",
    digest(token),
    personId,
    device?.slice(0, 200) ?? null,
    at,
    at,
    later(SESSION_DAYS * DAY),
  );
  return token;
}

export function personFor(token: string | null): PersonRow | null {
  if (!token) return null;
  const row = one<PersonRow & { hash: string; seen_at: string; expires_at: string }>(
    `select people.*, sessions.hash, sessions.seen_at, sessions.expires_at from sessions
     join people on people.id = sessions.person_id
     where sessions.hash = ? and people.removed_at is null`,
    digest(token),
  );
  if (!row || row.expires_at < now()) return null;
  if (Date.now() - Date.parse(row.seen_at) > 5 * 60 * 1000) {
    run("update sessions set seen_at = ?, expires_at = ? where hash = ?", now(), later(SESSION_DAYS * DAY), row.hash);
    run("update people set last_seen = ? where id = ?", now(), row.id);
  }
  return row;
}

/** Nobody can use these any more. Runs when the server starts, and once a day. */
export function sweep(): void {
  endSessions("expires_at < ?", now());
  run("delete from invites where expires_at < ?", now());
  run("delete from link_codes where expires_at < ?", now());
}

export function endSession(token: string): void {
  endSessions("hash = ?", digest(token));
}

export function endOtherSessions(personId: string, keep: string | null): void {
  endSessions("person_id = ? and hash <> ?", personId, keep ? digest(keep) : "");
}

// ------------------------------------------------------------------ people

function cleanName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean.length === 0) throw new Oops("invalid", "Enter your name.");
  return clean.slice(0, 80);
}

function cleanEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Oops("invalid", "That email address looks incomplete.");
  return clean;
}

function checkNewPassword(password: string): void {
  if (password.length < 10) throw new Oops("weak_password", "Use at least 10 characters for the password.");
  if (password.length > 500) throw new Oops("weak_password", "That password is too long.");
}

export async function createOwner(input: { key: string; name: string; team: string; email?: string; password?: string; from: string }): Promise<string> {
  checkDoor(input.key, input.from);
  const name = cleanName(input.name);
  let email: string | null = null;
  let password: string | null = null;
  if (input.email || input.password || !isLocal()) {
    email = cleanEmail(input.email ?? "");
    checkNewPassword(input.password ?? "");
    password = await hashPassword(input.password!);
  }
  const id = newId("per");
  atomic(() => {
    if (!needsSetup()) throw new Oops("already_set_up", "This server already has an owner. Sign in instead.", 409);
    run("insert into people (id, name, email, password, role, created_at) values (?, ?, ?, ?, 'owner', ?)", id, name, email, password, now());
    saveSetting("team", input.team.trim().slice(0, 60) || `${name.split(" ")[0]}’s team`);
  });
  return id;
}

/** Local only: whoever has the door key is the person at this computer. */
export function enterLocal(key: string, from: string): string {
  if (!isLocal()) throw notAllowed("This server needs an email and a password.");
  checkDoor(key, from);
  const owner = one<{ id: string }>("select id from people where role = 'owner' and removed_at is null order by created_at limit 1");
  if (!owner) throw new Oops("needs_setup", "Set up this server first.", 409);
  return owner.id;
}

const DUMMY = "scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function signIn(input: { email: string; password: string; from: string }): Promise<string> {
  const email = input.email.trim().toLowerCase();
  limit(`from:${input.from}`, 60);
  limit(`in:${input.from}:${email}`, 10);
  // Many addresses working together. High enough that one stranger cannot lock the real person out.
  limit(`in:${email}`, 100);
  const person = one<PersonRow>("select * from people where email = ? and removed_at is null", email);
  // Always do the slow part, so a wrong email takes as long as a wrong password.
  const ok = await checkPassword(input.password, person?.password ?? DUMMY);
  if (!person?.password || !ok) throw new Oops("wrong_login", "That email and password do not match.", 401);
  return person.id;
}

export async function updateProfile(person: PersonRow, input: { name?: string; email?: string }): Promise<void> {
  const name = input.name === undefined ? person.name : cleanName(input.name);
  const email = input.email === undefined ? person.email : cleanEmail(input.email);
  if (email && one("select 1 from people where email = ? and id <> ?", email, person.id)) {
    throw new Oops("email_taken", "Someone else on this server uses that email.");
  }
  run("update people set name = ?, email = ? where id = ?", name, email, person.id);
}

export async function changePassword(person: PersonRow, input: { current?: string; next: string }): Promise<void> {
  if (!person.email) throw new Oops("email_first", "Add your email first. You sign in with it.");
  if (person.password) {
    limit(`pw:${person.id}`, 10);
    if (!(await checkPassword(input.current ?? "", person.password))) {
      throw new Oops("wrong_password", "The current password is not right.", 403);
    }
  }
  checkNewPassword(input.next);
  run("update people set password = ? where id = ?", await hashPassword(input.next), person.id);
}

// ------------------------------------------------------------------ invites

export interface InviteView {
  id: string;
  role: Role;
  createdAt: string;
  expiresAt: string;
}

export function createInvite(by: PersonRow, role: Role): string {
  if (role === "owner" || (role === "admin" && by.role !== "owner")) throw notAllowed("Only the owner can invite admins.");
  const code = secret(18);
  run(
    "insert into invites (hash, id, kind, role, created_by, created_at, expires_at) values (?, ?, 'join', ?, ?, ?, ?)",
    digest(code),
    newId("inv"),
    role,
    by.id,
    now(),
    later(7 * DAY),
  );
  return code;
}

export function createReset(by: PersonRow, personId: string): string {
  const person = one<PersonRow>("select * from people where id = ? and removed_at is null", personId);
  if (!person) throw new Oops("not_found", "That person is no longer on the team.", 404);
  if (person.role === "owner" && by.id !== person.id) throw notAllowed("Only the owner can reset their own password.");
  if (person.role === "admin" && by.role !== "owner" && by.id !== person.id) throw notAllowed("Only the owner can reset an admin's password.");
  return resetCode(personId, by.id);
}

function resetCode(personId: string, by: string | null): string {
  const code = secret(18);
  run("delete from invites where kind = 'reset' and person_id = ?", personId);
  run(
    "insert into invites (hash, id, kind, person_id, created_by, created_at, expires_at) values (?, ?, 'reset', ?, ?, ?, ?)",
    digest(code),
    newId("inv"),
    personId,
    by,
    now(),
    later(DAY),
  );
  return code;
}

/**
 * The way back in when nobody is left who could make a link: `npm run new-password` on the server.
 * That command writes a secret into this folder and sends the same one here, which only this system user can do.
 */
export function rescue(input: { proof: string; email: string }): string {
  const file = path.join(crowdHome(), "rescue.key");
  const kept = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  if (kept.length < 32 || !same(kept, input.proof)) throw notAllowed("Run npm run new-password on the server itself.");
  rmSync(file, { force: true });
  if (isLocal()) throw new Oops("invalid", "Nobody needs a password here. npm start opens it.");
  const people = all<PersonRow>("select * from people where removed_at is null and email is not null order by role = 'owner' desc, email");
  const person = people.find((item) => item.email === input.email.trim().toLowerCase());
  if (!person) throw new Oops("not_found", `${input.email.trim() ? "Nobody here uses that email." : "Say whose password, by email."} These accounts exist: ${people.map((item) => item.email).join(", ") || "none"}.`, 404);
  return resetCode(person.id, null);
}

export function openInvites(): InviteView[] {
  return all<{ id: string; role: Role; created_at: string; expires_at: string }>(
    "select id, role, created_at, expires_at from invites where kind = 'join' and used_at is null and expires_at > ? order by created_at desc",
    now(),
  ).map((row) => ({ id: row.id, role: row.role, createdAt: row.created_at, expiresAt: row.expires_at }));
}

export function cancelInvite(id: string): void {
  run("delete from invites where id = ? and used_at is null", id);
}

interface InviteRow {
  hash: string;
  kind: "join" | "reset";
  role: Role | null;
  person_id: string | null;
  created_by: string | null;
}

function openInvite(code: string, from: string): InviteRow {
  limit(`invite:${from}`, 100);
  const row = one<InviteRow>("select * from invites where hash = ? and used_at is null and expires_at > ?", digest(code), now());
  if (!row) throw new Oops("bad_invite", "This link was already used or has expired. Ask for a new one.", 404);
  return row;
}

export function describeInvite(code: string, address: string): { kind: "join" | "reset"; team: string; from: string | null; name: string | null; email: string | null; role: Role | null } {
  const row = openInvite(code, address);
  const from = row.created_by ? one<{ name: string }>("select name from people where id = ?", row.created_by) : undefined;
  const person = row.person_id ? one<PersonRow>("select * from people where id = ?", row.person_id) : undefined;
  return { kind: row.kind, team: setting("team") ?? "Crowd Controll", from: from?.name ?? null, name: person?.name ?? null, email: person?.email ?? null, role: row.role ?? null };
}

export async function useInvite(code: string, input: { name?: string; email?: string; password: string; from: string }): Promise<string> {
  const row = openInvite(code, input.from);
  checkNewPassword(input.password);
  const password = await hashPassword(input.password);
  return atomic(() => {
    // Checked again inside the transaction, so a link works once even when opened twice.
    const claimed = run("update invites set used_at = ? where hash = ? and used_at is null", now(), row.hash);
    if (claimed === 0) throw new Oops("bad_invite", "This link was already used. Ask for a new one.", 404);
    if (row.kind === "reset") {
      run("update people set password = ? where id = ?", password, row.person_id);
      endSessions("person_id = ?", row.person_id!);
      return row.person_id!;
    }
    const email = cleanEmail(input.email ?? "");
    if (one("select 1 from people where email = ? and removed_at is null", email)) {
      throw new Oops("email_taken", "That email already has an account here. Sign in instead.");
    }
    run("update people set email = null where email = ? and removed_at is not null", email);
    const id = newId("per");
    run(
      "insert into people (id, name, email, password, role, created_at) values (?, ?, ?, ?, ?, ?)",
      id,
      cleanName(input.name ?? ""),
      email,
      password,
      row.role ?? "member",
      now(),
    );
    return id;
  });
}

export function setRole(by: PersonRow, personId: string, role: Role): void {
  const person = one<PersonRow>("select * from people where id = ? and removed_at is null", personId);
  if (!person) throw new Oops("not_found", "That person is no longer on the team.", 404);
  if (person.id === by.id) throw notAllowed("You cannot change your own role.");
  if (person.role === "owner" || role === "owner") {
    if (by.role !== "owner") throw notAllowed("Only the owner can do that.");
  }
  if ((person.role === "admin" || role === "admin") && by.role !== "owner") throw notAllowed("Only the owner can change admins.");
  atomic(() => {
    // One owner at a time: handing it over makes the current owner an admin.
    if (role === "owner") run("update people set role = 'admin' where id = ?", by.id);
    run("update people set role = ? where id = ?", role, personId);
    if (!atLeast({ role }, "admin")) withdrawLinks(personId);
  });
}

export function removePerson(by: PersonRow, personId: string): void {
  const person = one<PersonRow>("select * from people where id = ? and removed_at is null", personId);
  if (!person) return;
  if (person.role === "owner") throw notAllowed("The owner cannot be removed. Hand over ownership first.");
  if (person.role === "admin" && by.role !== "owner" && by.id !== personId) throw notAllowed("Only the owner can remove an admin.");
  atomic(() => {
    run("update people set removed_at = ?, password = null where id = ?", now(), personId);
    endSessions("person_id = ?", personId);
    run("delete from github where person_id = ?", personId);
    run("delete from push where person_id = ?", personId);
    run("delete from invites where person_id = ? and used_at is null", personId);
    withdrawLinks(personId);
  });
}

/** Whoever may not let people in any more cannot do it with an old link either, least of all themselves. */
function withdrawLinks(personId: string): void {
  run("delete from invites where created_by = ? and used_at is null", personId);
}

const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export function atLeast(person: { role: Role }, role: Role): boolean {
  return RANK[person.role] >= RANK[role];
}

export function requireRole(person: { role: Role }, role: Role): void {
  if (!atLeast(person, role)) throw notAllowed();
}
