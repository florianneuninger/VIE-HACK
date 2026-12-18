"use client";

import { useState, type CSSProperties } from "react";
import { allAgents, claimBadge, sharedPaths } from "@/src/workspace/derive";
import type { Agent, Harness, Person } from "@/src/workspace/types";
import { Avatar, Badge, Mark, StatusDot, primaryButton, quietButton } from "./bits";

const harnesses: Harness[] = ["Claude Code", "Codex", "Grok Build"];

export function AgentsColumn(props: {
  project: import("@/src/workspace/types").Project;
  chatAgentId: string | null;
  harness: import("@/src/workspace/types").Harness;
  onHarness: (harness: import("@/src/workspace/types").Harness) => void;
  onStart: () => void;
  onSelectAgent: (agentId: string) => void;
}) {
  const { project, chatAgentId, harness, onHarness, onStart, onSelectAgent } = props;
  const [anotherOpen, setAnotherOpen] = useState(false);
  const shared = sharedPaths(project);
  const rows = allAgents(project);
  const active = rows.filter((row) => row.agent.status === "active").length;
  const subagentCount = rows.reduce((count, row) => count + row.agent.subagents.length, 0);
  const you = project.people.find((person) => person.isYou);
  const others = project.people.filter((person) => !person.isYou && person.agents.length > 0);
  const showStarter = you !== undefined && (you.agents.length === 0 || anotherOpen);

  return (
    <aside aria-label="Agents" className="ws-sans" style={columnStyle}>
      <div style={headerRow}>
        <h2 style={titleStyle}>Agents</h2>
        <span style={metaStyle}>{columnMeta(rows.length, active, subagentCount)}</span>
      </div>

      {you ? (
        <section aria-label={you.name} style={personSection}>
          {you.agents.length === 0 ? (
            <div style={starterPanel}>
              <PersonHeader person={you} />
              <StarterForm projectId={project.id} harness={harness} onHarness={onHarness} onStart={onStart} />
            </div>
          ) : (
            <>
              <PersonHeader person={you} />
              {you.agents.map((agent) => (
                <AgentCard
                  key={agent.id}
                  agent={agent}
                  inChat={agent.id === chatAgentId}
                  shared={shared}
                  onSelect={() => onSelectAgent(agent.id)}
                />
              ))}
              {showStarter ? (
                <div style={starterPanel}>
                  <StarterForm projectId={project.id} harness={harness} onHarness={onHarness} onStart={onStart} />
                </div>
              ) : (
                <button type="button" onClick={() => setAnotherOpen(true)} style={anotherButton}>
                  <PlusIcon />
                  Start another agent
                </button>
              )}
            </>
          )}
        </section>
      ) : null}

      {you && you.agents.length === 0 && others.length > 0 ? (
        <div style={{ padding: "4px 2px 0" }}>
          <span style={kickerStyle}>Also on this project</span>
        </div>
      ) : null}

      {others.map((person) => (
        <section key={person.id} aria-label={person.name} style={personSection}>
          <PersonHeader person={person} />
          {person.agents.map((agent) => (
            <AgentCard
              key={agent.id}
              agent={agent}
              inChat={agent.id === chatAgentId}
              shared={shared}
              onSelect={() => onSelectAgent(agent.id)}
            />
          ))}
        </section>
      ))}

      {others.length === 0 ? (
        <p style={emptyCopy}>
          Nobody else is on {project.name}. People who join show up here with their agents, subagents, branches and claims.
        </p>
      ) : null}
    </aside>
  );
}

function columnMeta(total: number, active: number, subagents: number): string {
  if (total === 0) return "0 running";
  const subLabel = subagents === 1 ? "1 subagent" : `${subagents} subagents`;
  return `${active} of ${total} active · ${subLabel}`;
}

function personMeta(person: Person): string {
  const count = person.agents.length;
  if (count === 0) return "No agents here";
  if (count === 1) return "1 agent";
  const active = person.agents.filter((agent) => agent.status === "active").length;
  return `${count} agents · ${active} active`;
}

function PersonHeader({ person }: { person: Person }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 2px" }}>
      <Avatar initials={person.initials} avatar={person.avatar} />
      <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>{person.name}</span>
      {person.isYou ? <span style={youTag}>You</span> : null}
      <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--fg3)", whiteSpace: "nowrap" }}>{personMeta(person)}</span>
    </div>
  );
}

function StarterForm(props: {
  projectId: string;
  harness: Harness;
  onHarness: (harness: Harness) => void;
  onStart: () => void;
}) {
  const { projectId, harness, onHarness, onStart } = props;
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ padding: 0, marginBottom: 8, fontSize: 12, fontWeight: 500, color: "var(--fg2)" }}>Start an agent with</legend>
      {harnesses.map((option) => {
        const selected = option === harness;
        return (
          <label
            key={option}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              height: 34,
              boxSizing: "border-box",
              padding: "0 10px",
              borderRadius: 5,
              border: selected ? "1px solid var(--accent)" : "1px solid var(--line)",
              background: selected ? "var(--accent-bg)" : "var(--panel)",
              fontSize: 13,
              fontWeight: 500,
              color: "var(--fg)",
              cursor: "pointer",
            }}
          >
            <input
              type="radio"
              name={`harness-${projectId}`}
              value={option}
              checked={selected}
              onChange={() => onHarness(option)}
              style={{ margin: 0, accentColor: "var(--accent)" }}
            />
            <Mark harness={option} size={18} />
            {option}
          </label>
        );
      })}
      <button type="button" onClick={onStart} style={{ ...primaryButton, height: 32, padding: "0 12px", fontSize: 12.5, alignSelf: "flex-start" }}>
        Start agent
      </button>
      <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.45, color: "var(--fg3)" }}>
        Run as many as you like, from any harness. Each one gets its own branch and claims.
      </p>
    </fieldset>
  );
}

function AgentCard(props: { agent: Agent; inChat: boolean; shared: Set<string>; onSelect: () => void }) {
  const { agent, inChat, shared, onSelect } = props;
  const active = agent.status === "active";
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={inChat}
      style={{
        width: "100%",
        margin: 0,
        textAlign: "left",
        font: "inherit",
        cursor: "pointer",
        background: "var(--panel)",
        border: inChat ? "1px solid var(--accent)" : "1px solid var(--line)",
        boxShadow: inChat ? "0 0 0 3px var(--accent-bg)" : "var(--shadow)",
        borderRadius: 6,
        padding: "9px 10px",
        display: "flex",
        flexDirection: "column",
        gap: 7,
        color: "inherit",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0, flexWrap: "wrap" }}>
        <Mark harness={agent.harness} size={20} />
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)", whiteSpace: "nowrap" }}>{agent.label}</span>
        {agent.taskId ? (
          <span
            className="ws-mono"
            style={{
              display: "inline-flex",
              alignItems: "center",
              height: 18,
              boxSizing: "border-box",
              padding: "0 5px",
              fontSize: 10.5,
              fontWeight: 600,
              color: "var(--fg2)",
              border: "1px solid var(--line)",
              borderRadius: 3,
              background: "var(--panel2)",
            }}
          >
            {agent.taskId}
          </span>
        ) : (
          <span style={{ fontSize: 11, color: "var(--fg3)" }}>No task</span>
        )}
        <span
          style={{
            marginLeft: "auto",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 11.5,
            fontWeight: active ? 500 : 400,
            color: active ? "var(--ok-fg)" : "var(--fg3)",
            whiteSpace: "nowrap",
          }}
        >
          <StatusDot status={agent.status} />
          {active ? "Active" : agent.idleLabel ?? "Idle"}
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, color: "var(--fg2)" }}>
        <BranchIcon />
        <span className="ws-mono" style={{ fontSize: 11, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {agent.branch}
        </span>
        {inChat ? (
          <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 600, color: "var(--accent)", whiteSpace: "nowrap" }}>In chat</span>
        ) : null}
      </div>
      {agent.claims.length > 0 ? (
        <ul style={{ listStyle: "none", margin: 0, padding: "6px 0 0", borderTop: "1px solid var(--line2)", display: "flex", flexDirection: "column", gap: 1 }}>
          {agent.claims.map((claim) => {
            const kind = claimBadge(claim.path, claim.kind, shared);
            const { dir, file } = splitPath(claim.path);
            return (
              <li
                key={`${claim.path}-${claim.since}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 22,
                  padding: "0 5px",
                  margin: "0 -5px",
                  borderRadius: 3,
                  background: kind === "shared" ? "var(--conf-bg)" : "transparent",
                }}
              >
                <span className="ws-mono" style={{ flex: 1, minWidth: 0, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {dir ? <span style={{ color: "var(--fg3)" }}>{dir}</span> : null}
                  <span style={{ color: "var(--fg)", fontWeight: 600 }}>{file}</span>
                  {claim.viaSubagent ? (
                    <span style={{ color: "var(--fg3)", fontWeight: 400 }}> · via {claim.viaSubagent}</span>
                  ) : null}
                </span>
                <Badge kind={kind} />
              </li>
            );
          })}
        </ul>
      ) : null}
      {agent.subagents.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <span style={{ fontSize: 11, fontWeight: 500, color: "var(--fg3)" }}>Subagents · {agent.subagents.length}</span>
          <ul style={{ listStyle: "none", margin: "0 0 0 5px", padding: "0 0 0 12px", borderLeft: "1px solid var(--dash)" }}>
            {agent.subagents.map((subagent) => (
              <li key={subagent.name} style={{ position: "relative", display: "flex", alignItems: "center", gap: 6, minHeight: 22, fontSize: 11.5 }}>
                <span aria-hidden style={{ position: "absolute", left: -12, top: 11, width: 9, height: 1, background: "var(--dash)" }} />
                <span className="ws-mono" style={{ fontSize: 11, color: "var(--fg)" }}>{subagent.name}</span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    color: subagent.status === "running" ? "var(--accent)" : "var(--fg3)",
                    whiteSpace: "nowrap",
                  }}
                >
                  <StatusDot status={subagent.status} />
                  {subagent.status}
                </span>
                <span style={{ flex: 1, minWidth: 0, color: "var(--fg3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subagent.note}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </button>
  );
}

function splitPath(path: string): { dir: string; file: string } {
  const slash = path.lastIndexOf("/");
  if (slash < 0) return { dir: "", file: path };
  return { dir: path.slice(0, slash + 1), file: path.slice(slash + 1) };
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden style={{ flex: "0 0 auto" }}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function BranchIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flex: "0 0 auto", display: "block" }}>
      <path d="M6 3.5v11" />
      <circle cx="18" cy="6.5" r="2.5" />
      <circle cx="6" cy="17.5" r="2.5" />
      <path d="M18 9a8.5 8.5 0 0 1-8.5 8.5" />
    </svg>
  );
}

const columnStyle: CSSProperties = {
  flex: "1 1 300px",
  height: "100%",
  minHeight: 0,
  minWidth: 0,
  overflowY: "auto",
  boxSizing: "border-box",
  padding: "16px 14px 18px",
  background: "transparent",
  borderRight: "1px solid var(--line)",
  display: "flex",
  flexDirection: "column",
  gap: 14,
  color: "var(--fg)",
  fontSize: 13,
  lineHeight: 1.45,
};

const headerRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "2px 2px",
  minHeight: 24,
};

const titleStyle: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 600, color: "var(--fg)" };
const metaStyle: CSSProperties = { fontSize: 12, color: "var(--fg3)", whiteSpace: "nowrap" };
const personSection: CSSProperties = { display: "flex", flexDirection: "column", gap: 6 };
const youTag: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: "var(--accent)",
  background: "var(--accent-bg)",
  padding: "1px 6px",
  borderRadius: 3,
};
const kickerStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "var(--fg3)",
};
const starterPanel: CSSProperties = {
  background: "var(--panel)",
  border: "1px solid var(--accent-line)",
  borderRadius: 6,
  padding: 12,
  display: "flex",
  flexDirection: "column",
  gap: 12,
  boxShadow: "var(--shadow)",
};
const anotherButton: CSSProperties = {
  ...quietButton,
  width: "100%",
  height: 30,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  border: "1px dashed var(--dash)",
  background: "transparent",
  color: "var(--fg2)",
  cursor: "pointer",
};
const emptyCopy: CSSProperties = { margin: "2px 2px 0", fontSize: 12, lineHeight: 1.5, color: "var(--fg3)" };
