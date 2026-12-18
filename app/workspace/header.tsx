"use client";

import type { KeyboardEvent } from "react";
import { agentTotals } from "@/src/workspace/overview";
import { sharedPaths } from "@/src/workspace/derive";
import type { Project } from "@/src/workspace/types";
import { StatusPill } from "./bits";

export type ProjectView = "workspace" | "plan" | "readme";

const tabs: { id: ProjectView; label: string }[] = [
  { id: "workspace", label: "Workspace" },
  { id: "plan", label: "Plan & Claims" },
  { id: "readme", label: "README" },
];

export function ProjectHeader(props: {
  project: Project;
  view: ProjectView;
  metaOpen: boolean;
  onView: (view: ProjectView) => void;
  onToggleMeta: () => void;
}) {
  const { project, view, metaOpen, onView, onToggleMeta } = props;
  const { active, total } = agentTotals(project);
  const overlaps = sharedPaths(project).size;

  function onTabsKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === view);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const id = tabs[next].id;
    onView(id);
    document.getElementById(`ws-tab-${id}`)?.focus();
  }

  return (
    <div className="ws-project-head">
      <div className="ws-project-title">
        <h2>{project.name}</h2>
        {overlaps > 0 ? (
          <StatusPill tone="overlap">Overlap</StatusPill>
        ) : total === 0 ? (
          <StatusPill tone="idle">No agents</StatusPill>
        ) : (
          <StatusPill tone={active > 0 ? "active" : "idle"}>{active > 0 ? "Active" : "Idle"}</StatusPill>
        )}
        <button
          type="button"
          className="ws-theme-btn"
          aria-expanded={metaOpen}
          aria-controls="ws-meta"
          onClick={onToggleMeta}
          style={{ marginLeft: "auto" }}
        >
          {metaOpen ? "Hide details" : "Details"}
        </button>
      </div>
      <div className="ws-tabs" role="tablist" aria-label="Project views" onKeyDown={onTabsKey}>
        {tabs.map((tab) => {
          const selected = view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={`ws-tab-${tab.id}`}
              role="tab"
              aria-selected={selected}
              aria-controls={`ws-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onView(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
