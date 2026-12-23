/** Every action a person can take, by name. The browser calls POST /api/do/<name>. */
import { z } from "zod";
import { ROLES, type Role } from "../shared/types.ts";
import * as agents from "./agents.ts";
import { MOST_FILES } from "./attachments.ts";
import * as auth from "./auth.ts";
import { touchPerson } from "./board.ts";
import * as commands from "./commands.ts";
import * as computers from "./computers.ts";
import { run, saveSetting } from "./db.ts";
import * as github from "./github.ts";
import { customHarnesses } from "./hub.ts";
import { publish } from "./live.ts";
import { Oops } from "./oops.ts";
import * as projects from "./projects.ts";
import * as trials from "./trials.ts";
import { notify, pushKeys } from "./push.ts";

export interface Caller {
  person: auth.PersonRow;
  session: string;
  origin: string;
}

const id = z.string().min(1).max(64);
const text = z.string().max(100_000);
const short = z.string().max(300);
const path = z.string().min(1).max(4096);
const leash = z.enum(["short", "normal", "off"]);
const role = z.enum(ROLES as [Role, ...Role[]]);
const files = z.array(id).max(MOST_FILES);
const comments = z.array(z.object({ path, where: z.string().max(100), code: z.string().max(20_000), text: z.string().trim().min(1).max(10_000) })).max(100);

const PUSH_HOSTS = ["googleapis.com", "push.apple.com", "push.services.mozilla.com", "notify.windows.com"];

function action<S extends z.ZodType, R>(input: S, run: (caller: Caller, input: z.infer<S>) => R) {
  return { input, run };
}

export const actions = {
  // you
  updateProfile: action(z.object({ name: short.optional(), email: short.optional() }), async ({ person }, input) => {
    await auth.updateProfile(person, input);
    touchPerson(person.id);
  }),
  changePassword: action(z.object({ current: short.optional(), next: short }), async ({ person, session }, input) => {
    await auth.changePassword(person, input);
    auth.endOtherSessions(person.id, session);
  }),
  signOutElsewhere: action(z.object({}), ({ person, session }) => auth.endOtherSessions(person.id, session)),

  // team
  renameTeam: action(z.object({ name: short }), ({ person }, { name }) => {
    auth.requireRole(person, "admin");
    const clean = name.trim().slice(0, 60);
    if (!clean) throw new Oops("invalid", "Give the team a name.");
    saveSetting("team", clean);
    publish({ type: "team", name: clean });
  }),
  invite: action(z.object({ role }), ({ person, origin }, input) => {
    auth.requireRole(person, "admin");
    return { link: `${origin}/join/${auth.createInvite(person, input.role)}` };
  }),
  invites: action(z.object({}), ({ person }) => {
    auth.requireRole(person, "admin");
    return { invites: auth.openInvites() };
  }),
  cancelInvite: action(z.object({ id }), ({ person }, input) => {
    auth.requireRole(person, "admin");
    auth.cancelInvite(input.id);
  }),
  resetLink: action(z.object({ personId: id }), ({ person, origin }, { personId }) => {
    auth.requireRole(person, "admin");
    return { link: `${origin}/join/${auth.createReset(person, personId)}` };
  }),
  setRole: action(z.object({ personId: id, role }), ({ person }, input) => {
    auth.requireRole(person, "admin");
    auth.setRole(person, input.personId, input.role);
    touchPerson(input.personId);
    touchPerson(person.id);
  }),
  removePerson: action(z.object({ personId: id }), ({ person }, { personId }) => {
    if (personId !== person.id) auth.requireRole(person, "admin");
    auth.removePerson(person, personId);
    computers.letGoAllOf(personId);
    agents.leaveBehind(personId);
    touchPerson(personId);
  }),

  // computers
  linkCode: action(z.object({}), ({ person }) => ({ code: computers.createLinkCode(person) })),
  updateComputer: action(z.object({ id, name: short.optional(), shared: z.boolean().optional() }), ({ person }, { id, ...patch }) =>
    computers.updateComputer(person, id, patch),
  ),
  removeComputer: action(z.object({ id }), ({ person }, input) => computers.removeComputer(person, input.id)),
  lookAgain: action(z.object({ id }), ({ person }, input) => computers.lookAgain(person, input.id)),
  addHarness: action(z.object({ label: short, command: z.array(z.string().max(500)).max(40) }), ({ person }, input) => ({
    id: computers.saveHarness(person, input),
  })),
  removeHarness: action(z.object({ id }), ({ person }, input) => computers.removeHarness(person, input.id)),
  harnesses: action(z.object({}), () => ({ harnesses: customHarnesses() })),

  // projects
  browse: action(z.object({ computerId: id, path: path.nullable() }), ({ person }, input) => projects.browse(person, input.computerId, input.path)),
  addFolder: action(z.object({ computerId: id, path, init: z.boolean().optional() }), async ({ person }, input) => ({
    id: await projects.addFolder(person, input.computerId, input.path, input.init),
  })),
  addRepo: action(z.object({ computerId: id, github: short.optional(), url: z.string().max(1000).optional() }), async ({ person }, input) => ({
    id: await projects.addRemote(person, input.computerId, input),
  })),
  addSample: action(z.object({ computerId: id }), async ({ person }, input) => ({ id: await projects.addSample(person, input.computerId) })),
  prepare: action(z.object({ projectId: id, computerId: id }), ({ person }, input) => void projects.prepare(person, input.projectId, input.computerId)),
  updateProject: action(
    z.object({ id, name: short.optional(), guide: text.optional(), setup: z.string().max(2000).optional(), run: z.string().max(2000).optional(), defaultBranch: short.optional() }),
    ({ person }, { id, ...patch }) => projects.updateProject(person, id, patch),
  ),
  removeProject: action(z.object({ id }), ({ person }, input) => projects.removeProject(person, input.id)),
  listFiles: action(z.object({ projectId: id, agentId: id.optional() }), async ({ person }, input) => ({
    files: await projects.listFiles(person, input.projectId, input.agentId),
  })),
  readDoc: action(z.object({ projectId: id, path }), async ({ person }, input) => ({ text: await projects.readDoc(person, input.projectId, input.path) })),

  // tasks
  addTask: action(z.object({ projectId: id, title: short, notes: text.optional(), needs: z.array(id).max(50).optional(), files: files.optional() }), ({ person }, input) => ({
    id: projects.addTask(person, input),
  })),
  updateTask: action(
    z.object({
      id,
      title: short.optional(),
      notes: text.optional(),
      needs: z.array(id).max(50).optional(),
      addFiles: files.optional(),
      dropFiles: files.optional(),
      assigneeId: id.nullable().optional(),
      done: z.boolean().optional(),
      position: z.number().optional(),
    }),
    ({ person }, { id, ...patch }) => projects.updateTask(person, id, patch),
  ),
  removeTask: action(z.object({ id }), ({ person }, input) => projects.removeTask(person, input.id)),
  issues: action(z.object({ projectId: id }), async ({ person }, input) => ({ issues: await projects.issuesFor(person, input.projectId) })),
  importIssues: action(z.object({ projectId: id, numbers: z.array(z.number().int()).max(100) }), async ({ person }, input) => ({
    added: await projects.importIssues(person, input.projectId, input.numbers),
  })),

  // agents
  start: action(
    z.object({
      projectId: id,
      text,
      title: short.optional(),
      files: files.optional(),
      taskId: id.optional(),
      computerId: id,
      harness: id,
      model: short.nullable().optional(),
      effort: short.nullable().optional(),
      leash,
      planning: z.boolean().optional(),
      open: z.boolean().optional(),
    }),
    ({ person }, input) => agents.startAgent(person, input),
  ),
  conversation: action(z.object({ agentId: id, before: id.optional() }), ({ person }, { agentId, before }) => {
    agents.readable(person, agentId);
    return agents.conversation(agentId, before);
  }),
  say: action(z.object({ agentId: id, text, files: files.optional(), comments: comments.optional(), interrupt: z.boolean().optional() }), ({ person }, { agentId, ...message }) =>
    agents.say(person, agentId, message),
  ),
  waysToTry: action(z.object({ agentId: id }), async ({ person }, input) => ({ commands: await trials.waysToTry(person, input.agentId) })),
  tryOut: action(z.object({ agentId: id, command: z.string().trim().min(1).max(2000).optional() }), ({ person }, input) => trials.tryOut(person, input.agentId, input.command)),
  stopTrial: action(z.object({ agentId: id }), ({ person }, input) => trials.stopTrial(person, input.agentId)),
  fixTrial: action(z.object({ agentId: id }), ({ person }, input) => trials.fixTrial(person, input.agentId)),
  sendNow: action(z.object({ agentId: id }), ({ person }, input) => agents.sendNow(person, input.agentId)),
  unqueue: action(z.object({ agentId: id, itemId: id }), ({ person }, input) => agents.unqueue(person, input.agentId, input.itemId)),
  answer: action(
    z.object({
      agentId: id,
      askId: z.string().max(200),
      answer: z.object({
        option: short.optional(),
        note: z.string().max(40_000).optional(),
        plan: text.optional(),
        answers: z.record(z.string().max(1000), z.array(z.string().max(4000)).max(20)).optional(),
      }),
    }),
    ({ person }, input) => agents.answer(person, input.agentId, input.askId, input.answer),
  ),
  tune: action(z.object({ agentId: id, model: short.nullable().optional(), effort: short.nullable().optional(), planning: z.boolean().optional() }), ({ person }, { agentId, ...patch }) => commands.tune(person, agentId, patch)),
  clear: action(z.object({ agentId: id }), ({ person }, input) => commands.clear(person, input.agentId)),
  aside: action(z.object({ agentId: id, question: z.string().trim().min(1).max(10_000) }), ({ person }, input) => commands.aside(person, input.agentId, input.question)),
  gauge: action(z.object({ agentId: id }), ({ person }, input) => commands.gauge(person, input.agentId)),
  commands: action(z.object({ agentId: id.optional(), projectId: id.optional(), computerId: id.optional(), harness: id.optional() }), async ({ person }, input) => ({ commands: await commands.commands(person, input) })),
  stop: action(z.object({ agentId: id }), ({ person }, input) => agents.stop(person, input.agentId)),
  setLeash: action(z.object({ agentId: id, leash }), ({ person }, input) => agents.setLeash(person, input.agentId, input.leash)),
  setOpen: action(z.object({ agentId: id, open: z.boolean() }), ({ person }, input) => agents.setOpen(person, input.agentId, input.open)),
  takeOver: action(z.object({ agentId: id }), ({ person }, input) => agents.takeOver(person, input.agentId)),
  seen: action(z.object({ agentId: id }), ({ person }, input) => agents.seen(person, input.agentId)),
  changes: action(z.object({ agentId: id }), ({ person }, input) => projects.changesOf(person, input.agentId)),
  revertFile: action(z.object({ agentId: id, path }), ({ person }, input) => projects.revertFile(person, input.agentId, input.path)),
  sortOut: action(z.object({ agentId: id }), ({ person }, input) => projects.sortOut(person, input.agentId)),
  fixChecks: action(z.object({ agentId: id }), ({ person }, input) => projects.fixChecks(person, input.agentId)),
  merge: action(z.object({ agentId: id }), ({ person }, input) => projects.mergeWork(person, input.agentId)),
  publish: action(z.object({ agentId: id, title: short.optional(), body: text.optional() }), async ({ person }, input) => ({
    pr: await projects.publishWork(person, input.agentId, input),
  })),
  markDone: action(z.object({ agentId: id }), ({ person }, input) => agents.markDone(person, input.agentId)),
  discard: action(z.object({ agentId: id }), ({ person }, input) => agents.discard(person, input.agentId)),
  settle: action(z.object({ projectId: id, paths: z.array(path).min(1).max(500), keep: id }), ({ person }, input) => agents.settle(person, input.projectId, input.paths, input.keep)),
  unlock: action(z.object({ projectId: id, path }), ({ person }, input) => agents.unlock(person, input.projectId, input.path)),

  // github
  connectGithub: action(z.object({ token: z.string().max(500) }), async ({ person }, input) => {
    const connected = await github.connectGithub(person.id, input.token);
    touchPerson(person.id);
    return connected;
  }),
  githubFromComputer: action(z.object({ computerId: id }), ({ person }, input) => computers.githubFromComputer(person, input.computerId)),
  disconnectGithub: action(z.object({}), ({ person }) => {
    github.disconnectGithub(person.id);
    touchPerson(person.id);
  }),
  repos: action(z.object({}), async ({ person }) => ({ repos: await github.listRepos(person.id) })),

  // notifications
  pushKey: action(z.object({}), () => ({ key: pushKeys().publicKey })),
  pushOn: action(z.object({ endpoint: z.url().max(2000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }), ({ person }, input) => {
    // The server posts to this address, so only the browsers' own push services are allowed.
    const { protocol, hostname } = new URL(input.endpoint);
    if (protocol !== "https:" || !PUSH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))) {
      throw new Oops("invalid", "This browser uses a notification service the server does not know.");
    }
    run(
      "insert into push (endpoint, person_id, keys, created_at) values (?, ?, ?, ?) on conflict (endpoint) do update set person_id = excluded.person_id, keys = excluded.keys",
      input.endpoint,
      person.id,
      JSON.stringify(input.keys),
      new Date().toISOString(),
    );
    notify(person.id, { title: "Notifications are on", body: "You will hear from your agents when they need you.", url: "/", tag: "hello" });
  }),
  pushOff: action(z.object({ endpoint: z.string().max(2000) }), ({ person }, input) => {
    run("delete from push where endpoint = ? and person_id = ?", input.endpoint, person.id);
  }),
};

export type Actions = typeof actions;
export type ActionName = keyof Actions;
export type ActionInput<N extends ActionName> = z.input<Actions[N]["input"]>;
export type ActionResult<N extends ActionName> = Awaited<ReturnType<Actions[N]["run"]>>;

export async function perform(name: string, caller: Caller, raw: unknown): Promise<unknown> {
  if (!Object.hasOwn(actions, name)) throw new Oops("unknown", "This page is older than the server. Reload it.", 404);
  const chosen = actions[name as ActionName] as { input: z.ZodType; run(caller: Caller, input: unknown): unknown };
  const parsed = chosen.input.safeParse(raw);
  if (!parsed.success) throw new Oops("invalid", `Something in that request is off: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  return (await chosen.run(caller, parsed.data)) ?? {};
}
