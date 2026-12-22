"use client";
import { ArrowRight, FolderSimple, GearSix, House, Moon, Plus, Sun } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Critter } from "./critter";
import { moodOf, saying } from "./look";
import { Dialog } from "./parts";
import { useBoard } from "./store";
import { matches } from "./words";
import { setTheme, useTheme } from "./theme";

interface Entry {
  id: string;
  label: string;
  help?: string;
  icon: ReactNode;
  go: () => void;
}

export function Palette({ onClose, onAddProject }: { onClose: () => void; onAddProject: () => void }) {
  const { agents, projects, tasks } = useBoard();
  const router = useRouter();
  const { dark } = useTheme();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const to = (path: string) => () => router.push(path);

  const all: Entry[] = [
    ...Object.values(agents)
      .filter((agent) => agent.state !== "done")
      .map((agent) => ({ id: agent.id, label: tasks[agent.taskId]?.title ?? agent.name, help: `${agent.name} · ${saying(agent)}`, icon: <Critter name={agent.name} mood={moodOf(agent)} size={24} />, go: to(`/a/${agent.id}`) })),
    ...Object.values(projects).map((project) => ({ id: project.id, label: project.name, help: "Project", icon: <FolderSimple size={18} />, go: to(`/p/${project.slug}`) })),
    { id: "home", label: "Home", icon: <House size={18} />, go: to("/") },
    { id: "add", label: "Add a project", icon: <Plus size={18} />, go: onAddProject },
    { id: "settings", label: "Settings", icon: <GearSix size={18} />, go: to("/settings") },
    { id: "computers", label: "Connect a computer", icon: <GearSix size={18} />, go: to("/settings/computers") },
    { id: "team", label: "Invite someone", icon: <GearSix size={18} />, go: to("/settings/team") },
    { id: "theme", label: dark ? "Switch to light" : "Switch to dark", icon: dark ? <Sun size={18} /> : <Moon size={18} />, go: () => setTheme(dark ? "light" : "dark") },
    ...(query
      ? Object.values(tasks)
          .filter((task) => !task.agentId || agents[task.agentId]?.state === "done")
          .map((task) => ({ id: task.id, label: task.title, help: `#${task.number} in ${projects[task.projectId]?.name}${task.done ? " · done" : ""}`, icon: <ArrowRight size={18} />, go: to(task.agentId ? `/a/${task.agentId}` : `/p/${projects[task.projectId]?.slug}`) }))
      : []),
  ];
  const shown = query ? all.map((entry) => ({ entry, rank: matches(query, entry.label, entry.help) })).filter((item) => item.rank > 0).sort((a, b) => b.rank - a.rank).map((item) => item.entry).slice(0, 12) : all.slice(0, 12);
  const current = Math.min(at, shown.length - 1);

  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const choose = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    entry.go();
  };
  return (
    <Dialog open onClose={onClose} title="Search" bare width={580}>
      <div className="find">
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="find-list"
          aria-activedescendant={shown[current] ? `find-${shown[current].id}` : undefined}
          placeholder="Find an agent, a task or a setting"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setAt(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setAt((current + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(shown.length, 1));
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              choose(shown[current]);
            }
          }}
        />
        <ul id="find-list" role="listbox" ref={list} aria-label="Results">
          {shown.map((entry, index) => (
            <li key={entry.id} id={`find-${entry.id}`} role="option" aria-selected={index === current} className="pop-item" data-highlighted={index === current || undefined} onMouseMove={() => setAt(index)} onClick={() => choose(entry)}>
              {entry.icon}
              <span className="pop-text cut">{entry.label}</span>
              {entry.help && <span className="quiet cut find-help">{entry.help}</span>}
            </li>
          ))}
          {shown.length === 0 && <li className="quiet folders-none">Nothing matches “{query}”.</li>}
        </ul>
      </div>
    </Dialog>
  );
}
