/** What an agent can do on the board. Reached through the MCP server that runs next to it. */
import { TOOLS, type ToolInput, type ToolName } from "../shared/tools.ts";
import { LIVE_STATES } from "../shared/types.ts";
import { askLater, isLive, locksChanged, startAgent, tellAgent, warnAbout } from "./agents.ts";
import type { PersonRow } from "./auth.ts";
import { agentRow, computerView, computerRow, filesOf, itemsOf, note, projectRow, taskRow, touchFiles, touchTask, type AgentRow, type TaskRow } from "./board.ts";
import { digest } from "./crypto.ts";
import { all, atomic, one, run } from "./db.ts";
import { Oops } from "./oops.ts";
import { addTask, updateTask } from "./projects.ts";

export function agentForToken(token: string | null): AgentRow | null {
  if (!token) return null;
  // Whoever left the team does not act on the board through an agent either.
  return one<AgentRow>("select agents.* from agents join people on people.id = agents.owner_id where agents.token_hash = ? and agents.state <> 'done' and people.removed_at is null", digest(token)) ?? null;
}

const ownerOf = (agent: AgentRow) => one<PersonRow>("select * from people where id = ?", agent.owner_id)!;

function teammate(agent: AgentRow, name: string): AgentRow {
  const row = one<AgentRow>("select * from agents where project_id = ? and name = ? collate nocase and state <> 'done'", agent.project_id, name.trim());
  if (!row) throw new Oops("unknown", `There is no agent called ${name} on this project right now. Call read_board to see who is.`);
  return row;
}

function taskByNumber(agent: AgentRow, number: number): TaskRow {
  const row = one<TaskRow>("select * from tasks where project_id = ? and number = ?", agent.project_id, number);
  if (!row) throw new Oops("unknown", `There is no task #${number}. Call read_board to see the tasks.`);
  return row;
}

function relative(path: string): string {
  const clean = path.replaceAll("\\", "/").replace(/^\.\//, "");
  if (!clean || clean.startsWith("/") || clean.split("/").includes("..")) throw new Oops("invalid", `Use a path inside the project, not ${path}.`);
  return clean;
}

const tools: { [N in ToolName]: (agent: AgentRow, input: ToolInput<N>) => unknown } = {
  read_board: readBoard,
  add_tasks: addTasks,
  update_task: changeTask,
  claim_files: claim,
  release_files: release,
  message_agent: message,
  start_helper: helper,
  ask_person: askPerson,
};

/** What comes back when something is wrong is written for the agent, so that it can do better at the second try. */
export function useTool(agent: AgentRow, tool: string, raw: unknown): unknown {
  if (!Object.hasOwn(TOOLS, tool)) throw new Oops("unknown", `There is no tool called ${tool}.`, 404);
  const name = tool as ToolName;
  const parsed = TOOLS[name].input.safeParse(raw);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw new Oops("invalid", `That call does not fit ${name}. ${issue!.path.join(".") || "The input"}: ${issue!.message}.`);
  }
  return (tools[name] as (agent: AgentRow, input: unknown) => unknown)(agent, parsed.data);
}

function askPerson(agent: AgentRow, { question, options }: ToolInput<"ask_person">) {
  if (!question.trim()) throw new Oops("invalid", "Write the question.");
  askLater(agent, question.trim().slice(0, 1000), (options ?? []).map((option) => option.slice(0, 200)));
  return { ok: true, note: "End your turn now. The answer comes as your next message." };
}

function readBoard(agent: AgentRow) {
  const project = projectRow(agent.project_id);
  const tasks = all<TaskRow>("select * from tasks where project_id = ? order by position", project.id);
  const numbers = new Map(tasks.map((task) => [task.id, task.number]));
  const agents = all<AgentRow>("select * from agents where project_id = ? and state <> 'done'", project.id);
  const files = all<{ agent_id: string; path: string; locked: number }>("select agent_id, path, locked from files where project_id = ? order by path", project.id);
  return {
    you: { name: agent.name, task: numbers.get(agent.task_id), branch: agent.branch },
    project: { name: project.name, mainBranch: project.default_branch, guide: project.guide || undefined },
    tasks: tasks.slice(-200).map((task) => ({
      number: task.number,
      title: task.title,
      notes: task.notes || undefined,
      done: task.done === 1,
      after: (JSON.parse(task.needs) as string[]).map((id) => numbers.get(id)),
      agent: agents.find((row) => row.id === task.agent_id)?.name,
    })),
    agents: agents.map((row) => ({
      name: row.name,
      task: numbers.get(row.task_id),
      state: LIVE_STATES.includes(row.state) ? "working" : row.state,
      files: files.filter((file) => file.agent_id === row.id).map((file) => (file.locked ? `${file.path} (reserved)` : file.path)),
    })),
  };
}

function addTasks(agent: AgentRow, input: ToolInput<"add_tasks">) {
  const owner = ownerOf(agent);
  const made = atomic(() => {
    const byTitle = new Map<string, string>();
    const numbers: number[] = [];
    for (const task of input.tasks) {
      const needs = (task.after ?? []).map((wanted) => {
        const number = Number(String(wanted).replace(/^#/, ""));
        if (Number.isInteger(number) && number > 0) return taskByNumber(agent, number).id;
        const found = byTitle.get(String(wanted).trim().toLowerCase());
        if (!found) throw new Oops("invalid", `“${wanted}” is neither a task number nor the title of an earlier task in this list.`);
        return found;
      });
      const id = addTask(owner, { projectId: agent.project_id, title: task.title, notes: task.notes, needs });
      byTitle.set(task.title.trim().toLowerCase(), id);
      numbers.push(taskRow(id).number);
    }
    return numbers;
  });
  note(`${agent.name} added ${made.length === 1 ? "a task" : `${made.length} tasks`}`, { projectId: agent.project_id, agentId: agent.id });
  return { added: made.map((number) => `#${number}`) };
}

function changeTask(agent: AgentRow, input: ToolInput<"update_task">) {
  const task = taskByNumber(agent, input.number);
  if (task.id === agent.task_id && input.done) {
    return { ok: true, note: "Your own task is done when a person has looked at the result. Just finish your turn with a short summary." };
  }
  updateTask(ownerOf(agent), task.id, { title: input.title, notes: input.notes, done: input.done });
  return { ok: true };
}

function claim(agent: AgentRow, input: ToolInput<"claim_files">) {
  const paths = [...new Set(input.paths.map(relative))].slice(0, 200);
  const state = filesOf(agent.project_id);
  const before = new Set(state.overlaps.map((item) => item.path));
  const refused = paths.flatMap((path) => {
    const lock = state.locks.find((item) => item.path === path && item.agentId !== agent.id);
    return lock ? [{ path, reservedFor: agentRow(lock.agentId).name }] : [];
  });
  const free = paths.filter((path) => !refused.some((item) => item.path === path));
  atomic(() => {
    for (const path of free) {
      run(
        "insert into files (agent_id, project_id, path, claimed) values (?, ?, ?, 1) on conflict (agent_id, path) do update set claimed = 1",
        agent.id,
        agent.project_id,
        path,
      );
    }
  });
  touchFiles(agent.project_id);
  warnAbout(agent, before);
  const shared = free.flatMap((path) => {
    const others = all<{ name: string }>(
      `select agents.name from files join agents on agents.id = files.agent_id
       where files.project_id = ? and files.path = ? and files.agent_id <> ? and agents.state <> 'done'`,
      agent.project_id,
      path,
      agent.id,
    );
    return others.length > 0 ? [{ path, alsoChangedBy: others.map((other) => other.name) }] : [];
  });
  return {
    claimed: free,
    ...(shared.length > 0 ? { shared, hint: "You may carry on, but keep your edits to these files small. A person will be asked who gets them." } : {}),
    ...(refused.length > 0 ? { refused, refusedHint: "Do not edit these. Work around them, or use message_agent to ask." } : {}),
  };
}

function release(agent: AgentRow, input: ToolInput<"release_files">) {
  let unlocked = false;
  atomic(() => {
    for (const path of input.paths.map(relative)) {
      const row = one<{ locked: number }>("select locked from files where agent_id = ? and path = ?", agent.id, path);
      if (row?.locked === 1) unlocked = true;
      run("update files set claimed = 0, locked = 0 where agent_id = ? and path = ?", agent.id, path);
    }
    run("delete from files where agent_id = ? and changed = 0 and claimed = 0 and locked = 0", agent.id);
  });
  if (unlocked) locksChanged(agent.project_id);
  else touchFiles(agent.project_id);
  return { ok: true };
}

function message(agent: AgentRow, input: ToolInput<"message_agent">) {
  const to = teammate(agent, input.to);
  if (to.id === agent.id) throw new Oops("invalid", "That is you.");
  const text = input.text.trim().slice(0, 4000);
  if (!text) throw new Oops("invalid", "Write a message.");
  const recent = itemsOf(to.id, 60).filter((item) => item.kind === "note" && item.text?.startsWith(`Message from ${agent.name}`)).length;
  if (recent >= 10) throw new Oops("slow_down", `You already sent ${to.name} many messages. Carry on without an answer.`);
  // Waits for the end of their turn. It never wakes an agent that is waiting for its person.
  if (isLive(to)) tellAgent(to, `Message from ${agent.name}, another agent on this project:\n\n${text}`);
  else throw new Oops("idle", `${to.name} has finished its turn and will not read this until a person writes to it.`);
  return { ok: true, note: `${to.name} reads it when its current turn ends.` };
}

function helper(agent: AgentRow, input: ToolInput<"start_helper">) {
  // A helper would change files that nobody has said yes to.
  if (agent.planning === 1) throw new Oops("planning", "You are planning. Put helpers into your plan, and start them once the person has approved it.");
  let depth = 0;
  for (let row: AgentRow | undefined = agent; row?.parent_id; depth += 1) row = one<AgentRow>("select * from agents where id = ?", row.parent_id);
  if (depth >= 2) throw new Oops("too_deep", "Helpers of helpers cannot start more helpers. Do it yourself.");
  const running = one<{ count: number }>("select count(*) as count from agents where parent_id = ? and state in ('starting','working','asking')", agent.id)!.count;
  if (running >= 4) throw new Oops("too_many", "Four of your helpers are already working. Wait for one to finish.");
  const harnesses = computerView(computerRow(agent.computer_id)).harnesses.filter((item) => item.available);
  const wanted = input.harness ? harnesses.find((item) => item.id === input.harness || item.label.toLowerCase() === input.harness!.toLowerCase()) : undefined;
  if (input.harness && !wanted) throw new Oops("unknown", `${input.harness} is not available here. Available: ${harnesses.map((item) => item.id).join(", ")}.`);
  const { agentId } = startAgent(ownerOf(agent), {
    projectId: agent.project_id,
    computerId: agent.computer_id,
    text: input.task,
    title: input.title,
    harness: wanted?.id ?? agent.harness,
    model: wanted && wanted.id !== agent.harness ? null : agent.model,
    effort: wanted && wanted.id !== agent.harness ? null : agent.effort,
    leash: agent.leash,
    open: agent.open === 1,
    parentId: agent.id,
  });
  const row = agentRow(agentId);
  touchTask(row.task_id);
  return {
    started: row.name,
    task: `#${taskRow(row.task_id).number}`,
    note: `${row.name} works in its own copy on its own branch. You get a message when it finishes. You do not need to wait or check.`,
  };
}
