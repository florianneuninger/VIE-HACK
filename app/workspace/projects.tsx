"use client";

import type { CSSProperties } from "react";
import { sharedPaths } from "@/src/workspace/derive";
import type { Person, Project } from "@/src/workspace/types";
import { Avatar, StatusPill } from "./bits";

export function ProjectsScreen(props: { projects: Project[]; onOpen: (id: string) => void }) {
  const { projects, onOpen } = props;
  const repositories = projects.length;
  const activeAgents = projects.reduce((sum, project) => sum + totals(project).active, 0);

  return (
    <div
      className="ws-sans ws-projects"
      style={{
        boxSizing: "border-box",
        padding: "56px 32px 64px",
        color: "var(--fg)",
        fontSize: 13,
        lineHeight: 1.45,
      }}
    >
      <style>{`
        .ws-projects-row { cursor: pointer; }
        .ws-projects-row:hover { background: var(--hover); }
        .ws-projects-row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
      `}</style>
      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 24 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1
            style={{
              margin: 0,
              fontSize: 28,
              lineHeight: "34px",
              fontWeight: 500,
              letterSpacing: "-0.02em",
              color: "var(--fg)",
            }}
          >
            Projects
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: "var(--fg2)" }}>
            {plural(repositories, "repository")} · {plural(activeAgents, "agent")} active right now
          </p>
        </div>

        <div
          style={{
            overflowX: "auto",
            background: "var(--panel)",
            border: "1px solid var(--line)",
            borderRadius: 16,
          }}
        >
          <table
            style={{
              width: "100%",
              minWidth: 760,
              fontSize: 13,
              borderCollapse: "separate",
              borderSpacing: 0,
            }}
          >
            <thead>
              <tr>
                <th scope="col" style={{ ...headCell, width: "28%" }}>
                  Repository
                </th>
                <th scope="col" style={{ ...headCell, width: "14%" }}>
                  Active
                </th>
                <th scope="col" style={{ ...headCell, width: "58%" }}>
                  People and their agents
                </th>
              </tr>
            </thead>
            <tbody>
              {projects.map((project, index) => {
                const last = index === projects.length - 1;
                const { active, total } = totals(project);
                const people = project.people.filter((person) => person.agents.length > 0);
                const overlaps = sharedPaths(project).size;
                return (
                  <tr
                    key={project.id}
                    className="ws-projects-row"
                    tabIndex={0}
                    onClick={() => onOpen(project.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onOpen(project.id);
                      }
                    }}
                  >
                    <th scope="row" style={{ ...bodyCell(last), fontWeight: 400 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <FolderMark />
                        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                          <span style={{ fontSize: 14, fontWeight: 500, color: "var(--fg)" }}>{project.name}</span>
                          <span className="ws-mono" style={{ fontSize: 12, color: "var(--fg3)" }}>
                            {project.path}
                          </span>
                          <span style={{ fontSize: 13, color: "var(--fg2)" }}>Now · {project.now}</span>
                          <span style={{ fontSize: 13, color: "var(--fg3)" }}>Next · {project.next}</span>
                          {overlaps > 0 ? <StatusPill tone="overlap">{overlaps === 1 ? "1 overlap" : `${overlaps} overlaps`}</StatusPill> : null}
                        </div>
                      </div>
                    </th>
                    <td style={bodyCell(last)}>
                      <ActiveCount active={active} total={total} />
                    </td>
                    <td style={{ ...bodyCell(last), padding: people.length === 0 ? "16px 20px" : "14px 20px" }}>
                      {people.length === 0 ? (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            height: 30,
                            boxSizing: "border-box",
                            padding: "0 12px",
                            borderRadius: 6,
                            border: "1px dashed var(--dash)",
                            color: "var(--fg3)",
                            fontSize: 12.5,
                          }}
                        >
                          <PeopleMark />
                          No agents yet
                        </span>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {people.map((person) => (
                            <PersonChip key={person.id} person={person} />
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontSize: 12,
            color: "var(--fg3)",
            padding: "0 4px",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Dot on />
            Active
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Dot on={false} />
            Idle
          </span>
          <span>One person can run several agents, from any harness.</span>
        </div>
      </div>
    </div>
  );
}

function PersonChip({ person }: { person: Person }) {
  const active = person.agents.filter((agent) => agent.status === "active").length;
  const busy = active > 0;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        height: 30,
        boxSizing: "border-box",
        padding: "0 10px 0 4px",
        borderRadius: 6,
        border: person.isYou ? "1px solid var(--accent-line)" : "1px solid var(--line)",
        background: person.isYou ? "var(--accent-bg)" : "var(--panel)",
        whiteSpace: "nowrap",
      }}
    >
      <Avatar initials={person.initials} avatar={person.avatar} size={22} />
      <span style={{ fontSize: 12.5, fontWeight: 500, color: busy ? "var(--fg)" : "var(--fg2)" }}>
        {person.isYou ? "You" : person.short}
      </span>
      <span style={{ fontSize: 12, color: "var(--fg3)" }}>{harnessLine(person)}</span>
      <StatusPill tone={busy ? "active" : "idle"}>{busy ? "Active" : "Idle"}</StatusPill>
      {person.agents.length > 1 ? (
        <span style={{ fontSize: 12, color: "var(--fg2)", fontVariantNumeric: "tabular-nums" }}>
          {active} of {person.agents.length}
        </span>
      ) : null}
    </span>
  );
}

function ActiveCount({ active, total }: { active: number; total: number }) {
  if (total === 0) {
    return (
      <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
        <span style={countMuted}>0</span>
        <span style={countMeta}>no agents</span>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <Dot on={active > 0} />
      <span style={active > 0 ? countStrong : countMuted}>{active}</span>
      <span style={countMeta}>of {plural(total, "agent")}</span>
    </div>
  );
}

function Dot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 7,
        height: 7,
        borderRadius: "50%",
        boxSizing: "border-box",
        background: on ? "var(--ok)" : "transparent",
        border: on ? 0 : "1.5px solid var(--fg3)",
        boxShadow: "none",
        display: "inline-block",
        flex: "0 0 auto",
      }}
    />
  );
}

function FolderMark() {
  return (
    <span
      style={{
        width: 34,
        height: 34,
        borderRadius: 6,
        background: "var(--panel2)",
        border: "1px solid var(--line)",
        boxSizing: "border-box",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        color: "var(--fg2)",
        flex: "0 0 auto",
      }}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ flex: "0 0 auto", display: "block" }}
      >
        <path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
      </svg>
    </span>
  );
}

function PeopleMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: "0 0 auto", display: "block" }}
    >
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <path d="M15.5 5.6a3.2 3.2 0 0 1 0 6" />
      <path d="M17.5 14.2A5.5 5.5 0 0 1 20.5 19" />
    </svg>
  );
}

function totals(project: Project): { active: number; total: number } {
  let active = 0;
  let total = 0;
  for (const person of project.people) {
    total += person.agents.length;
    active += person.agents.filter((agent) => agent.status === "active").length;
  }
  return { active, total };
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

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const headCell: CSSProperties = {
  padding: "11px 20px",
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "var(--fg3)",
  background: "var(--panel2)",
  textAlign: "left",
  verticalAlign: "middle",
  borderBottom: "1px solid var(--line2)",
};

function bodyCell(last: boolean): CSSProperties {
  return {
    padding: "16px 20px",
    textAlign: "left",
    verticalAlign: "middle",
    borderBottom: last ? 0 : "1px solid var(--line2)",
  };
}

const countStrong: CSSProperties = {
  fontSize: 20,
  fontWeight: 500,
  letterSpacing: "-0.01em",
  color: "var(--fg)",
  fontVariantNumeric: "tabular-nums",
};

const countMuted: CSSProperties = { ...countStrong, color: "var(--fg3)" };

const countMeta: CSSProperties = { fontSize: 12.5, color: "var(--fg3)" };
