"use client";
/** Typing a slash: what is offered, and what the app does itself. */
import { commandsFor, valuesOf, type Settings, type Value } from "../shared/commands";
import type { Agent, Command, Harness } from "../shared/types";
import { act } from "./api";
import { toast } from "./store";

/** What a text box needs to know to offer commands. */
export interface Slash {
  /** `now` is there at once. `all` has what the program itself brings along. */
  list(): { now: Command[]; all: Promise<Command[]> };
  /** What can stand behind "/effort". Empty when anything can. */
  values(name: string): Value[];
}

const FRESH = 60_000;
const heard = new Map<string, { at: number; list: Promise<Command[]> }>();

/** What the program says it knows. Asked once a minute at most. */
function fromProgram(input: Parameters<typeof act<"commands">>[1]): Promise<Command[]> {
  const key = JSON.stringify(input);
  const before = heard.get(key);
  if (before && Date.now() - before.at < FRESH) return before.list;
  const list = act("commands", input).then(
    ({ commands }) => commands,
    () => (heard.delete(key), []),
  );
  heard.set(key, { at: Date.now(), list });
  return list;
}

export function slashFor(harness: Harness | undefined, model: string | null, inside: boolean, ask: Parameters<typeof fromProgram>[0] | null): Slash {
  return {
    list: () => ({
      now: commandsFor(harness, model, inside, []),
      all: ask ? fromProgram(ask).then((theirs) => commandsFor(harness, model, inside, theirs)) : Promise.resolve(commandsFor(harness, model, inside, [])),
    }),
    values: (name) => valuesOf(name, harness, model),
  };
}

/** Changes how an agent that is already there goes on. */
export async function adjust(agent: Agent, { leash, ...tuning }: Settings): Promise<void> {
  if (leash && leash !== agent.leash) await act("setLeash", { agentId: agent.id, leash });
  if (tuning.planning === agent.planning) delete tuning.planning;
  if (Object.keys(tuning).length > 0) await act("tune", { agentId: agent.id, ...tuning });
}

export const tellSet = (name: string, words: string) => toast(`From your next message on, ${name} ${words}.`);
