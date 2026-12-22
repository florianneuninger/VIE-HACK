/** Trying out what an agent did: its copy of the project, started on its computer. */
import type { Trial } from "../shared/types.ts";
import { addressIn } from "../shared/address.ts";
import { isLive, say, stay, steerable } from "./agents.ts";
import type { PersonRow } from "./auth.ts";
import { agentRow, projectRow, touchAgent, trials, type AgentRow } from "./board.ts";
import { ask, mention, tell } from "./hub.ts";
import { Oops } from "./oops.ts";
import { updateProject } from "./projects.ts";

function withCopy(person: PersonRow, agentId: string): AgentRow & { folder: string } {
  const row = steerable(person, agentId);
  if (row.state === "done" || !row.folder) throw new Oops("nothing", `${row.name} has no copy of the project right now.`, 409);
  stay(row);
  return row as AgentRow & { folder: string };
}

export async function waysToTry(person: PersonRow, agentId: string): Promise<string[]> {
  const row = withCopy(person, agentId);
  return (await ask(row.computer_id, "ways", { folder: row.folder }, 15_000)).commands;
}

/** With a command it is also kept for the project, which only an admin may do: it runs on everyone's computers. */
export function tryOut(person: PersonRow, agentId: string, command?: string): void {
  const row = withCopy(person, agentId);
  if (command !== undefined) updateProject(person, row.project_id, { run: command });
  const { run } = projectRow(row.project_id);
  if (!run) throw new Oops("no_run", "Nobody has said yet how this project starts.", 409);
  tell(row.computer_id, { type: "try", agentId, folder: row.folder, command: run });
  show(agentId, { state: "running", url: null, output: "" });
}

export function stopTrial(person: PersonRow, agentId: string): void {
  const row = steerable(person, agentId);
  mention(row.computer_id, { type: "tryOver", agentId });
  show(agentId, null);
}

export function fixTrial(person: PersonRow, agentId: string): void {
  const row = steerable(person, agentId);
  const trial = trials().get(agentId);
  if (trial?.state !== "ended" || !trial.code) throw new Oops("settled", "There is no error to fix any more.", 409);
  if (isLive(row)) throw new Oops("busy", `${row.name} is still working. Wait for it, or stop it first.`, 409);
  say(person, agentId, {
    text: `I tried it out with \`${projectRow(row.project_id).run}\`, and it ended with an error (code ${trial.code}). Find out why, fix it, and make sure it starts before you stop.`,
    along: trial.output || undefined,
  });
  show(agentId, null);
}

function show(agentId: string, trial: Trial | null): void {
  if (trial) trials().set(agentId, trial);
  else if (!trials().delete(agentId)) return;
  touchAgent(agentId);
}

/** What the computer says about it. */
export function heardTrial(agentId: string, trial: Trial | null): void {
  // The address becomes a link for everyone who may see it.
  show(agentId, trial && { ...trial, url: trial.url && addressIn(trial.url) === trial.url ? trial.url : null, output: trial.output.slice(-4000) });
}

/** After a computer has come back: these still run there, everything else does not. */
export function keepTrials(computerId: string, agentIds: string[]): void {
  for (const [id, trial] of [...trials()]) if (trial.state === "running" && !agentIds.includes(id) && agentRow(id).computer_id === computerId) show(id, null);
}
