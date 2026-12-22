"use client";
/** Choosing who does a task: which project, which agent, where, and how freely. */
import { Desktop, FolderSimple, HardDrives, Robot, ShieldCheck, Lightning, PencilSimple, Sparkle } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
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
  leash?: Leash;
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
  leash: Leash;
  computers: Computer[];
  set(patch: Choice): void;
  /** Why it cannot start right now, in a sentence. */
  problem: string | null;
  start(input: { text: string; files?: string[]; taskId?: string; title?: string }): Promise<string>;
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
  const leash = choice.leash ?? "normal";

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
    leash,
    computers,
    problem,
    set(patch) {
      const next = { ...choice, ...patch, models: { ...choice.models, ...patch.models } };
      setChoice(next);
      localStorage.setItem(KEY, JSON.stringify(next));
    },
    async start({ text, files, taskId, title }) {
      const { agentId } = await act("start", { projectId: project!.id, computerId: computer!.id, harness: harness!.id, model, leash, text, files, taskId, title });
      return agentId;
    },
  };
}

const LEASH_ICONS: Record<Leash, ReactNode> = { short: <ShieldCheck size={16} />, normal: <PencilSimple size={16} />, off: <Lightning size={16} /> };

export function LeashPicker({ value, onChange }: { value: Leash; onChange: (value: Leash) => void }) {
  return (
    <Picker
      label="How freely it works"
      value={value}
      onChange={(next) => onChange(next as Leash)}
      choices={LEASHES.map((item) => ({ value: item.id, label: item.label, help: item.help, icon: LEASH_ICONS[item.id] }))}
    />
  );
}

export function LaunchPickers({ launch, fixedProject }: { launch: Launch; fixedProject?: boolean }) {
  const projects = Object.values(useBoard((state) => state.projects)).sort((a, b) => a.name.localeCompare(b.name));
  const { project, computer, harness, model, leash, computers, set } = launch;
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
      {harness && harness.models.length > 0 && (
        <Picker
          label="Model"
          value={model ?? ""}
          icon={<Sparkle size={16} />}
          onChange={(id) => set({ models: { [harness.id]: id } })}
          choices={[...(harness.models.some((item) => item.id === "default") ? [] : [{ value: "", label: "Default model" }]), ...harness.models.map((item) => ({ value: item.id === "default" ? "" : item.id, label: item.id === "default" ? "Default model" : item.label }))]}
        />
      )}
      {computer && computers.length > 1 && (
        <Picker
          label="Computer"
          value={computer.id}
          icon={computer.isServer ? <HardDrives size={16} /> : <Desktop size={16} />}
          onChange={(computerId) => set({ computerId })}
          choices={computers.map((item) => ({ value: item.id, label: item.name, disabled: !item.online, help: item.online ? undefined : "Offline" }))}
        />
      )}
      {harness && harness.id !== "practice" && !harness.custom && <LeashPicker value={leash} onChange={(next) => set({ leash: next })} />}
    </>
  );
}
