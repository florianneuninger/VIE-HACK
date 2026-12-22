"use client";
import { CaretRight, DownloadSimple, FolderSimple, GearSix, GithubLogo, Kanban, LinkSimple, Paperclip, Play, Plus, TreeStructure } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Agent, Task } from "../shared/types";
import { act } from "./api";
import { Composer } from "./composer";
import { Critter } from "./critter";
import { useLaunch, type Launch } from "./launch";
import { clashesOf, COLUMNS, columnOf, isYourTurn, moodOf, saying, sortTasks, waitsFor, type Column } from "./look";
import { TaskMap } from "./map";
import { ClashCard } from "./overlap";
import { Avatar, Button, Changes, IconButton, Menu, Tip, withCode } from "./parts";
import { ProjectSettings } from "./project-settings";
import { attempt, toast, useBoard } from "./store";
import { IssuesDialog, NewTaskDialog, TaskDialog, taskText } from "./task";

const DONE_SHOWN = 8;

export function ProjectPage({ slug }: { slug: string }) {
  const { projects, tasks, agents, overlaps, me, github, computers } = useBoard();
  const project = Object.values(projects).find((item) => item.slug === slug);
  const [view, setView] = useState<"board" | "map">("board");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<"task" | "issues" | null>(null);
  const [settings, setSettings] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const router = useRouter();
  const launch = useLaunch(project?.id ?? "none");

  const crew = Object.values(agents).filter((agent) => agent.projectId === project?.id && agent.state !== "done");
  const urgent = crew.some((agent) => agent.ownerId === me.id && isYourTurn(agent));
  // A phone shows one column at a time, and starts with the one that needs you. Decided once, so nothing jumps under a finger.
  const [urgentFirst] = useState(urgent);

  if (!project) {
    return (
      <div className="home">
        <h1 className="home-title">There is no project here.</h1>
        <p className="quiet">
          It may have been removed. <Link className="text-link" href="/">Go home</Link>
        </p>
      </div>
    );
  }

  const mine = Object.values(tasks).filter((task) => task.projectId === project.id);
  const shared = clashesOf(overlaps.filter((overlap) => overlap.projectId === project.id));
  const canEdit = me.role !== "viewer";
  const untouched = mine.length > 0 && mine.every((task) => !task.agentId && !task.done);
  const opened = open ? tasks[open] : undefined;
  const preparing = project.checkouts.find((checkout) => checkout.state === "preparing");
  const failed = !preparing && project.checkouts.length > 0 && project.checkouts.every((checkout) => checkout.state === "failed") ? project.checkouts[0] : undefined;
  const byColumn = (column: Column) => sortTasks(mine.filter((task) => columnOf(task, task.agentId ? agents[task.agentId] : undefined) === column), column, agents);

  async function start(task: Task) {
    if (launch.problem) return toast(launch.problem, true);
    const agentId = await attempt(() => launch.start({ taskId: task.id, text: taskText(task) }));
    return agentId;
  }

  async function drop(id: string, column: Column, before?: Task) {
    const task = tasks[id];
    if (!task) return;
    const from = columnOf(task, task.agentId ? agents[task.agentId] : undefined);
    if (column === "working" && from === "todo") await start(task);
    else if (column === "done" && from === "todo") await attempt(() => act("updateTask", { id, done: true }));
    else if (column === "todo" && from === "done") await attempt(() => act("updateTask", { id, done: false }));
    else if (column === "todo" && from === "todo") {
      const list = byColumn("todo").filter((item) => item.id !== id);
      const at = before ? list.findIndex((item) => item.id === before.id) : list.length;
      const prev = list[at - 1]?.position;
      const next = list[at]?.position;
      const position = prev === undefined ? (next ?? 1) - 1 : next === undefined ? prev + 1 : (prev + next) / 2;
      await attempt(() => act("updateTask", { id, position }));
    } else if (from !== column) toast(from === "todo" ? "An agent moves it there when it needs you." : "Its agent decides when this moves. Open it to finish or stop it.");
  }

  return (
    <div className="project">
      <header className="project-head">
        <div className="project-name">
          <h1 className="cut">{project.name}</h1>
          <p className="quiet">
            {project.github ? (
              <a href={`https://github.com/${project.github}`} target="_blank" rel="noreferrer" className="row">
                <GithubLogo size={15} /> {project.github}
              </a>
            ) : (
              <span className="row">
                <FolderSimple size={15} /> <span className="cut" title={project.checkouts[0]?.path ?? undefined}>{project.checkouts[0]?.path?.split("/").slice(-2).join("/") ?? project.remote}</span>
              </span>
            )}
          </p>
        </div>
        <div className="row">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={view === "board"} onClick={() => setView("board")}>
              <Kanban size={16} /> Board
            </button>
            <button type="button" role="tab" aria-selected={view === "map"} onClick={() => setView("map")}>
              <TreeStructure size={16} /> Map
            </button>
          </div>
          <IconButton label="Project settings" onClick={() => setSettings(true)}>
            <GearSix size={18} />
          </IconButton>
        </div>
      </header>

      {preparing && (
        <p className="banner">
          <span className="spinner" />
          <span className="grow">{computers[preparing.computerId]?.name ?? "A computer"} is getting a copy of the project.{canEdit && " You can add tasks already."}</span>
        </p>
      )}
      {failed && (
        <p className="banner banner-bad">
          <span className="grow">The project could not be copied. {failed.detail && withCode(failed.detail)}</span>
          {canEdit && (
            <Button size="small" onClick={() => act("prepare", { projectId: project.id, computerId: failed.computerId })}>
              Try again
            </Button>
          )}
        </p>
      )}

      {canEdit && <Composer key={project.id} projectId={project.id} crowd={crew} fresh={mine.length === 0} />}
      {shared.length > 0 && (
        <section className="project-overlaps" aria-label="Files with more than one agent">
          {shared.map((clash) => (
            <ClashCard key={clash.agentIds.join()} clash={clash} />
          ))}
        </section>
      )}

      {view === "map" ? (
        <TaskMap tasks={mine} onOpen={(task) => (task.agentId && agents[task.agentId] ? router.push(`/a/${task.agentId}`) : setOpen(task.id))} />
      ) : (
        <div className="board">
          {COLUMNS.map((column) => {
            const all = byColumn(column.id);
            const rows = column.id === "done" && !allDone ? all.slice(0, DONE_SHOWN) : all;
            return (
              <Lane key={column.id} first={column.id === "human" && urgentFirst} onDrop={(id) => void drop(id, column.id)}>
                <h2>
                  {column.label} <span className={urgent && column.id === "human" ? "lane-count lane-count-signal" : "lane-count"}>{all.length}</span>
                  {column.id === "todo" && canEdit && (
                    <Menu
                      trigger={
                        <button type="button" className="icon-btn" aria-label="Add tasks">
                          <Plus size={16} />
                        </button>
                      }
                      entries={[
                        { label: "Write a task", icon: <Plus size={16} />, onSelect: () => setAdding("task") },
                        project.github !== null && { label: "Bring in GitHub issues", icon: <DownloadSimple size={16} />, help: github ? undefined : "Connect GitHub in Settings first", disabled: !github, onSelect: () => setAdding("issues") },
                      ]}
                    />
                  )}
                </h2>
                <ul>
                  {rows.map((task) => (
                    <TaskCard key={task.id} task={task} agent={task.agentId ? agents[task.agentId] : undefined} column={column.id} launch={launch} canEdit={canEdit} onOpen={() => setOpen(task.id)} onStart={() => start(task)} onDropBefore={(id) => void drop(id, column.id, task)} />
                  ))}
                </ul>
                {rows.length === 0 && <p className="lane-empty">{column.id === "working" && untouched && canEdit ? "Press Start on a task, and an agent gets to work here." : EMPTY[column.id]}</p>}
                {rows.length < all.length && (
                  <Button look="bare" size="small" onClick={() => setAllDone(true)}>
                    Show {all.length - rows.length} more
                  </Button>
                )}
              </Lane>
            );
          })}
        </div>
      )}

      {opened && <TaskDialog key={opened.id} task={opened} onClose={() => setOpen(null)} />}
      {adding === "task" && <NewTaskDialog projectId={project.id} onClose={() => setAdding(null)} />}
      {adding === "issues" && <IssuesDialog projectId={project.id} onClose={() => setAdding(null)} />}
      {settings && <ProjectSettings project={project} onClose={() => setSettings(false)} />}
    </div>
  );
}

const EMPTY: Record<Column, string> = {
  todo: "Nothing is waiting. Write something above and save it for later.",
  working: "No agent is working here right now.",
  human: "Agents land here when they have a question or a result.",
  done: "Finished work collects here.",
};

function Lane({ children, first, onDrop }: { children: React.ReactNode; first: boolean; onDrop: (id: string) => void }) {
  const [over, setOver] = useState(false);
  return (
    <section
      className="lane"
      data-over={over || undefined}
      data-first={first || undefined}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("text/crowd-task")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const id = event.dataTransfer.getData("text/crowd-task");
        if (id) onDrop(id);
      }}
    >
      {children}
    </section>
  );
}

function TaskCard({ task, agent, column, launch, canEdit, onOpen, onStart, onDropBefore }: { task: Task; agent: Agent | undefined; column: Column; launch: Launch; canEdit: boolean; onOpen: () => void; onStart: () => Promise<unknown>; onDropBefore: (id: string) => void }) {
  const { tasks, people, me, projects } = useBoard();
  const waits = waitsFor(task, tasks);
  const live = agent && agent.state !== "done";
  const turn = live && agent.ownerId === me.id && isYourTurn(agent);
  const responsible = task.assigneeId ?? agent?.ownerId ?? null;
  const base = projects[task.projectId]?.defaultBranch;
  return (
    <li
      className="card"
      data-urgent={(turn && agent.state !== "ready") || undefined}
      data-ready={(turn && agent.state === "ready") || undefined}
      data-done={task.done || undefined}
      draggable={canEdit && (column === "todo" || (column === "done" && !live))}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/crowd-task", task.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => column === "todo" && event.dataTransfer.types.includes("text/crowd-task") && event.preventDefault()}
      onDrop={(event) => {
        if (column !== "todo") return;
        event.preventDefault();
        event.stopPropagation();
        const id = event.dataTransfer.getData("text/crowd-task");
        if (id && id !== task.id) onDropBefore(id);
      }}
    >
      {live && (
        <div className="card-agent">
          <Critter name={agent.name} mood={moodOf(agent)} size={30} />
          <div className="cut">
            <b>{agent.name}</b>
            <span className="card-say cut">{saying(agent)}</span>
          </div>
        </div>
      )}
      <h3>
        {agent && (live || task.done) ? (
          <Link href={`/a/${agent.id}`} className="card-open">
            <span className="card-title">{task.title}</span>
          </Link>
        ) : (
          <button type="button" className="card-open" onClick={onOpen}>
            <span className="card-title">{task.title}</span>
          </button>
        )}
      </h3>
      <div className="card-foot">
        <span className="quiet num">#{task.number}</span>
        {task.issue && (
          <span className="quiet row" title={`GitHub issue ${task.issue.number}`}>
            <LinkSimple size={13} /> {task.issue.number}
          </span>
        )}
        {!live && task.files.length > 0 && (
          <span className="quiet row num" title={task.files.map((file) => file.name).join(", ")}>
            <Paperclip size={13} /> {task.files.length}
          </span>
        )}
        {live && agent.changes.files > 0 && <Changes added={agent.changes.added} removed={agent.changes.removed} />}
        {column === "todo" && waits.length > 0 && (
          <Tip text={`After ${waits.map((item) => `“${item.title}”`).join(", ")}`}>
            <span className="tag">after {waits.map((item) => `#${item.number}`).join(", ")}</span>
          </Tip>
        )}
        <span className="grow" />
        {responsible && responsible !== me.id && <Avatar person={people[responsible]} size={22} />}
        {column === "todo" && canEdit && (
          <Tip text={launch.problem ?? `Start ${launch.harness?.label ?? "an agent"} on this. It works on its own copy, ${base ?? "main"} stays as it is.`}>
            <Button size="small" className="card-start" look={waits.length > 0 ? "bare" : "line"} disabled={launch.problem !== null} onClick={onStart}>
              <Play size={12} weight="fill" /> Start
            </Button>
          </Tip>
        )}
        {column !== "todo" && !task.done && <CaretRight size={13} className="card-go" />}
      </div>
    </li>
  );
}
