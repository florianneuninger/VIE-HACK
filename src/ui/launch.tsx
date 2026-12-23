"use client";
/** Choosing who does a task: which project, which agent, where, and how freely. */
import { Brain, Desktop, FolderSimple, HardDrives, ListChecks, Robot, ShieldCheck, Lightning, PencilSimple, Sparkle } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { effortLabel, effortsOf, hasLeash, PLAN_HELP } from "../shared/commands";
import type { Computer, Harness, Leash, Project } from "../shared/types";
import { LEASHES } from "../shared/types";
import { act } from "./api";
import { canHost, defaultHarness, isUsable, usableComputers } from "./look";
import { Picker } from "./parts";
import { useBoard } from "./store";

interface Choice {
  projectId?: string;
  computerId?: string;
  harness?: string;
  models?: Record<string, string>;
  efforts?: Record<string, string>;
  leash?: Leash;
  planning?: boolean;
}

const KEY = "crowd.launch";
const remembered = (): Choice => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Choice;
  } catch {
    return {};
  }
};

export interface Launch {
  /** Connecting a computer would help. */
  needsComputer: boolean;
  project: Project | undefined;
  computer: Computer | undefined;
  harness: Harness | undefined;
  model: string | null;
  effort: string | null;
  leash: Leash;
  planning: boolean;
  computers: Computer[];
  set(patch: Choice): void;
  /** Why it cannot start right now, in a sentence. */
  problem: string | null;
  start(input: { text: string; files?: string[]; taskId?: string; title?: string; /** Just this once. */ planning?: boolean }): Promise<string>;
}

export function useLaunch(fixedProjectId?: string): Launch {
  const { projects, computers: all, me, server } = useBoard();
  const [choice, setChoice] = useState<Choice>(remembered);
  const sorted = Object.values(projects).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const project = (fixedProjectId ? projects[fixedProjectId] : undefined) ?? projects[choice.projectId ?? ""] ?? sorted[0];
  const usable = usableComputers(all, me, server.agentsOnServer);
  const computers = project ? usable.filter((computer) => canHost(project, computer)) : usable;
  const online = computers.filter((computer) => computer.online);
  const computer = online.find((item) => item.id === choice.computerId) ?? online[0] ?? computers[0];
  const harness = computer?.harnesses.find((item) => item.id === choice.harness && isUsable(item)) ?? defaultHarness(computer);
  const wanted = harness ? choice.models?.[harness.id] : undefined;
  const model = wanted && harness?.models.some((item) => item.id === wanted) ? wanted : null;
  const level = harness ? choice.efforts?.[harness.id] : undefined;
  const effort = level && effortsOf(harness, model).includes(level) ? level : null;
  const leash = choice.leash ?? "normal";
  const planning = (choice.planning ?? false) && (harness?.can?.includes("plan") ?? false);

  const problem = !project
    ? "Add a project first."
    : !computer
      ? usable.length > 0
        ? "This project is a folder on another computer. Pick a different project, or connect that computer."
        : "Agents need a computer to run on."
      : !computer.online
        ? `${computer.name} is offline.`
        : !harness
          ? computer.harnesses.length === 0
            ? "Looking for agents on this computer…"
            : "No agent is ready to work here. Set one up in Settings."
          : null;

  return {
    needsComputer: project !== undefined && !computer?.online,
    project,
    computer,
    harness,
    model,
    effort,
    leash,
    planning,
    computers,
    problem,
    set(patch) {
      const next = { ...choice, ...patch, models: { ...choice.models, ...patch.models }, efforts: { ...choice.efforts, ...patch.efforts } };
      setChoice(next);
      localStorage.setItem(KEY, JSON.stringify(next));
    },
    async start({ text, files, taskId, title, planning: once }) {
      const { agentId } = await act("start", { projectId: project!.id, computerId: computer!.id, harness: harness!.id, model, effort, leash, planning: once ?? planning, text, files, taskId, title });
      return agentId;
    },
  };
}

const LEASH_ICONS: Record<Leash, ReactNode> = { short: <ShieldCheck size={16} />, normal: <PencilSimple size={16} />, off: <Lightning size={16} /> };

/** How freely it works. `planning` is missing where a plan is not the question. */
export function LeashPicker({ harness, value, planning, onChange }: { harness: Harness | undefined; value: Leash; planning?: boolean; onChange: (next: { leash?: Leash; planning?: boolean }) => void }) {
  const leashes = hasLeash(harness);
  const plans = planning !== undefined && (harness?.can?.includes("plan") ?? false);
  if (!leashes && !plans) return null;
  return (
    <Picker
      label="How freely it works"
      value={plans && planning ? "plan" : leashes ? value : "go"}
      onChange={(next) => onChange(next === "plan" ? { planning: true } : { ...(next !== "go" && { leash: next as Leash }), ...(plans && { planning: false }) })}
      choices={[
        ...(plans ? [{ value: "plan", label: "Plan first", help: PLAN_HELP, icon: <ListChecks size={16} /> }] : []),
        ...(leashes ? LEASHES.map((item) => ({ value: item.id, label: item.label, help: item.help, icon: LEASH_ICONS[item.id] })) : [{ value: "go", label: "Start right away", icon: <PencilSimple size={16} /> }]),
      ]}
    />
  );
}

export function ModelPicker({ harness, value, onChange }: { harness: Harness | undefined; value: string | null; onChange: (model: string | null) => void }) {
  if (!harness || harness.models.length === 0) return null;
  return (
    <Picker
      label="Model"
      value={value ?? ""}
      icon={<Sparkle size={16} />}
      onChange={(id) => onChange(id || null)}
      choices={[{ value: "", label: "Default model", short: "Model" }, ...harness.models.filter((item) => item.id !== "default").map((item) => ({ value: item.id, label: item.label }))]}
    />
  );
}

export function EffortPicker({ harness, model, value, onChange }: { harness: Harness | undefined; model: string | null; value: string | null; onChange: (effort: string | null) => void }) {
  const efforts = effortsOf(harness, model);
  if (efforts.length === 0) return null;
  return (
    <Picker
      label="Effort"
      value={value ?? ""}
      icon={<Brain size={16} />}
      onChange={(id) => onChange(id || null)}
      choices={[{ value: "", label: "Default effort", short: "Effort", help: "More effort takes longer and uses more" }, ...efforts.map((id) => ({ value: id, label: `${effortLabel(id)} effort` }))]}
    />
  );
}

export function LaunchPickers({ launch, fixedProject }: { launch: Launch; fixedProject?: boolean }) {
  const projects = Object.values(useBoard((state) => state.projects)).sort((a, b) => a.name.localeCompare(b.name));
  const { project, computer, harness, model, effort, leash, planning, computers, set } = launch;
  return (
    <>
      {!fixedProject && project && (
        <Picker label="Project" value={project.id} icon={<FolderSimple size={16} />} onChange={(projectId) => set({ projectId })} choices={projects.map((item) => ({ value: item.id, label: item.name, help: item.github ?? undefined }))} />
      )}
      {computer && harness && (
        <Picker
          label="Agent"
          value={harness.id}
          icon={<Robot size={16} />}
          onChange={(id) => set({ harness: id })}
          choices={computer.harnesses
            .filter((item) => item.available)
            .map((item) => ({ value: item.id, label: item.label, disabled: !isUsable(item), help: item.signedIn === false ? `Not signed in. Run ${item.hint}` : item.id === "practice" ? "No AI. Shows how things work" : undefined }))}
        />
      )}
      {harness && <ModelPicker harness={harness} value={model} onChange={(id) => set({ models: { [harness.id]: id ?? "" } })} />}
      {harness && <EffortPicker harness={harness} model={model} value={effort} onChange={(id) => set({ efforts: { [harness.id]: id ?? "" } })} />}
      {computer && computers.length > 1 && (
        <Picker
          label="Computer"
          value={computer.id}
          icon={computer.isServer ? <HardDrives size={16} /> : <Desktop size={16} />}
          onChange={(computerId) => set({ computerId })}
          choices={computers.map((item) => ({ value: item.id, label: item.name, disabled: !item.online, help: item.online ? undefined : "Offline" }))}
        />
      )}
      <LeashPicker harness={harness} value={leash} planning={planning} onChange={set} />
    </>
  );
}
