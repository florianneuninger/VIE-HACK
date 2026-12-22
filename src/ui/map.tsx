"use client";
/** What has to happen before what. Left to right, one line per dependency. */
import { Check } from "@phosphor-icons/react";
import type { Task } from "../shared/types";
import { Critter } from "./critter";
import { columnOf, moodOf, waitsFor } from "./look";
import { HEIGHT, layOut, WIDTH } from "./layout";
import { useBoard } from "./store";

export function TaskMap({ tasks, onOpen }: { tasks: Task[]; onOpen: (task: Task) => void }) {
  const agents = useBoard((state) => state.agents);
  const all = useBoard((state) => state.tasks);
  const linked = new Set(tasks.flatMap((task) => (task.needs.length > 0 ? [task.id, ...task.needs] : [])));
  const shown = tasks.filter((task) => !task.done || linked.has(task.id));
  if (shown.length === 0) return <p className="lane-empty map-empty">There is nothing to map yet. Open a task and set what it comes after.</p>;
  const { places, width, height } = layOut(shown);
  return (
    <div className="map" tabIndex={0} role="group" aria-label="Tasks and what they wait for">
      <div style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true">
          {[...places.values()].flatMap(({ task, x, y }) =>
            task.needs.map((id) => {
              const from = places.get(id);
              if (!from) return null;
              const x1 = from.x + WIDTH;
              const y1 = from.y + HEIGHT / 2;
              const y2 = y + HEIGHT / 2;
              const bend = Math.max(28, (x - x1) / 2);
              return <path key={`${id}${task.id}`} d={`M${x1} ${y1}C${x1 + bend} ${y1} ${x - bend} ${y2} ${x} ${y2}`} data-open={from.task.done ? undefined : true} />;
            }),
          )}
        </svg>
        {[...places.values()].map(({ task, x, y }) => {
          const agent = task.agentId ? agents[task.agentId] : undefined;
          const live = agent && agent.state !== "done";
          const waits = waitsFor(task, all).length > 0;
          return (
            <button key={task.id} type="button" className="map-task" data-column={columnOf(task, agent)} data-urgent={(live && (agent.state === "asking" || agent.state === "failed")) || undefined} data-ready={(live && agent.state === "ready") || undefined} data-waits={waits || undefined} style={{ left: x, top: y, width: WIDTH, height: HEIGHT }} onClick={() => onOpen(task)}>
              {live ? <Critter name={agent.name} mood={moodOf(agent)} size={30} /> : task.done ? <Check size={16} weight="bold" className="plus" /> : <span className="quiet num">#{task.number}</span>}
              <span className="map-title">{task.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
