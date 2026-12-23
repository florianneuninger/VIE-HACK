import { isAbsolute, relative } from "node:path";
import type { Answer, Ask, Command, Gauge, Item, Leash } from "../../shared/types.ts";

export interface Setup extends Manner {
  name: string;
  folder: string;
  leash: Leash;
  /** Continue this conversation, if the program still knows it. */
  session: string | null;
  /** Who the agent is and how this team works. */
  instructions: string;
  /** The board tools, as a local MCP server. */
  board: { command: string; args: string[]; env: Record<string, string> };
  /** A private place for files this agent's program needs. */
  scratch: string;
}

export type NewAsk = Omit<Ask, "id" | "at">;
export type NewItem = Partial<Item> & Pick<Item, "id" | "kind">;

export interface Events {
  session(id: string): void;
  doing(text: string | null): void;
  item(item: NewItem): void;
  /** More of a text that is still being written. Followed by `item` with the same id. */
  delta(itemId: string, text: string): void;
  /** Resolves with the answer, or null when the turn ended before anyone answered. */
  ask(ask: NewAsk): Promise<Answer | null>;
  /** It began to plan by itself, or stopped planning. */
  planning(on: boolean): void;
  /** Files may have changed. */
  touched(): void;
  /** The agent that has this file to itself, if it is not this one. */
  holder(path: string): string | null;
  /**
   * The program goes on by itself after its turn, because something it had left running is done.
   * Returns what to call when that is over, or null when it should not go on.
   */
  again(): ((outcome: Outcome) => void) | null;
}

/** A file a person sent along. It lies in the agent's working copy. */
export interface LocalFile {
  name: string;
  path: string;
  /** A picture the program can show its model right away. */
  picture: { type: string; data: string } | null;
}

export type Outcome = { outcome: "ready" | "stopped" } | { outcome: "failed"; error: string };

/** How someone wants the next turn. May have changed since the last one. */
export interface Manner {
  model: string | null;
  effort: string | null;
  /** Look around, show a plan, and change nothing before someone says yes. */
  planning: boolean;
}

export interface Driver {
  /** Runs one turn. Never throws. The text already says where `files` are. `earlier` is what was said before, for when the program does not remember it. */
  send(text: string, earlier: string, files: LocalFile[], manner: Manner): Promise<Outcome>;
  interrupt(): void;
  leash(leash: Leash): void;
  close(): void;
  /** Its program has ended. The next turn needs a new one. */
  gone?(): boolean;
  /** Something it started is still running, although its turn is over. */
  leftover?(): boolean;
  /** What it lets people type after a slash. */
  commands?(): Command[];
  /** Answers a question without a trace in the conversation, also in the middle of a turn. */
  aside?(question: string): Promise<string>;
  gauge?(): Promise<Gauge>;
}

/** A plan that waits for someone's yes. */
export const planAsk = (plan: string): NewAsk => ({ kind: "plan", title: "Has a plan", detail: plan.trim(), options: [APPROVE, REVISE], questions: [] });

export const revise = (note: string | undefined): string =>
  `${note?.trim() ? `The person wants changes to the plan:\n\n${note.trim()}` : "The person is not happy with the plan yet."}\n\nWork that in, and show the whole plan again.`;

/**
 * For programs that simply end their turn with a plan. Shows it, and goes on with what the person says.
 * `turn` runs one turn, and says what the plan is if there is one now.
 */
export async function withPlan(events: Events, first: string, turn: (text: string, planning: boolean) => Promise<{ outcome: Outcome; plan: string | null }>): Promise<Outcome> {
  for (let text = first; ; ) {
    const { outcome, plan } = await turn(text, true);
    if (outcome.outcome !== "ready" || !plan?.trim()) return outcome;
    const given = await events.ask(planAsk(plan));
    if (!given) return { outcome: "stopped" };
    if (given.option === APPROVE.id) {
      const changed = given.plan?.trim() && given.plan.trim() !== plan.trim() ? `\n\nThe person changed it. This is how it reads now:\n\n${given.plan.trim()}` : "";
      return (await turn(`The plan is approved. Carry it out now.${changed}`, false)).outcome;
    }
    text = revise(given.note);
  }
}

/** Its first start failed, or its program cleaned up: the agent still has to know what this is about. */
export const reminded = (text: string, earlier: string): string =>
  earlier ? `You do not have the conversation so far any more, so here it is again:\n\n${earlier}\n\n---\n\nAnd now:\n\n${text}` : text;

export type OpenDriver = (setup: Setup, events: Events) => Promise<Driver>;

/** Inside the working copy: "src/app.ts". Outside: the full path. */
export function short(folder: string, path: string): string {
  if (!isAbsolute(path)) return path.replace(/^\.\//, "");
  const rest = relative(folder, path);
  return rest && !rest.startsWith("..") ? rest : path;
}

export function isInside(folder: string, path: string): boolean {
  return !isAbsolute(path) ? !path.split("/").includes("..") : !relative(folder, path).startsWith("..");
}

export const clip = (text: string, max = 6000) => (text.length <= max ? text : `${text.slice(0, max / 2)}\n…\n${text.slice(-max / 2)}`);

export const firstLine = (text: string, max = 120) => {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

export const heldBy = (path: string, holder: string) =>
  `${path} is reserved for ${holder}, another agent on this project. Leave the file alone. Work around it, or use the board tool message_agent to ask ${holder}.`;

const APPROVE = { id: "yes", label: "Approve and start", tone: "yes" as const };
const REVISE = { id: "no", label: "Ask for changes", tone: "no" as const };
export const ALLOW = { id: "yes", label: "Allow", tone: "yes" as const };
export const ALWAYS = { id: "always", label: "Always allow", help: "Not asked again in this conversation." };
export const REFUSE = { id: "no", label: "Don't", tone: "no" as const };
