/** Turns board data into the words and groups people see. No React in here. */
import { effortLabel } from "../shared/commands.ts";
import type { Agent, Computer, Harness, Overlap, Person, Project, Task } from "../shared/types.ts";

export type Mood = "working" | "asking" | "ready" | "failed" | "sleeping" | "done";

export function moodOf(agent: Agent): Mood {
  if (agent.state === "starting" || agent.state === "working") return agent.away ? "sleeping" : "working";
  if (agent.state === "stopped") return "sleeping";
  return agent.state;
}

/** Nothing moves until a person does something. The only thing shown in orange. */
export function isYourTurn(agent: Agent): boolean {
  if (agent.state === "asking" || agent.state === "failed") return true;
  if (agent.state !== "ready") return false;
  const { pr } = agent;
  return pr?.state !== "open" || pr.checks === "failing" || Boolean(pr.behind || pr.clash);
}

export function saying(agent: Agent): string {
  if (agent.away && (agent.state === "starting" || agent.state === "working")) return "Its computer is offline";
  if (agent.state === "starting") return agent.doing ?? "Getting ready";
  if (agent.state === "working") return agent.doing ?? "Working";
  if (agent.state === "asking") return agent.ask?.title ?? "Has a question";
  if (agent.state === "failed") return "Ran into a problem";
  if (agent.state === "stopped") return "Stopped";
  if (agent.state === "done") return "Done";
  if (agent.pr?.state === "open" && !agent.pr.behind) {
    const checks = agent.pr.clash ? "Has conflicts" : agent.pr.checks === "failing" ? "Checks failed" : agent.pr.checks === "pending" ? "Checks running" : agent.pr.checks === "passing" ? "Checks passed" : null;
    return checks ? `${checks}, #${agent.pr.number}` : `Pull request #${agent.pr.number}`;
  }
  return agent.changes.files > 0 ? "Ready for a look" : "Has an answer for you";
}

export type Column = "todo" | "working" | "human" | "done";
export const COLUMNS: { id: Column; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "working", label: "Working" },
  { id: "human", label: "Needs a human" },
  { id: "done", label: "Done" },
];

export function columnOf(task: Task, agent: Agent | undefined): Column {
  if (task.done) return "done";
  if (!agent || agent.state === "done") return "todo";
  return agent.state === "starting" || agent.state === "working" ? "working" : "human";
}

/** Tasks that still have to be finished before this one makes sense. */
export function waitsFor(task: Task, tasks: Record<string, Task>): Task[] {
  return task.needs.map((id) => tasks[id]).filter((item): item is Task => item !== undefined && !item.done);
}

export function sortTasks(tasks: Task[], column: Column, agents: Record<string, Agent> = {}): Task[] {
  if (column === "done") return [...tasks].sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  // Someone who cannot go on without an answer comes before someone who is done.
  const rank = (task: Task) => (column === "human" && task.agentId ? ["asking", "failed", "ready"].indexOf(agents[task.agentId]?.state ?? "") >>> 0 : 0);
  return [...tasks].sort((a, b) => rank(a) - rank(b) || a.position - b.position || a.number - b.number);
}

export const listOf = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export const count = (many: number, one: string, more = `${one}s`): string => `${many} ${many === 1 ? one : more}`;

/** The same agents often meet in more than one file. That is one decision, not several. */
export interface Clash {
  projectId: string;
  agentIds: string[];
  paths: string[];
}
export function clashesOf(overlaps: Overlap[]): Clash[] {
  const found = new Map<string, Clash>();
  for (const { projectId, agentIds, path } of overlaps) {
    const key = `${projectId}:${[...agentIds].sort().join()}`;
    const clash = found.get(key);
    if (clash) clash.paths.push(path);
    else found.set(key, { projectId, agentIds, paths: [path] });
  }
  return [...found.values()];
}

/** The sentence at the top of the home page. */
export function headline(agents: Agent[], clashes: Clash[], otherwise = "What should get done?"): string {
  const asking = agents.filter((agent) => agent.state === "asking");
  const failed = agents.filter((agent) => agent.state === "failed");
  const ready = agents.filter((agent) => agent.state === "ready" && isYourTurn(agent));
  const busy = agents.filter((agent) => agent.state === "working" || agent.state === "starting");
  const names = (rows: Agent[]) => (rows.length > 3 ? count(rows.length, "agent") : listOf(rows.map((row) => row.name)));
  if (asking.length > 0) {
    const plans = asking.every((agent) => agent.ask?.kind === "plan");
    return asking.length === 1 ? `${names(asking)} has a ${plans ? "plan" : "question"}.` : `${names(asking)} have ${plans ? "plans" : "questions"}.`;
  }
  if (clashes.length > 0) return clashes.length === 1 && clashes[0]!.paths.length === 1 ? "Two agents want the same file." : "Some agents want the same files.";
  if (failed.length > 0) return `${names(failed)} ran into a problem.`;
  if (ready.length > 0) return `${names(ready)} ${ready.length === 1 ? "is" : "are"} ready for a look.`;
  if (busy.length > 0) return busy.length === 1 ? `${names(busy)} is on it.` : `${names(busy)} are on it.`;
  return otherwise;
}

export function ago(at: string, now = Date.now()): string {
  const minutes = Math.round((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Computers this person may start agents on, best one first. */
export function usableComputers(computers: Record<string, Computer>, me: Person, onServer: boolean): Computer[] {
  return Object.values(computers)
    .filter((computer) => (computer.isServer && onServer) || computer.ownerId === me.id || computer.shared)
    .sort((a, b) => Number(b.online) - Number(a.online) || Number(b.ownerId === me.id) - Number(a.ownerId === me.id) || Number(b.isServer) - Number(a.isServer));
}

/** Can this computer work on this project, now or after getting a copy? */
export function canHost(project: Project, computer: Computer): boolean {
  return project.remote !== null || project.checkouts.some((checkout) => checkout.computerId === computer.id && checkout.path !== null);
}

export const isUsable = (harness: Harness): boolean => harness.available && harness.signedIn !== false;

/** The first real agent that can work, or the practice one. */
export function defaultHarness(computer: Computer | undefined): Harness | undefined {
  const usable = (computer?.harnesses ?? []).filter(isUsable);
  return usable.find((harness) => harness.id !== "practice") ?? usable[0];
}

export function harnessLabel(agent: Agent, computers: Record<string, Computer>): string {
  // Its computer may have left. The others know the name of the same program.
  const harness = [computers[agent.computerId], ...Object.values(computers)].flatMap((computer) => computer?.harnesses ?? []).find((item) => item.id === agent.harness);
  const model = agent.model ? (harness?.models.find((item) => item.id === agent.model)?.label ?? agent.model) : null;
  return [harness?.label ?? agent.harness, model, agent.effort && `${effortLabel(agent.effort)} effort`].filter(Boolean).join(" · ");
}

export const harnessOf = (agent: Agent, computers: Record<string, Computer>): Harness | undefined => computers[agent.computerId]?.harnesses.find((item) => item.id === agent.harness);

export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();
