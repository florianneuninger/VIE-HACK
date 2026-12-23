/** What people set or ask with a slash, beside the conversation itself. */
import { effortsOf } from "../shared/commands.ts";
import type { Visit } from "../shared/protocol.ts";
import type { Ability, Command, Gauge, Harness } from "../shared/types.ts";
import { agentBrief, isLive, mayUse, projectBrief, stay, steerable } from "./agents.ts";
import { atLeast, type PersonRow } from "./auth.ts";
import { addItem, computerRow, computerView, projectRow, saveAgent, type AgentRow } from "./board.ts";
import { ask } from "./hub.ts";
import { notAllowed, Oops } from "./oops.ts";

const harnessOf = (row: AgentRow): Harness | undefined => computerView(computerRow(row.computer_id)).harnesses.find((item) => item.id === row.harness);

export interface Tuning {
  model?: string | null;
  effort?: string | null;
  planning?: boolean;
}

/** Refuses what the program does not have, in words. Returns what should be kept. */
export function checked(harness: Harness | undefined, wanted: Required<Tuning>): Required<Tuning> {
  const name = harness?.label ?? "This agent";
  const model = wanted.model === "default" ? null : wanted.model;
  const efforts = effortsOf(harness, model);
  if (wanted.effort !== null && !efforts.includes(wanted.effort)) {
    throw new Oops("invalid", efforts.length > 0 ? `${name} knows these levels here: ${efforts.join(", ")}.` : `${name} has no levels to choose from with this model.`);
  }
  if (wanted.planning && !harness?.can?.includes("plan")) throw new Oops("invalid", `${name} cannot show a plan first.`);
  return { model, effort: wanted.effort, planning: wanted.planning };
}

/** Counts from the next message on. */
export function tune(person: PersonRow, agentId: string, patch: Tuning): void {
  const row = steerable(person, agentId);
  if (row.state === "done") throw new Oops("done", `${row.name} is finished and has gone home.`);
  const harness = harnessOf(row);
  // Not every program says which models it has. Where they are known, a typo should not end the next turn.
  if (patch.model && patch.model !== "default" && harness?.models.length && !harness.models.some((item) => item.id === patch.model)) throw new Oops("invalid", `${harness.label} has no model called ${patch.model}.`);
  const model = patch.model === undefined ? row.model : patch.model;
  // The other model may not know the level that was set for this one.
  const kept = patch.model !== undefined && row.effort !== null && !effortsOf(harness, model === "default" ? null : model).includes(row.effort) ? null : row.effort;
  const next = checked(harness, { model, effort: patch.effort === undefined ? kept : patch.effort, planning: patch.planning ?? row.planning === 1 });
  saveAgent(agentId, { model: next.model, effort: next.effort, planning: Number(next.planning) });
}

/** It forgets what was said. Its changes, its task and its branch stay. */
export function clear(person: PersonRow, agentId: string): void {
  const row = steerable(person, agentId);
  if (row.state === "done") throw new Oops("done", `${row.name} is finished and has gone home.`);
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Stop it first.`, 409);
  stay(row);
  saveAgent(agentId, { session: null });
  addItem(agentId, { kind: "note", fresh: true, text: `A fresh start. ${row.name} has forgotten everything above. Its changes are still there.` });
}

function visit(person: PersonRow, agentId: string, needs: Ability, otherwise: string): { row: AgentRow; params: Visit } {
  const row = steerable(person, agentId);
  if (row.state === "done") throw new Oops("done", `${row.name} is finished and has gone home.`, 409);
  if (!harnessOf(row)?.can?.includes(needs)) throw new Oops("invalid", otherwise);
  if (!row.folder) throw new Oops("nothing", `${row.name} is still getting ready. Try again in a moment.`, 409);
  stay(row);
  return { row, params: { agent: agentBrief(row), project: projectBrief(projectRow(row.project_id), row.computer_id) } };
}

/** Nothing of this is kept: it is not part of the conversation. */
export async function aside(person: PersonRow, agentId: string, question: string): Promise<{ text: string }> {
  const { row, params } = visit(person, agentId, "aside", "This agent cannot answer on the side. Ask it in the conversation.");
  if (!row.session) throw new Oops("nothing", `${row.name} has nothing to look back on yet. Ask it in the conversation.`, 409);
  return ask(row.computer_id, "aside", { ...params, question }, 150_000);
}

export async function gauge(person: PersonRow, agentId: string): Promise<Gauge> {
  const { row, params } = visit(person, agentId, "gauge", "This agent does not say how much it uses.");
  const found = await ask(row.computer_id, "gauge", params, 40_000);
  // How much is left of a subscription is up to whoever pays for it.
  return row.owner_id === person.id ? found : { ...found, limits: [] };
}

export async function commands(person: PersonRow, input: { agentId?: string; projectId?: string; computerId?: string; harness?: string }): Promise<Command[]> {
  if (input.agentId) {
    const row = steerable(person, input.agentId);
    if (row.state === "done") return [];
    return (await ask(row.computer_id, "commands", { agentId: row.id, harness: row.harness, folder: row.folder }, 25_000)).commands;
  }
  if (!input.projectId || !input.computerId || !input.harness) throw new Oops("invalid", "Say which agent, or which project, computer and program.");
  const computer = computerRow(input.computerId);
  if (!atLeast(person, "member") || !mayUse(person, computer)) throw notAllowed(`${computer.name} is not shared with the team.`);
  const { path } = projectBrief(projectRow(input.projectId), computer.id);
  return (await ask(computer.id, "commands", { agentId: null, harness: input.harness, folder: path }, 25_000)).commands;
}
