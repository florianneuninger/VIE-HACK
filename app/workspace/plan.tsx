"use client";

import { useState, type CSSProperties } from "react";
import { allAgents, findAgent, openTaskCount, stages, statusWord } from "@/src/workspace/derive";
import type { Task, TaskStatus } from "@/src/workspace/types";
import { Avatar, primaryButton, quietButton } from "./bits";
import { Disclosure } from "./disclosure";

export function PlanColumn(props: {
  project: import("@/src/workspace/types").Project;
  canAct: boolean;
  selectedTaskId: string | null;
  onTake: (taskId: string) => void;
  onRelease: (taskId: string) => void;
  onHand: (taskId: string, agentId: string) => void;
  onEdit: (taskId: string) => void;
  onOpenGraph: () => void;
  variant?: "column" | "page";
  currentTaskId?: string | null;
}) {
  const { project, canAct, selectedTaskId, onTake, onRelease, onHand, onEdit, onOpenGraph, variant = "column", currentTaskId } = props;
  const counts = openTaskCount(project.tasks);
  const planStages = stages(project.tasks);
  const byId = new Map(project.tasks.map((task) => [task.id, task]));
  const yourAgentIds = new Set(allAgents(project).filter((row) => row.person.isYou).map((row) => row.agent.id));
  const yourAgents = project.people.filter((person) => person.isYou).flatMap((person) => person.agents);
  const meta = project.tasks.length === 0 ? "No tasks" : `${counts.open} open · ${counts.done} done`;
  const nowSet = project.now !== "Not set yet";
  const nextSet = project.next !== "Not set yet";
  const [showAll, setShowAll] = useState(false);
  const [opened, setOpened] = useState<number | null>(null);
  const running = planStages.find((stage) => stage.state === "running");
  const firstOpen = planStages.find((stage) => stage.state !== "done");

  return (
    <aside aria-label="Plan" className="ws-sans ws-pane" style={variant === "page" ? pageStyle : columnStyle}>
      <div style={headerRow}>
        <h2 style={titleStyle}>Plan</h2>
        <span style={{ fontSize: 12, color: "var(--fg3)", whiteSpace: "nowrap" }}>{meta}</span>
      </div>

      <section aria-label="Now and next" style={goalsStyle}>
        <div style={{ padding: "10px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ ...kicker, color: "var(--accent)", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--accent)", display: "inline-block" }} />
            Now
          </span>
          <p style={{ margin: 0, fontSize: nowSet ? 13.5 : 13, fontWeight: nowSet ? 500 : 400, lineHeight: nowSet ? "19px" : "18px", color: nowSet ? "var(--fg)" : "var(--fg3)" }}>
            {project.now}
          </p>
        </div>
        <div style={{ padding: "10px 12px", borderLeft: "1px solid var(--line2)", display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={kicker}>Next</span>
          <p style={{ margin: 0, fontSize: 13, lineHeight: "18px", color: nextSet ? "var(--fg2)" : "var(--fg3)" }}>{project.next}</p>
        </div>
      </section>

      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 2px 0" }}>
        <span style={kicker}>Tasks</span>
        {project.tasks.length > 0 ? (
          <span style={{ fontSize: 12, color: "var(--fg3)" }}>{canAct ? "Stages run in order" : "Start an agent to take or edit tasks"}</span>
        ) : null}
        {project.tasks.length > 0 ? (
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: 4 }}>
            <button type="button" aria-pressed={showAll} onClick={() => setShowAll((current) => !current)} style={actionButton(false)}>
              {showAll ? "Current stage" : "All stages"}
            </button>
            <button type="button" onClick={onOpenGraph} style={actionButton(false)}>
              Graph
            </button>
          </span>
        ) : null}
      </div>

      {project.tasks.length === 0 ? (
        <div style={emptyBox}>
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 500, color: "var(--fg)" }}>No tasks yet</p>
          <p style={{ margin: 0, maxWidth: 260, fontSize: 12.5, lineHeight: 1.5, color: "var(--fg2)" }}>
            Tasks show here in stages, with what each one needs and who has it.
          </p>
        </div>
      ) : (
        <ol aria-label="Plan stages" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {planStages.map((stage, position) => {
            const last = position === planStages.length - 1;
            const marker = markerColor(stage.state);
            const [head, ...rest] = stage.label.split(" · ");
            const expanded = showAll || (opened !== null ? stage.index === opened : running ? stage.index === running.index : stage.index === firstOpen?.index);
            const stagePanelId = `plan-stage-${project.id}-${stage.index}`;
            const stageButtonId = `${stagePanelId}-button`;
            return (
              <li key={stage.index} style={{ position: "relative", padding: last ? "0 0 0 30px" : "0 0 14px 30px" }}>
                {last ? null : (
                  <span aria-hidden style={{ position: "absolute", left: 9, top: 20, bottom: 0, width: 2, background: "var(--line)" }} />
                )}
                <span
                  aria-hidden
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    boxSizing: "border-box",
                    border: `2px solid ${marker}`,
                    background: "var(--bg)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 12,
                    fontWeight: 500,
                    color: marker,
                  }}
                >
                  {stage.index}
                </span>
                <h3 style={{ margin: 0, font: "inherit", fontWeight: 500 }}>
                  <button
                    type="button"
                    id={stageButtonId}
                    aria-expanded={expanded}
                    aria-controls={stagePanelId}
                    onClick={() => {
                      setShowAll(false);
                      setOpened(expanded ? -1 : stage.index);
                    }}
                    style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 2px", border: 0, background: "transparent", color: "inherit", font: "inherit", textAlign: "left", cursor: "pointer" }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{head}</span>
                    {rest.length > 0 ? <span style={{ fontSize: 12, color: "var(--fg3)" }}>{rest.join(" · ")}</span> : null}
                    <span style={{ fontSize: 12, color: "var(--fg3)" }}>{expanded ? "Hide" : `${stage.tasks.length} tasks`}</span>
                  </button>
                </h3>
                <div id={stagePanelId} role="region" aria-labelledby={stageButtonId} hidden={!expanded}>
                {stage.state === "done" ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {stage.tasks.map((task) => (
                      <span
                        key={task.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          height: 24,
                          boxSizing: "border-box",
                          padding: "0 8px",
                          border: task.id === selectedTaskId ? "1px solid var(--accent)" : "1px solid var(--line)",
                          borderRadius: 4,
                          background: task.id === selectedTaskId ? "var(--accent-bg)" : "var(--panel)",
                          boxShadow: "none",
                          fontSize: 12,
                          color: "var(--fg2)",
                        }}
                      >
                        <TaskGlyph status="done" size={12} />
                        <span className="ws-mono" style={{ fontSize: 12, fontWeight: 600, color: "var(--fg2)" }}>{task.id}</span>
                        {shortTitle(task.title)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 5 }}>
                    {stage.tasks.map((task) => (
                      <li key={task.id} style={{ position: "relative" }}>
                        <span aria-hidden style={{ position: "absolute", left: -20, top: 17, width: 20, height: 2, background: "var(--line)" }} />
                        <TaskCard
                          task={task}
                          byId={byId}
                          selected={task.id === selectedTaskId}
                          current={task.id === currentTaskId}
                          yours={task.ownerAgentId !== undefined && yourAgentIds.has(task.ownerAgentId)}
                          canAct={canAct}
                          yourAgents={yourAgents}
                          project={project}
                          onTake={onTake}
                          onRelease={onRelease}
                          onHand={onHand}
                          onEdit={onEdit}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

function TaskCard(props: {
  task: Task;
  byId: Map<string, Task>;
  selected: boolean;
  current?: boolean;
  yours: boolean;
  canAct: boolean;
  yourAgents: import("@/src/workspace/types").Agent[];
  project: import("@/src/workspace/types").Project;
  onTake: (taskId: string) => void;
  onRelease: (taskId: string) => void;
  onHand: (taskId: string, agentId: string) => void;
  onEdit: (taskId: string) => void;
}) {
  const { task, byId, selected, current, yours, canAct, yourAgents, project, onTake, onRelease, onHand, onEdit } = props;
  const owner = findAgent(project, task.ownerAgentId);
  const unassigned = !task.ownerAgentId;
  const handOptions = yourAgents.filter((agent) => agent.id !== task.ownerAgentId);
  const word = statusWord(task.status);

  return (
    <div
      style={{
        border: selected ? "1px solid var(--accent)" : "1px solid var(--line)",
        borderRadius: 6,
        background: selected ? "var(--accent-bg)" : "var(--panel)",
        padding: "8px 9px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        boxShadow: "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 7 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, paddingTop: 1, flex: "0 0 auto" }}>
          <TaskGlyph status={task.status} size={15} />
          <span style={{ fontSize: 13, fontWeight: 700, color: statusColor(task.status), whiteSpace: "nowrap" }}>{current ? `Current · ${word}` : word}</span>
        </span>
        <p style={{ margin: 0, flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, lineHeight: "17px", color: "var(--fg)" }}>
          <span className="ws-mono" style={{ fontSize: 13, fontWeight: 600, color: "var(--fg2)", marginRight: 8 }}>{task.id}</span>
          {task.title}
        </p>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
        {owner ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--fg)", minWidth: 0 }}>
            <Avatar initials={owner.person.initials} avatar={owner.person.avatar} size={18} />
            <span style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {owner.person.short} · {owner.agent.label}
            </span>
          </span>
        ) : (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--fg3)" }}>
            <span aria-hidden style={{ width: 18, height: 18, borderRadius: "50%", border: "1.5px dashed var(--dash)", boxSizing: "border-box", display: "inline-block" }} />
            Unassigned
          </span>
        )}
        <span style={{ marginLeft: "auto", display: "flex", gap: 4, flex: "0 0 auto", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {unassigned ? (
            <button type="button" disabled={!canAct} onClick={() => onTake(task.id)} style={actionButton(!canAct, true)}>
              Take task
            </button>
          ) : null}
          {yours ? (
            <button type="button" disabled={!canAct} onClick={() => onRelease(task.id)} style={actionButton(!canAct)}>
              Release task
            </button>
          ) : null}
          {yours ? (
            <select
              aria-label={`Handoff ${task.id} to`}
              disabled={!canAct || handOptions.length === 0}
              value=""
              onChange={(event) => {
                const agentId = event.target.value;
                if (agentId) onHand(task.id, agentId);
              }}
              style={actionButton(!canAct || handOptions.length === 0)}
            >
              <option value="">Handoff</option>
              {handOptions.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.label}
                </option>
              ))}
            </select>
          ) : null}
        </span>
      </div>
      <Disclosure label="Plan details">
        {task.needs.length > 0 ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, color: "var(--fg2)", marginBottom: 8 }}>
            Needs
            {task.needs.map((id) => {
              const dependency = byId.get(id);
              return (
                <span
                  key={id}
                  className="ws-mono"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                    height: 24,
                    boxSizing: "border-box",
                    padding: "0 6px",
                    border: "1px solid var(--line)",
                    borderRadius: 8,
                    background: "var(--panel2)",
                    fontSize: 12,
                    fontWeight: 500,
                    color: "var(--fg2)",
                  }}
                >
                  <TaskGlyph status={dependency?.status ?? "waiting"} size={11} />
                  {id}
                </span>
              );
            })}
          </div>
        ) : (
          <p style={{ margin: "0 0 8px", fontSize: 12, color: "var(--fg3)" }}>No earlier tasks required.</p>
        )}
        <button type="button" disabled={!canAct} onClick={() => onEdit(task.id)} style={actionButton(!canAct)}>
          Edit
        </button>
      </Disclosure>
    </div>
  );
}

function TaskGlyph({ status, size }: { status: TaskStatus; size: number }) {
  return (
    <span aria-hidden style={{ color: statusColor(status), display: "inline-flex", flex: "0 0 auto" }}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {status === "done" ? (
          <>
            <circle cx="12" cy="12" r="7.5" />
            <path d="m8.6 12.2 2.3 2.3 4.6-4.7" />
          </>
        ) : status === "in_progress" ? (
          <circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none" />
        ) : (
          <circle cx="12" cy="12" r="7.5" />
        )}
      </svg>
    </span>
  );
}

function statusColor(status: TaskStatus): string {
  if (status === "done") return "var(--status-done-fg)";
  if (status === "in_progress") return "var(--status-active-fg)";
  return "var(--fg3)";
}

function markerColor(state: "done" | "running" | "waiting"): string {
  if (state === "done") return "var(--status-done-fg)";
  if (state === "running") return "var(--status-active-fg)";
  return "var(--fg3)";
}

function shortTitle(title: string): string {
  const words = title.trim().split(/\s+/);
  return words.length > 2 ? words.slice(0, 2).join(" ") : title;
}

function actionButton(disabled: boolean, primary = false): CSSProperties {
  if (disabled) {
    return {
      ...quietButton,
      height: 32,
      padding: "0 10px",
      borderRadius: 8,
      fontSize: 13,
      border: "1px solid var(--line2)",
      background: "transparent",
      color: "var(--fg3)",
      cursor: "not-allowed",
    };
  }
  const base = primary ? primaryButton : quietButton;
  return {
    ...base,
    height: 32,
    padding: "0 10px",
    borderRadius: 8,
    fontSize: 13,
    cursor: "pointer",
  };
}

const columnStyle: CSSProperties = {
  flex: "1 1 auto",
  width: "100%",
  maxHeight: "100%",
  minHeight: 0,
  minWidth: 0,
  overflowY: "auto",
  boxSizing: "border-box",
  padding: "16px 16px 18px",
  background: "var(--bg)",
  borderLeft: "1px solid var(--line)",
  display: "flex",
  flexDirection: "column",
  gap: 16,
  color: "var(--fg)",
  fontSize: 14,
  lineHeight: 1.45,
};

const pageStyle: CSSProperties = {
  ...columnStyle,
  borderLeft: 0,
  background: "var(--bg)",
  padding: 24,
};

const headerRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "2px 2px",
  minHeight: 24,
};

const titleStyle: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 500, color: "var(--fg)" };

const goalsStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  background: "var(--panel)",
  border: "1px solid var(--line)",
  borderRadius: 12,
};

const kicker: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "var(--fg2)",
};

const emptyBox: CSSProperties = {
  border: "1px dashed var(--dash)",
  borderRadius: 6,
  padding: "32px 18px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 6,
  textAlign: "center",
  background: "var(--panel2)",
};
