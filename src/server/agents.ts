/** The life of an agent: started, working, asking, ready, done. */
import type { AgentBrief, ProjectBrief, Report, Reports, Touched } from "../shared/protocol.ts";
import { inSentence, pickName, titleFrom } from "../shared/names.ts";
import { LIVE_STATES, type Answer, type Ask, type Attachment, type CodeComment, type Item, type Leash } from "../shared/types.ts";
import { commandIn } from "../shared/commands.ts";
import { commentsText } from "../shared/comments.ts";
import { attach, dropFiles, handOver } from "./attachments.ts";
import { agentsHere, atLeast, type PersonRow } from "./auth.ts";
import {
  addItem,
  agentRow,
  computerRow,
  computerView,
  filesOf,
  itemsOf,
  mayRead,
  note,
  projectRow,
  publishItem,
  saveAgent,
  saveItem,
  taskRow,
  touchAgent,
  touchComputer,
  touchFiles,
  touchProject,
  touchTask,
  trials,
  type AgentRow,
  type ComputerRow,
  type ProjectRow,
} from "./board.ts";
import { checked } from "./commands.ts";
import { digest, seal, secret, unseal } from "./crypto.ts";
import { all, atomic, newId, now, one, run } from "./db.ts";
import { tokenOn, type KeptPull } from "./github.ts";
import { ask, connectedSince, customHarnesses, heard, isConnected, mention, settleCall, tell } from "./hub.ts";
import { notAllowed, Oops } from "./oops.ts";
import { notify } from "./push.ts";
import { heardTrial, keepTrials } from "./trials.ts";

const openAsk = (row: AgentRow) => (row.ask ? (JSON.parse(row.ask) as Ask) : null);

/** Its program is in the middle of a turn. An agent that ended its turn with a question is not. */
export const isLive = (row: AgentRow) => LIVE_STATES.includes(row.state) && !(row.state === "asking" && openAsk(row)?.later);

const memory = globalThis as unknown as { crowdDelivered?: Map<string, number> };
/** When each agent last got a message, to tell a fresh start from a lost turn. */
const delivered = (): Map<string, number> => (memory.crowdDelivered ??= new Map());

// ------------------------------------------------------------------ who may do what

export function mayUse(person: PersonRow, computer: ComputerRow): boolean {
  if (computer.removed_at) return false;
  if (computer.is_server === 1) return agentsHere() !== "off";
  return computer.owner_id === person.id || computer.shared === 1;
}

/** Its owner, and teammates once the owner opened it to the team. */
export function steerable(person: PersonRow, agentId: string): AgentRow {
  const row = agentRow(agentId);
  if (!atLeast(person, "member")) throw notAllowed();
  if (row.owner_id !== person.id && row.open !== 1) throw notAllowed(`${row.name} belongs to a teammate. They can open it to the team.`);
  return row;
}

/** Its owner or an admin: things that end an agent or change what it may do. */
export function ownedAgent(person: PersonRow, agentId: string): AgentRow {
  const row = agentRow(agentId);
  // Someone who became a viewer still owns agents, but may no longer do anything with them.
  if (!atLeast(person, "member")) throw notAllowed();
  if (row.owner_id !== person.id && !atLeast(person, "admin")) throw notAllowed(`Only ${row.name}'s owner or an admin can do that.`);
  return row;
}

export function readable(person: PersonRow, agentId: string): AgentRow {
  const row = agentRow(agentId);
  if (!mayRead(row, person.id)) throw notAllowed("This conversation is private. Its owner can open it to the team.");
  return row;
}

// ------------------------------------------------------------------ briefs

export function projectBrief(project: ProjectRow, computerId: string): ProjectBrief {
  const checkout = one<{ path: string | null; state: string }>(
    "select path, state from checkouts where project_id = ? and computer_id = ?",
    project.id,
    computerId,
  );
  return {
    id: project.id,
    slug: project.slug,
    name: project.name,
    path: checkout?.path ?? null,
    remote: project.remote,
    defaultBranch: project.default_branch,
    guide: project.guide,
    setup: project.setup,
  };
}

export function agentBrief(row: AgentRow): AgentBrief {
  const token = row.token ? unseal(row.token) : null;
  if (!token) throw new Oops("token", "This agent can no longer be reached. Start a new one.");
  return {
    id: row.id,
    name: row.name,
    title: taskRow(row.task_id).title,
    harness: row.harness,
    command: customHarnesses().find((item) => item.id === row.harness)?.command ?? null,
    model: row.model,
    effort: row.effort,
    leash: row.leash,
    planning: row.planning === 1,
    token,
    branch: row.branch,
    folder: row.folder,
    session: row.session,
  };
}

// ------------------------------------------------------------------ start and talk

export interface StartInput {
  projectId: string;
  text: string;
  title?: string;
  /** Uploaded before. What belongs to the task comes along anyway. */
  files?: string[];
  taskId?: string;
  computerId: string;
  harness: string;
  model?: string | null;
  effort?: string | null;
  leash: Leash;
  /** Show a plan first. */
  planning?: boolean;
  open?: boolean;
  parentId?: string | null;
}

export function nextTaskNumber(projectId: string): number {
  return (one<{ top: number | null }>("select max(number) as top from tasks where project_id = ?", projectId)?.top ?? 0) + 1;
}

export function startAgent(person: PersonRow, input: StartInput): { agentId: string; taskId: string } {
  if (!atLeast(person, "member")) throw notAllowed("Viewers can look around but not start agents. Ask an admin to change your role.");
  const text = input.text.trim();
  if (!text) throw new Oops("invalid", "Say what should get done.");
  const project = projectRow(input.projectId);
  const computer = computerRow(input.computerId);
  if (!mayUse(person, computer)) throw notAllowed(`${computer.name} is not shared with the team.`);
  if (!isConnected(computer.id)) tell(computer.id, { type: "ping" }); // throws the right sentence
  const harness = computerView(computer).harnesses.find((item) => item.id === input.harness);
  if (!harness?.available) {
    throw new Oops("no_harness", `${harness?.label ?? "That agent"} is not installed on ${inSentence(computer.name)}.${harness?.hint ? ` ${harness.hint}` : ""}`);
  }
  if (!project.remote && !projectBrief(project, computer.id).path) {
    throw new Oops("no_folder", `${project.name} is a folder on another computer. Pick that computer, or connect the project to GitHub.`);
  }
  const { model, effort, planning } = checked(harness, { model: input.model ?? null, effort: input.effort ?? null, planning: input.planning ?? false });
  const id = newId("agt");
  const token = secret();
  const { taskId, files } = atomic(() => {
    let task = input.taskId;
    if (task) {
      const existing = taskRow(task);
      if (existing.project_id !== project.id) throw new Oops("invalid", "That task is in another project.");
      if (existing.done === 1) throw new Oops("invalid", "That task is done. Reopen it first.");
      const before = existing.agent_id ? one<AgentRow>("select * from agents where id = ?", existing.agent_id) : undefined;
      if (before && before.state !== "done") throw new Oops("taken", `${before.name} is already on that task.`, 409);
    } else {
      task = newId("tsk");
      const number = nextTaskNumber(project.id);
      run(
        "insert into tasks (id, number, project_id, title, position, assignee_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
        task,
        number,
        project.id,
        input.title?.trim() || titleFrom(text),
        number,
        person.id,
        person.id,
        now(),
      );
    }
    const taken = new Set(all<{ name: string }>("select name from agents where state <> 'done'").map((row) => row.name));
    const name = pickName(taken);
    run(
      `insert into agents (id, name, project_id, task_id, computer_id, owner_id, parent_id, harness, model, effort, leash, planning, state, doing, token_hash, token, open, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'starting', 'Getting ready', ?, ?, ?, ?, ?)`,
      id,
      name,
      project.id,
      task,
      computer.id,
      person.id,
      input.parentId ?? null,
      harness.id,
      model,
      effort,
      input.leash,
      Number(planning),
      digest(token),
      seal(token),
      input.open ? 1 : 0,
      now(),
      now(),
    );
    run("update tasks set agent_id = ?, assignee_id = coalesce(assignee_id, ?) where id = ?", id, person.id, task);
    return { taskId: task, files: [...handOver(task, id), ...attach(person, input.files ?? [], { agentId: id })] };
  });
  const row = agentRow(id);
  touchTask(taskId);
  touchAgent(id);
  const first = addItem(id, { kind: "person", text, by: person.id, ...(files.length > 0 && { files }) });
  note(`${person.name} put ${row.name} on “${taskRow(taskId).title}”`, { projectId: project.id, personId: person.id, agentId: id });
  deliver(row, text, person.id, [first.id], files);
  return { agentId: id, taskId };
}

/** How much of an old conversation an agent is told again: the beginning, and the latest. */
const RECALL = 24_000;

function earlier(agentId: string, except: string[]): string {
  const items = itemsOf(agentId);
  const said = items
    .slice(items.findLastIndex((item) => item.fresh) + 1)
    .filter((item) => !item.queued && !except.includes(item.id))
    .flatMap((item) => {
      if (item.kind === "agent" && item.text) return `You: ${item.text}`;
      if (item.kind === "person" && (item.text || item.files || item.comments)) {
        const along = item.files ? `(with ${item.files.map((file) => file.name).join(", ")})` : "";
        return `${(item.by && one<{ name: string }>("select name from people where id = ?", item.by)?.name) || "Person"}: ${[item.text, item.comments && commentsText(item.comments), along].filter(Boolean).join(" ")}`;
      }
      if (item.kind === "note" && item.queued === false && item.text) return `Crowd Controll: ${item.text}`;
      if (item.kind === "ask" && item.ask?.kind === "plan" && item.answer) return `You showed this plan:\n${item.answer.plan ?? item.ask.detail}\nAnswer: ${item.answer.note ?? "approved"}`;
      if (item.kind === "ask" && item.ask?.kind === "question" && item.answer) return item.ask.questions.map((question) => `You asked: ${question.question}\nAnswer: ${item.answer!.answers?.[question.id]?.join(", ") ?? ""}`);
      return [];
    });
  const [first, ...rest] = said.map((text) => (text.length > RECALL / 3 ? `${text.slice(0, RECALL / 3)}…` : text));
  if (first === undefined) return "";
  let left = RECALL - first.length;
  const latest: string[] = [];
  for (const text of rest.reverse()) {
    if ((left -= text.length) < 0) break;
    latest.unshift(text);
  }
  return [first, ...(latest.length < rest.length ? ["(…)"] : []), ...latest].join("\n\n");
}

/** `sent`: the entries of the conversation that make up this message. */
function deliver(row: AgentRow, text: string, personId: string, sent: string[], files: Attachment[] = []): void {
  const project = projectRow(row.project_id);
  try {
    tell(row.computer_id, {
      type: "prompt",
      agent: agentBrief(row),
      project: projectBrief(project, row.computer_id),
      text,
      files,
      earlier: earlier(row.id, sent),
      cloneToken: project.github ? tokenOn(personId, computerRow(row.computer_id)) : null,
    });
    delivered().set(row.id, Date.now());
    sendLocks(row);
  } catch (error) {
    if (!(error instanceof Oops)) throw error;
    saveAgent(row.id, { state: "failed", doing: null, unseen: 1 });
    addItem(row.id, { kind: "note", tone: "bad", text: error.message });
  }
}

/** Agents whose current turn was cut short on purpose, to hand them a new message right away. */
const cutIn = globalThis as unknown as { crowdCutIn?: Set<string> };
const handover = (): Set<string> => (cutIn.crowdCutIn ??= new Set());

export interface Message {
  text: string;
  /** Uploaded before. */
  files?: string[];
  comments?: CodeComment[];
  /** Goes to the agent with the message. People see it folded away. */
  along?: string;
  /** Do not wait for the end of the current turn. */
  interrupt?: boolean;
}

/** Everything a message says, as the one text an agent reads. */
const wordsOf = (item: Item): string => [item.text, item.comments && commentsText(item.comments), item.output].filter(Boolean).join("\n\n");

export function say(person: PersonRow, agentId: string, { text, files = [], comments = [], along, interrupt }: Message): void {
  const row = steerable(person, agentId);
  const clean = text.trim();
  if (!clean && files.length === 0 && comments.length === 0) throw new Oops("invalid", "Write a message first.");
  if (row.state === "done") throw new Oops("done", `${row.name} is finished and has gone home. Start a new agent instead.`);
  const open = openAsk(row);
  // Whoever writes while a plan waits for a yes wants something else in it.
  const planned = open?.kind === "plan" && row.state === "asking" && isConnected(row.computer_id);
  if (planned && files.length === 0 && !along) return answer(person, agentId, open.id, { option: "no", note: [clean, comments.length > 0 && commentsText(comments)].filter(Boolean).join("\n\n") });
  stay(row);
  const came = attach(person, files, { agentId });
  addItem(agentId, { kind: "person", text: clean, by: person.id, queued: true, ...(came.length > 0 && { files: came }), ...(comments.length > 0 && { comments }), ...(along && { output: along }), ...forLater(row) });
  if (!isLive(row)) sendQueued(row);
  else if (interrupt || planned) sendNow(person, agentId);
}

/** Ends the current turn early, so waiting messages go out now. */
export function sendNow(person: PersonRow, agentId: string): void {
  const row = steerable(person, agentId);
  if (!isLive(row)) return void sendQueued(row);
  handover().add(agentId);
  tell(row.computer_id, { type: "interrupt", agentId });
}

/** Nobody is there to read it right now. */
const forLater = (row: AgentRow) => (!isLive(row) && !isConnected(row.computer_id) ? { forLater: true } : {});

/** A message from the board itself: a finished helper, or a settled overlap. */
export function tellAgent(row: AgentRow, text: string): void {
  if (row.state === "done") return;
  addItem(row.id, { kind: "note", text, queued: true, ...forLater(row) });
  if (!isLive(row) && !leaving().has(row.id)) sendQueued(row);
}

/**
 * What was sent to an agent before it failed or was stopped, without any sign that it arrived.
 * "Please try again" alone would mean nothing to it.
 */
function unheard(row: AgentRow): Item[] {
  if (row.state !== "failed" && row.state !== "stopped") return [];
  const items = itemsOf(row.id).filter((item) => !item.queued);
  const lastSign = items.findLastIndex((item) => item.kind !== "person" && item.kind !== "note");
  return items.slice(lastSign + 1).filter((item) => item.kind === "person" || item.queued === false);
}

function sendQueued(row: AgentRow): boolean {
  if (!isConnected(row.computer_id)) return false;
  const queued = itemsOf(row.id).filter((item) => item.queued);
  if (queued.length === 0) return false;
  // A command only works alone. The rest follows when it is done.
  const command = queued.findIndex((item) => item.kind === "person" && commandIn(item.text ?? ""));
  const waiting = command < 0 ? queued : queued.slice(0, command || 1);
  // They were said now, not when they were typed: move them below what the agent did meanwhile.
  for (const item of waiting) {
    run("delete from items where id = ?", item.id);
    publishItem({ type: "itemGone", agentId: row.id, itemId: item.id }, row.id);
    saveItem({ ...item, queued: false, forLater: undefined, at: now() });
  }
  const lost = command === 0 ? [] : unheard(row).filter((item) => !waiting.some((other) => other.id === item.id || (!item.files && wordsOf(other) === wordsOf(item))));
  const message = [...lost, ...waiting];
  saveAgent(row.id, { state: "starting", doing: "Reading your message", ask: null, unseen: 0 });
  deliver(agentRow(row.id), message.map(wordsOf).join("\n\n"), row.owner_id, message.map((item) => item.id), message.flatMap((item) => item.files ?? []));
  return true;
}

export function unqueue(person: PersonRow, agentId: string, itemId: string): void {
  steerable(person, agentId);
  const item = itemsOf(agentId).find((entry) => entry.id === itemId);
  if (!item?.queued) throw new Oops("sent", "That message was already sent.");
  run("delete from items where id = ?", itemId);
  dropFiles(agentId, item.files);
  publishItem({ type: "itemGone", agentId, itemId }, agentId);
}

export function answer(person: PersonRow, agentId: string, askId: string, given: Answer): void {
  const row = steerable(person, agentId);
  const open = openAsk(row);
  if (!open || open.id !== askId) throw new Oops("answered", "Someone already answered that, or it is no longer needed.", 409);
  if (open.kind !== "question" && !open.options.some((option) => option.id === given.option)) throw new Oops("invalid", "Pick one of the answers.");
  if (open.kind === "question" && open.questions.some((question) => !(given.answers?.[question.id]?.length))) {
    throw new Oops("invalid", "Answer every question first.");
  }
  const item = itemsOf(agentId).find((entry) => entry.id === askId);
  const saveAnswer = () => item && saveItem({ ...item, answer: given, answeredBy: person.id });
  if (open.later) {
    if (!isConnected(row.computer_id)) tell(row.computer_id, { type: "ping" }); // throws the right sentence
    saveAnswer();
    const words = open.questions.map((question) => `${question.question}\n→ ${(given.answers?.[question.id] ?? []).join(", ")}`).join("\n\n");
    if (row.state !== "asking") {
      // Answered before the agent finished its last sentence.
      saveAgent(agentId, { ask: null, unseen: 0 });
      addItem(agentId, { kind: "note", text: words, queued: true });
      return;
    }
    saveAgent(agentId, { ask: null, state: "starting", doing: "Reading your answer", unseen: 0 });
    deliver(agentRow(agentId), words, person.id, [askId]);
    return;
  }
  tell(row.computer_id, { type: "answer", agentId, askId, answer: given });
  saveAnswer();
  const approved = open.kind === "plan" && open.options.find((option) => option.id === given.option)?.tone === "yes";
  saveAgent(agentId, { ask: null, state: "working", doing: open.kind !== "plan" ? "Carrying on" : approved ? "Getting to work" : "Changing the plan", unseen: 0, ...(approved && { planning: 0 }) });
}

export function stop(person: PersonRow, agentId: string): void {
  halt(steerable(person, agentId));
}

function halt(row: AgentRow): void {
  if (!isLive(row)) return;
  mention(row.computer_id, { type: "interrupt", agentId: row.id });
  if (!isConnected(row.computer_id)) finishTurn(row, "stopped");
}

/** Someone left. Nobody could answer their agents any more, so those stop where they are. An admin can take over. */
export function leaveBehind(personId: string): void {
  for (const row of all<AgentRow>("select * from agents where owner_id = ? and state <> 'done'", personId)) {
    if (isLive(row)) halt(row);
    // It ended its turn with a question, and waits for an answer that will not come.
    else if (row.state === "asking") finishTurn(row, "stopped");
  }
  // What they had not begun is there for everyone again.
  for (const { id } of all<{ id: string }>("select id from tasks where assignee_id = ? and done = 0 and agent_id is null", personId)) {
    run("update tasks set assignee_id = null where id = ?", id);
    touchTask(id);
  }
}

/** Goes on with what someone began who has left since. What was said comes along, because without it nobody could. */
export function takeOver(person: PersonRow, agentId: string): void {
  if (!atLeast(person, "admin")) throw notAllowed("An admin can take over what someone left behind.");
  const row = agentRow(agentId);
  const before = one<PersonRow>("select * from people where id = ?", row.owner_id)!;
  if (!before.removed_at) throw notAllowed(`${row.name} works for ${before.name}, who is still on the team.`);
  if (row.state === "done") throw new Oops("invalid", `${row.name} is done already.`);
  run("update tasks set assignee_id = ? where id = ? and assignee_id = ?", person.id, row.task_id, before.id);
  touchTask(row.task_id);
  addItem(row.id, { kind: "note", text: `${person.name} took over from ${before.name}.` });
  saveAgent(row.id, { owner_id: person.id });
  note(`${person.name} took over ${row.name} from ${before.name}`, { projectId: row.project_id, personId: person.id, agentId: row.id });
}

export function setLeash(person: PersonRow, agentId: string, leash: Leash): void {
  const row = agentRow(agentId);
  // More freedom is a decision about the owner's computer, so only the owner makes it.
  if (row.owner_id !== person.id || !atLeast(person, "member")) throw notAllowed(`Only ${row.name}'s owner can change what it may do.`);
  saveAgent(agentId, { leash });
  mention(row.computer_id, { type: "leash", agentId, leash });
}

export function setOpen(person: PersonRow, agentId: string, open: boolean): void {
  const row = agentRow(agentId);
  if (row.owner_id !== person.id) throw notAllowed(`Only ${row.name}'s owner can share the conversation.`);
  saveAgent(agentId, { open: open ? 1 : 0 });
}

export function seen(person: PersonRow, agentId: string): void {
  const row = agentRow(agentId);
  if (row.owner_id === person.id && row.unseen === 1) saveAgent(agentId, { unseen: 0 });
}

// ------------------------------------------------------------------ the end

async function clearCopy(row: AgentRow, keepBranch: boolean): Promise<void> {
  mention(row.computer_id, { type: "close", agentId: row.id });
  trials().delete(row.id);
  const repo = projectBrief(projectRow(row.project_id), row.computer_id).path;
  if (!row.folder || !row.branch || !repo) return;
  run(
    "insert or replace into chores (agent_id, computer_id, repo, folder, branch, keep_branch, created_at) values (?, ?, ?, ?, ?, ?, ?)",
    row.id,
    row.computer_id,
    repo,
    row.folder,
    row.branch,
    Number(keepBranch),
    now(),
  );
  if (isConnected(row.computer_id)) await tidy(row.computer_id, row.id);
}

/** A working copy whose agent went home. It waits here until its computer has cleared it away. */
interface Chore {
  agent_id: string;
  computer_id: string;
  repo: string;
  folder: string;
  branch: string;
  keep_branch: number;
  problem: string | null;
}

const busy = globalThis as unknown as { crowdTidying?: Set<string> };

/** Clears away what is left of agents that went home, also while their computer was off. */
export async function tidy(computerId: string, only?: string): Promise<void> {
  const doing = (busy.crowdTidying ??= new Set());
  for (const chore of all<Chore>("select * from chores where computer_id = ? and agent_id = coalesce(?, agent_id) order by created_at", computerId, only ?? null)) {
    if (doing.has(chore.agent_id)) continue;
    doing.add(chore.agent_id);
    try {
      // Someone made room by hand, and another agent has moved in since.
      const taken = one("select 1 from agents where computer_id = ? and folder = ? and state <> 'done' and id <> ?", computerId, chore.folder, chore.agent_id);
      if (!taken) await ask(computerId, "cleanup", { repo: chore.repo, folder: chore.folder, branch: chore.branch, keepBranch: chore.keep_branch === 1 });
      run("delete from chores where agent_id = ?", chore.agent_id);
      if (chore.problem && one("select 1 from agents where id = ?", chore.agent_id)) addItem(chore.agent_id, { kind: "note", tone: "good", text: `Its last changes are on the branch ${chore.branch} now.` });
    } catch (error) {
      const { message, code } = error as Oops;
      // Offline again, or too slow: that comes round again by itself.
      if (code !== "computer") return;
      console.error(`cleanup of ${chore.folder}:`, message);
      if (chore.keep_branch === 0 || message === chore.problem || !one("select 1 from agents where id = ?", chore.agent_id)) continue;
      run("update chores set problem = ? where agent_id = ?", message, chore.agent_id);
      addItem(chore.agent_id, { kind: "note", tone: "bad", text: `Its last changes are not on the branch yet. They are still in \`${chore.folder}\`. ${message}` });
    } finally {
      doing.delete(chore.agent_id);
    }
  }
}

const goodbyes = globalThis as unknown as { crowdLeaving?: Set<string> };
const leaving = (): Set<string> => (goodbyes.crowdLeaving ??= new Set());

/** Refuses while someone else is at it. */
export const stay = (row: AgentRow): void => {
  if (leaving().has(row.id)) throw new Oops("busy", `Someone is merging, publishing or closing the work of ${row.name} right now. Try again in a moment.`);
};

/** Merging, publishing, closing and discarding take a moment. Until then nobody else can do the same, or give the agent more work. */
export async function ending<T>(row: AgentRow, work: () => Promise<T>): Promise<T> {
  stay(row);
  leaving().add(row.id);
  try {
    return await work();
  } finally {
    leaving().delete(row.id);
    // It stays after all, because its work did not fit, and another agent's message came in meanwhile.
    const after = one<AgentRow>("select * from agents where id = ?", row.id);
    if (after && after.state !== "done" && !isLive(after)) sendQueued(after);
  }
}

/** One agent keeps no more than this. Larger changes are listed without their text. */
const RESULT = 2_000_000;

/** What the agent changed goes away with its working copy, so it is kept here. Has to happen before the merge. */
export async function keepResult(row: AgentRow): Promise<void> {
  if (!row.folder || !isConnected(row.computer_id)) return;
  const { files, truncated } = await ask(row.computer_id, "changes", { folder: row.folder, base: projectRow(row.project_id).default_branch }, 20_000).catch(() => ({ files: [], truncated: false }));
  if (files.length === 0 || !one("select id from agents where id = ?", row.id)) return;
  let left = RESULT;
  const kept = files.map((file) => ((left -= file.patch?.length ?? 0) < 0 ? { ...file, patch: null } : file));
  run("insert into results (agent_id, data) values (?, ?) on conflict (agent_id) do update set data = excluded.data", row.id, JSON.stringify({ files: kept, truncated }));
}

/** The work is in: the agent goes home and its task is done. */
export async function finish(row: AgentRow, how: string, personId: string | null, keepBranch: boolean): Promise<void> {
  // Merged here, and seen on GitHub at the same moment.
  if (agentRow(row.id).state === "done") return;
  const at = now();
  endWriting(row.id, true);
  atomic(() => {
    run("update tasks set done = 1, done_at = ? where id = ?", at, row.task_id);
    run("delete from files where agent_id = ?", row.id);
    run("update agents set token = null, token_hash = null where id = ?", row.id);
  });
  addItem(row.id, { kind: "note", tone: "good", text: how });
  saveAgent(row.id, { state: "done", doing: null, ask: null, unseen: 0 });
  touchTask(row.task_id);
  touchFiles(row.project_id);
  note(`${row.name}: ${how}`, { projectId: row.project_id, personId, agentId: row.id });
  await clearCopy(row, keepBranch);
}

export async function markDone(person: PersonRow, agentId: string): Promise<void> {
  const row = ownedAgent(person, agentId);
  if (row.state === "done") return;
  await ending(row, async () => {
    await keepResult(row);
    const later = row.branch && !isConnected(row.computer_id) && computerRow(row.computer_id).removed_at === null;
    const where = row.branch ? ` Its branch ${row.branch} stays.${later ? " Its computer is off, so the last changes get there when it is back." : ""}` : "";
    await finish(row, `Closed by ${person.name}.${where}`, person.id, true);
  });
}

/** Throws the work away. The task goes back to the to-do list. */
export async function discard(person: PersonRow, agentId: string): Promise<void> {
  const row = ownedAgent(person, agentId);
  await ending(row, async () => {
    await clearCopy(row, false);
    const task = taskRow(row.task_id);
    atomic(() => {
      run("update tasks set agent_id = null, done = 0, done_at = null where id = ? and agent_id = ?", task.id, row.id);
      run("delete from agents where id = ?", row.id);
    });
    touchAgent(row.id);
    touchTask(task.id);
    touchFiles(row.project_id);
    note(`${person.name} sent ${row.name} home and dropped its changes`, { projectId: row.project_id, personId: person.id });
  });
}

export async function merge(person: PersonRow, agentId: string): Promise<void> {
  const row = ownedAgent(person, agentId);
  if (row.state === "done") throw new Oops("done", `${row.name} is already finished.`);
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Wait for it, or stop it first.`);
  const project = projectRow(row.project_id);
  const repo = projectBrief(project, row.computer_id).path;
  if (!row.folder || !row.branch || !repo) throw new Oops("nothing", `${row.name} has nothing to merge yet.`);
  const { folder, branch } = row;
  await ending(row, async () => {
    await keepResult(row);
    await ask(row.computer_id, "merge", { folder, branch, base: project.default_branch, repo, message: taskRow(row.task_id).title, token: project.github ? tokenOn(person.id, computerRow(row.computer_id)) : null }).catch((error: Error) => {
      if (error.message.startsWith("CONFLICT ")) throw new Oops("conflict", error.message.slice(9), 409);
      throw error;
    });
    await finish(row, `Merged into ${project.default_branch} by ${person.name}.`, person.id, false);
  });
}

// ------------------------------------------------------------------ files

export function sendLocks(row: AgentRow): void {
  const { locks } = filesOf(row.project_id);
  mention(row.computer_id, {
    type: "locks",
    agentId: row.id,
    paths: locks.filter((lock) => lock.agentId !== row.id).map((lock) => ({ path: lock.path, holder: agentRow(lock.agentId).name })),
  });
}

export function locksChanged(projectId: string): void {
  touchFiles(projectId);
  for (const row of all<AgentRow>("select * from agents where project_id = ? and state in ('starting','working','asking')", projectId)) sendLocks(row);
}

/** Someone decided who gets files that several agents are changing. `keep` is an agent, or "all" to let it be. */
export function settle(person: PersonRow, projectId: string, paths: string[], keep: string): void {
  if (!atLeast(person, "member")) throw notAllowed();
  const open = filesOf(projectId).overlaps.filter((item) => paths.includes(item.path));
  if (open.length === 0) throw new Oops("settled", "Someone already settled that.", 409);
  const involved = [...new Set(open.flatMap((overlap) => overlap.agentIds))].map(agentRow);
  for (const { agentIds } of open) {
    if (!atLeast(person, "admin") && !involved.some((row) => agentIds.includes(row.id) && row.owner_id === person.id)) {
      throw notAllowed("Only the people whose agents share this file can settle it.");
    }
    if (keep !== "all" && !agentIds.includes(keep)) throw new Oops("invalid", "Pick one of the agents that share the file.");
  }
  const files = open.length === 1 ? open[0]!.path : `${open.length} files`;
  if (keep === "all") {
    atomic(() => {
      for (const { path, agentIds } of open) {
        run(
          "insert into allowed_overlaps (project_id, path, agents) values (?, ?, ?) on conflict (project_id, path) do update set agents = excluded.agents",
          projectId,
          path,
          agentIds.join(","),
        );
      }
    });
    note(`${person.name} lets ${involved.map((row) => row.name).join(" and ")} both change ${files}`, { projectId, personId: person.id });
    touchFiles(projectId);
    return;
  }
  const winner = agentRow(keep);
  const lost = new Map(involved.map((row) => [row.id, { undo: [] as string[], leave: [] as string[] }]));
  atomic(() => {
    for (const { path, agentIds } of open) {
      for (const agentId of agentIds) {
        if (agentId === winner.id) continue;
        const changed = all("select 1 from files where agent_id = ? and path = ? and changed = 1", agentId, path).length > 0;
        lost.get(agentId)![changed ? "undo" : "leave"].push(path);
      }
      run("update files set locked = 1 where agent_id = ? and path = ?", winner.id, path);
      run("delete from files where project_id = ? and path = ? and agent_id <> ?", projectId, path, winner.id);
    }
  });
  note(`${person.name} gave ${files} to ${winner.name}`, { projectId, personId: person.id, agentId: winner.id });
  locksChanged(projectId);
  for (const row of involved) {
    const { undo, leave } = lost.get(row.id)!;
    const gone = [...undo, ...leave];
    if (gone.length === 0) continue;
    const names = gone.map((path) => `\`${path}\``).join(", ");
    const one = gone.length === 1;
    tellAgent(
      row,
      `${names} now ${one ? "belongs" : "belong"} to ${winner.name}, another agent on this project. ${
        undo.length === 0
          ? `Leave ${one ? "it" : "them"} alone`
          : `Undo your changes to ${one ? "that file" : undo.length === gone.length ? "those files" : undo.map((path) => `\`${path}\``).join(", ")}, leave ${one ? "it" : "them"} alone from here on,`
      } and carry on with the rest of your task.`,
    );
  }
}

export function unlock(person: PersonRow, projectId: string, path: string): void {
  if (!atLeast(person, "member")) throw notAllowed();
  const lock = filesOf(projectId).locks.find((item) => item.path === path);
  if (!lock) return;
  ownedAgent(person, lock.agentId);
  run("update files set locked = 0 where project_id = ? and path = ?", projectId, path);
  locksChanged(projectId);
}

export function touched(row: AgentRow, { files, tree }: Touched): void {
  const before = new Set(filesOf(row.project_id).overlaps.map((item) => item.path));
  const paths = new Set(files.map((file) => file.path));
  atomic(() => {
    for (const { path } of all<{ path: string }>("select path from files where agent_id = ? and changed = 1", row.id)) {
      if (!paths.has(path)) run("update files set changed = 0 where agent_id = ? and path = ?", row.id, path);
    }
    for (const path of paths) {
      run(
        "insert into files (agent_id, project_id, path, changed) values (?, ?, ?, 1) on conflict (agent_id, path) do update set changed = 1",
        row.id,
        row.project_id,
        path,
      );
    }
    run("delete from files where agent_id = ? and changed = 0 and claimed = 0 and locked = 0", row.id);
  });
  const sizes = {
    files: files.length,
    added: files.reduce((sum, file) => sum + file.added, 0),
    removed: files.reduce((sum, file) => sum + file.removed, 0),
  };
  // The same again is no news. Whoever waits longest comes first, and this would send them to the back.
  const known = one<typeof sizes>("select files, added, removed from agents where id = ?", row.id);
  if (known?.files !== sizes.files || known.added !== sizes.added || known.removed !== sizes.removed) saveAgent(row.id, sizes);
  const pr = row.pr ? (JSON.parse(row.pr) as KeptPull) : null;
  if (pr?.state === "open" && pr.tree && tree && pr.behind !== (tree !== pr.tree)) savePullRequest(row.id, { ...pr, behind: tree !== pr.tree });
  touchFiles(row.project_id);
  warnAbout(row, before);
}

/** Tells both sides once, when a new overlap appears. */
export function warnAbout(row: AgentRow, before: ReadonlySet<string>): void {
  for (const overlap of filesOf(row.project_id).overlaps) {
    if (before.has(overlap.path) || !overlap.agentIds.includes(row.id)) continue;
    const rows = overlap.agentIds.map(agentRow);
    note(`${rows.map((item) => item.name).join(" and ")} are both changing ${overlap.path}`, { projectId: row.project_id, agentId: row.id });
    for (const owner of new Set(rows.map((item) => item.owner_id))) {
      notify(owner, {
        title: "Two agents, one file",
        body: `${rows.map((item) => item.name).join(" and ")} are both changing ${overlap.path}. Decide who gets it.`,
        url: `/p/${projectRow(row.project_id).slug}`,
        tag: `overlap-${row.project_id}`,
      });
    }
  }
}

// ------------------------------------------------------------------ what computers report

const streams = globalThis as unknown as { crowdStreams?: Map<string, Item> };
/** Text that is still being written, so someone who opens the page mid-sentence sees the start of it. */
const streaming = (): Map<string, Item> => (streams.crowdStreams ??= new Map());

/** How much of a conversation is sent at a time. */
const PAGE = 500;

export function conversation(agentId: string, before?: string): { items: Item[]; more: boolean } {
  const found = itemsOf(agentId, PAGE + 1, before);
  const more = found.length > PAGE;
  const items = more ? found.slice(1) : found;
  if (before) return { items, more };
  const known = new Set(items.map((item) => item.id));
  return { items: [...items, ...[...streaming().values()].filter((item) => item.agentId === agentId && !known.has(item.id))], more };
}

/** Whoever is interrupted in the middle of a sentence has still said the first half. */
function endWriting(agentId: string, keep: boolean): void {
  for (const [id, item] of streaming()) {
    if (item.agentId !== agentId) continue;
    streaming().delete(id);
    if (keep && item.text?.trim() && !one("select id from items where id = ?", id)) saveItem(item);
  }
}

function finishTurn(row: AgentRow, outcome: "ready" | "stopped" | "failed", error?: string): void {
  endWriting(row.id, outcome !== "ready");
  const cut = itemsOf(row.id).filter((item) => item.kind === "ask" && !item.answer && item.tone !== "info" && !(outcome === "ready" && item.ask?.later));
  for (const item of cut) saveItem({ ...item, tone: "info" });
  if (outcome === "failed") addItem(row.id, { kind: "note", tone: "bad", text: error ?? "Something went wrong and the agent stopped." });
  const question = openAsk(agentRow(row.id));
  if (outcome === "ready" && question?.later) {
    saveAgent(row.id, { state: "asking", doing: null, unseen: 1 });
    if (sendQueued(agentRow(row.id))) return;
    notify(row.owner_id, { title: `${row.name} needs an answer`, body: question.title, url: `/a/${row.id}`, tag: row.id });
    return;
  }
  const onPurpose = handover().delete(row.id);
  if (outcome === "stopped" && !onPurpose) addItem(row.id, { kind: "note", text: error ?? "Stopped." });
  saveAgent(row.id, { state: outcome, doing: null, ask: null, unseen: outcome === "stopped" ? 0 : 1 });
  if ((outcome === "ready" || (outcome === "stopped" && onPurpose)) && sendQueued(agentRow(row.id))) return;
  if (outcome === "stopped") return;
  const task = taskRow(row.task_id);
  const project = projectRow(row.project_id);
  notify(row.owner_id, {
    title: outcome === "ready" ? `${row.name} is ready for a look` : `${row.name} ran into a problem`,
    body: outcome === "ready" ? `${task.title} · ${project.name}` : (error ?? task.title),
    url: `/a/${row.id}`,
    tag: row.id,
  });
  const parent = row.parent_id ? one<AgentRow>("select * from agents where id = ?", row.parent_id) : undefined;
  if (parent && parent.state !== "done") {
    const last = itemsOf(row.id).findLast((item) => item.kind === "agent")?.text ?? "";
    tellAgent(
      parent,
      outcome === "ready"
        ? `${row.name}, the helper you started for “${task.title}”, finished on branch \`${row.branch}\`.${last ? ` It says:\n\n${last}` : ""}`
        : `${row.name}, the helper you started for “${task.title}”, failed: ${error ?? "unknown reason"}`,
    );
  }
}

const counts = globalThis as { crowdCounts?: Map<string, { run: string; next: number }> };

/** What a computer sends. When our answer got lost, it sends the same again. */
export function handleReports(computerId: string, { run: from, first, got, reports }: Reports): void {
  heard(computerId, from, got);
  // Just a sign of life.
  if (reports.length === 0) return;
  const known = (counts.crowdCounts ??= new Map());
  const count = known.get(computerId);
  const had = from && count?.run === from ? Math.max(0, count.next - first!) : 0;
  if (from) known.set(computerId, { run: from, next: Math.max(first! + reports.length, count?.run === from ? count.next : 0) });
  for (const report of reports.slice(had)) {
    try {
      handleReport(computerId, report);
    } catch (error) {
      // One bad report must not hold back the ones behind it.
      console.error(`report ${report.type}:`, error);
    }
  }
}

function handleReport(computerId: string, report: Report): void {
  if (report.type === "reply") return settleCall(computerId, report);
  if (report.type === "harnesses") {
    run(
      "update computers set harnesses = ?, git = ?, platform = ?, version = ?, last_seen = ? where id = ?",
      JSON.stringify(report.harnesses),
      report.git === undefined ? null : Number(report.git),
      report.platform,
      report.version,
      now(),
      computerId,
    );
    touchComputer(computerId);
    return;
  }
  if (report.type === "running") {
    const alive = new Set(report.agentIds);
    keepTrials(computerId, report.trialIds ?? []);
    // What was decided while it was away, in case it did not hear of it.
    for (const id of alive) {
      const row = one<AgentRow>("select * from agents where id = ? and computer_id = ?", id, computerId);
      if (!row || row.state === "done") mention(computerId, { type: "close", agentId: id });
      else if (row.state === "stopped") mention(computerId, { type: "interrupt", agentId: id });
      else mention(computerId, { type: "leash", agentId: id, leash: row.leash });
    }
    for (const askId of report.askIds ?? []) {
      const item = one<{ agent_id: string; data: string }>("select agent_id, data from items where id = ? and agent_id in (select id from agents where computer_id = ?)", askId, computerId);
      const given = item && (JSON.parse(item.data) as Item).answer;
      if (item && given) mention(computerId, { type: "answer", agentId: item.agent_id, askId, answer: given });
    }
    for (const row of all<AgentRow>("select * from agents where computer_id = ? and state in ('starting','working','asking')", computerId)) {
      const fresh = (delivered().get(row.id) ?? 0) > (connectedSince(computerId) ?? 0);
      if (!isLive(row) || fresh || alive.has(row.id)) continue;
      const waiting = itemsOf(row.id).some((item) => item.queued);
      if (waiting) {
        // Someone wrote to it meanwhile, and that is the message to carry on with.
        addItem(row.id, { kind: "note", text: `${row.name} was cut off because the computer restarted. It carries on now.` });
        handover().add(row.id);
        finishTurn(row, "stopped");
      } else finishTurn(row, "failed", `${row.name} was cut off because the computer restarted. Send a message to carry on.`);
    }
    for (const row of all<AgentRow>("select * from agents where computer_id = ? and state <> 'done'", computerId)) {
      if (!isLive(row) && !leaving().has(row.id) && itemsOf(row.id).some((item) => item.queued && item.forLater)) sendQueued(row);
    }
    void tidy(computerId);
    return;
  }

  const agentId = report.type === "item" ? report.item.agentId : report.agentId;
  const row = one<AgentRow>("select * from agents where id = ?", agentId);
  if (report.type === "placed" && (!row || (row.computer_id === computerId && row.state === "done"))) {
    // Sent home while its folder was being made. Nobody knew of that folder until now.
    void ask(computerId, "cleanup", { repo: report.projectPath, folder: report.folder, branch: report.branch, keepBranch: false }).catch((error: Error) => console.error(`cleanup of ${report.folder}:`, error.message));
    return;
  }
  // A computer only ever reports on its own agents.
  if (!row || row.computer_id !== computerId || row.state === "done") return;

  switch (report.type) {
    case "placed": {
      run(
        `insert into checkouts (project_id, computer_id, path, state) values (?, ?, ?, 'ready')
         on conflict (project_id, computer_id) do update set path = excluded.path, state = 'ready', detail = null`,
        row.project_id,
        computerId,
        report.projectPath,
      );
      touchProject(row.project_id);
      saveAgent(agentId, { folder: report.folder, branch: report.branch, state: "working" });
      return;
    }
    case "session":
      return saveAgent(agentId, { session: report.session }, true);
    case "doing":
      if (row.state === "stopped") return;
      if (row.state === "starting") return saveAgent(agentId, { state: "working", doing: report.doing });
      if (row.doing !== report.doing) saveAgent(agentId, { doing: report.doing });
      return;
    case "item": {
      const kept = streaming().get(report.item.id);
      streaming().delete(report.item.id);
      return saveItem({ ...report.item, at: kept?.at ?? report.item.at });
    }
    case "delta": {
      const item = streaming().get(report.itemId) ?? { id: report.itemId, agentId, at: now(), kind: "agent" as const, text: "" };
      const before = item.text ?? "";
      item.text = `${before}${report.text}`;
      streaming().set(report.itemId, item);
      return publishItem({ type: "delta", agentId, itemId: report.itemId, at: before.length, text: report.text }, agentId);
    }
    case "ask": {
      saveItem({ id: report.ask.id, agentId, at: report.ask.at, kind: "ask", ask: report.ask });
      saveAgent(agentId, { ask: JSON.stringify(report.ask), state: "asking", doing: null, unseen: 1 });
      return notify(row.owner_id, {
        title: report.ask.kind === "plan" ? `${row.name} has a plan` : `${row.name} needs an answer`,
        body: report.ask.kind === "plan" ? `Have a look, and say if it fits: ${taskRow(row.task_id).title}` : report.ask.kind === "question" ? report.ask.title : `${report.ask.title}${report.ask.detail ? `: ${report.ask.detail.slice(0, 120)}` : ""}`,
        url: `/a/${agentId}`,
        tag: agentId,
      });
    }
    case "again":
      // While its work is being merged, that is no longer of interest.
      if (row.state === "ready" && !leaving().has(agentId)) saveAgent(agentId, { state: "working", doing: "Carrying on", unseen: 0 });
      return;
    case "planning":
      if (row.planning !== Number(report.on)) saveAgent(agentId, { planning: Number(report.on) });
      return;
    case "askGone":
      if (row.ask && (JSON.parse(row.ask) as Ask).id === report.askId) saveAgent(agentId, { ask: null, state: "working" });
      return;
    case "trial":
      return heardTrial(agentId, report.trial);
    case "touched":
      return touched(row, report);
    case "turn":
      // Stopped from here while its computer was away.
      if (report.outcome === "stopped" && row.state === "stopped") return;
      finishTurn(row, report.outcome, report.error);
      // So that a closed laptop does not keep anyone from looking at the work.
      if (row.files > 0) void keepResult(row);
      else run("delete from results where agent_id = ?", agentId);
  }
}

/** An agent without a way to ask inside its turn: it ends the turn, and the answer comes as a message. */
export function askLater(row: AgentRow, question: string, options: string[]): void {
  const later: Ask = {
    id: newId("ask"),
    kind: "question",
    title: question,
    detail: null,
    options: [],
    questions: [{ id: "answer", question, options: options.map((label) => ({ id: label, label })) }],
    at: now(),
    later: true,
  };
  saveItem({ id: later.id, agentId: row.id, at: later.at, kind: "ask", ask: later });
  saveAgent(row.id, { ask: JSON.stringify(later) });
}

export function savePullRequest(agentId: string, pr: KeptPull): void {
  saveAgent(agentId, { pr: JSON.stringify(pr) });
}
