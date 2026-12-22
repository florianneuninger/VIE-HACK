"use client";
import Link from "next/link";
import { Play } from "@phosphor-icons/react";
import { useState } from "react";
import type { Agent, Task } from "../shared/types";
import { AddProjectStart } from "./add-project";
import { AskCard } from "./ask";
import { Composer } from "./composer";
import { Critter } from "./critter";
import { ago, clashesOf, columnOf, headline, isYourTurn, moodOf, saying, sortTasks, waitsFor } from "./look";
import { useLaunch } from "./launch";
import { ClashCard } from "./overlap";
import { Button, Changes, Tip } from "./parts";
import { attempt, useBoard } from "./store";
import { TaskDialog, taskText } from "./task";

const RANK = { asking: 0, failed: 1, ready: 2 } as Record<string, number>;

export function Home() {
  const { agents, projects, tasks, overlaps, me, activity } = useBoard();
  const [open, setOpen] = useState<string | null>(null);
  if (Object.keys(projects).length === 0) return <AddProjectStart />;

  const live = Object.values(agents).filter((agent) => agent.state !== "done");
  const mine = live.filter((agent) => agent.ownerId === me.id || (agent.open && agent.state === "asking"));
  const turns = mine.filter(isYourTurn).sort((a, b) => RANK[a.state]! - RANK[b.state]! || a.updatedAt.localeCompare(b.updatedAt));
  const shared = clashesOf(overlaps.filter((overlap) => me.role === "owner" || me.role === "admin" || overlap.agentIds.some((id) => agents[id]?.ownerId === me.id)));
  const crowd = [...live].sort((a, b) => Number(b.ownerId === me.id) - Number(a.ownerId === me.id) || a.createdAt.localeCompare(b.createdAt));

  const canStart = me.role !== "viewer";
  const next = sortTasks(
    Object.values(tasks).filter((task) => columnOf(task, task.agentId ? agents[task.agentId] : undefined) === "todo" && waitsFor(task, tasks).length === 0 && (task.assigneeId === null || task.assigneeId === me.id)),
    "todo",
  );
  const opened = open ? tasks[open] : undefined;

  return (
    <div className="home">
      <h1 className="home-title">{canStart ? headline(mine, shared) : headline(live, shared, "All quiet.")}</h1>
      {canStart && <Composer crowd={crowd} autoFocus={turns.length === 0} fresh={Object.keys(tasks).length === 0} />}
      {(turns.length > 0 || shared.length > 0) && (
        <section aria-labelledby="your-turn">
          <h2 id="your-turn" className="part-title">
            Your turn
          </h2>
          {turns
            .filter((agent) => agent.state === "asking")
            .map((agent) => (
              <Turn key={agent.id} agent={agent} />
            ))}
          {shared.map((clash) => (
            <ClashCard key={clash.agentIds.join()} clash={clash} />
          ))}
          {turns
            .filter((agent) => agent.state !== "asking")
            .map((agent) => (
              <Turn key={agent.id} agent={agent} />
            ))}
        </section>
      )}
      {next.length > 0 && canStart && (
        <section aria-labelledby="up-next">
          <h2 id="up-next" className="part-title">
            Up next
          </h2>
          <ul>
            {next.slice(0, NEXT_SHOWN).map((task) => (
              <UpNext key={task.id} task={task} onOpen={() => setOpen(task.id)} />
            ))}
          </ul>
        </section>
      )}
      {activity.length > 0 && (
        <section aria-labelledby="lately">
          <h2 id="lately" className="part-title">
            Lately
          </h2>
          <ul className="lately">
            {activity.slice(0, turns.length > 2 ? 4 : 7).map((entry) => {
              const agent = entry.agentId ? agents[entry.agentId] : undefined;
              const words = <span>{entry.text}</span>;
              return (
                <li key={entry.id}>
                  {agent ? <Link href={`/a/${agent.id}`}>{words}</Link> : words}
                  <time dateTime={entry.at}>{ago(entry.at)}</time>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {opened && <TaskDialog key={opened.id} task={opened} onClose={() => setOpen(null)} />}
    </div>
  );
}

const NEXT_SHOWN = 5;

/** A task nobody works on yet, one click away from starting. */
function UpNext({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const project = useBoard((state) => state.projects[task.projectId]);
  const launch = useLaunch(task.projectId);
  return (
    <li className="next">
      <button type="button" className="next-open cut" onClick={onOpen}>
        <b>{task.title}</b> <span className="quiet">{project?.name}</span>
      </button>
      <Tip text={launch.problem ?? `Start ${launch.harness?.label ?? "an agent"} on this`}>
        <Button size="small" disabled={launch.problem !== null} onClick={() => attempt(() => launch.start({ taskId: task.id, text: taskText(task) }))}>
          <Play size={12} weight="fill" /> Start
        </Button>
      </Tip>
    </li>
  );
}

function Turn({ agent }: { agent: Agent }) {
  const task = useBoard((state) => state.tasks[agent.taskId]);
  const project = useBoard((state) => state.projects[agent.projectId]);
  return (
    <article className="turn">
      <div className="turn-faces">
        <Critter name={agent.name} mood={moodOf(agent)} size={36} />
      </div>
      <div className="turn-text">
        <div className="turn-head">
          <Link href={`/a/${agent.id}`}>
            <h3 className="cut">{task?.title}</h3>
          </Link>
          <span className="quiet cut">
            {agent.name} in {project?.name}
          </span>
        </div>
        {agent.state === "asking" && agent.ask ? (
          <AskCard agent={agent} ask={agent.ask} />
        ) : (
          <p className="turn-say">
            {saying(agent)}
            {agent.changes.files > 0 && (
              <>
                <span className="sep" />
                <Changes {...agent.changes} />
              </>
            )}
          </p>
        )}
      </div>
      {agent.state !== "asking" && (
        <Link href={`/a/${agent.id}`} className="btn btn-line turn-open">
          {agent.state === "failed" ? "See what happened" : agent.changes.files > 0 ? "Look at it" : "Read it"}
        </Link>
      )}
    </article>
  );
}
