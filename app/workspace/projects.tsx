"use client";

import { sharedPaths } from "@/src/workspace/derive";
import { agentTotals, overviewTotals } from "@/src/workspace/overview";
import type { Person, Project } from "@/src/workspace/types";
import { Avatar, StatusPill } from "./bits";

export function ProjectsScreen(props: { projects: Project[]; onOpen: (id: string) => void }) {
  const { projects, onOpen } = props;
  const totals = overviewTotals(projects);

  return (
    <div className="ws-sans ws-projects ws-overview">
      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        <p style={{ margin: 0, maxWidth: 640, fontSize: 14, lineHeight: 1.5, color: "var(--fg2)" }}>
          Sample workspace. Counts come from these projects only.
        </p>
        <div className="ws-summary" aria-label="Workspace summary">
          <div>
            <strong>{totals.projects}</strong>
            <span>Projects</span>
          </div>
          <div>
            <strong>{totals.activeAgents}</strong>
            <span>Active agents</span>
          </div>
          <div>
            <strong>{totals.overlaps}</strong>
            <span>Open overlaps</span>
          </div>
          <div>
            <strong>{totals.questions}</strong>
            <span>Open questions</span>
          </div>
        </div>

        <ul className="ws-project-list">
          {projects.map((project) => {
            const { active, total } = agentTotals(project);
            const people = project.people.filter((person) => person.agents.length > 0);
            const overlaps = sharedPaths(project).size;
            return (
              <li key={project.id}>
                <button type="button" className="ws-project-card" aria-label={`Open ${project.name}`} onClick={() => onOpen(project.id)}>
                  <span className="ws-project-id">
                    <strong>{project.name}</strong>
                    {overlaps > 0 ? <OverlapWarning count={overlaps} /> : total === 0 ? <StatusPill tone="idle">No agents</StatusPill> : <StatusPill tone={active > 0 ? "active" : "idle"}>{active > 0 ? "Active" : "Idle"}</StatusPill>}
                    <em>{project.path}</em>
                  </span>
                  <span className="ws-plan-line">
                    <span>Now</span>
                    {project.now}
                  </span>
                  <span className="ws-people">
                    {people.length === 0 ? (
                      <span className="ws-person-meta" style={{ color: "var(--fg2)", fontSize: 14 }}>
                        No agents yet
                      </span>
                    ) : (
                      people.map((person) => <PersonMeta key={person.id} person={person} />)
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p style={{ margin: 0, fontSize: 13, color: "var(--fg2)" }}>
          A filled dot means an active agent. People and harness names are labels, not separate controls.
        </p>
      </div>
    </div>
  );
}

function PersonMeta({ person }: { person: Person }) {
  const active = person.agents.filter((agent) => agent.status === "active").length;
  return (
    <span className="ws-person-meta" style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 28, color: "var(--fg)", fontSize: 14 }}>
      <Avatar initials={person.initials} avatar={person.avatar} size={24} fontSize={12} />
      <span style={{ fontWeight: 600 }}>{person.isYou ? "You" : person.short}</span>
      <span style={{ color: "var(--fg2)" }}>{harnessLine(person)}</span>
      <span style={{ fontWeight: 700 }}>{active > 0 ? "Active" : "Idle"}</span>
    </span>
  );
}

function OverlapWarning({ count }: { count: number }) {
  const files = count === 1 ? "1 file" : `${count} files`;
  return (
    <span className="ws-overlap-warn" role="status" aria-label={`Warning: Overlap on ${files}`}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 4.2 2.9 20.2a1.15 1.15 0 0 0 1 1.73h16.2a1.15 1.15 0 0 0 1-1.73L12 4.2z" />
        <path d="M12 10v4.4" />
        <path d="M12 17.3h.01" />
      </svg>
      <span>Overlap</span>
      <span aria-hidden="true">·</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{files}</span>
    </span>
  );
}

function harnessLine(person: Person): string {
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const agent of person.agents) {
    const seen = counts.get(agent.harness) ?? 0;
    if (seen === 0) order.push(agent.harness);
    counts.set(agent.harness, seen + 1);
  }
  return order
    .map((harness) => {
      const count = counts.get(harness) ?? 0;
      return count > 1 ? `${harness} ×${count}` : harness;
    })
    .join(" · ");
}
