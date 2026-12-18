"use client";

import { useState, type CSSProperties } from "react";
import { allAgents, claimBadge, sharedPaths } from "@/src/workspace/derive";
import type { Agent, Harness, Person } from "@/src/workspace/types";
import { Avatar, Badge, Mark, StatusPill, primaryButton, quietButton } from "./bits";
import { Disclosure } from "./disclosure";

const harnesses: Harness[] = ["Claude Code", "Codex", "Grok Build"];

export function AgentsColumn(props: {
  project: import("@/src/workspace/types").Project;
  chatAgentId: string | null;
  harness: import("@/src/workspace/types").Harness;
  onHarness: (harness: import("@/src/workspace/types").Harness) => void;
  onStart: () => void;
  unavailable?: Partial<Record<Harness, string>>;
  options?: Harness[];
  onSelectAgent: (agentId: string) => void;
  variant?: "column" | "rail";
}) {
  const { project, chatAgentId, harness, onHarness, onStart, unavailable, options, onSelectAgent, variant = "column" } = props;
  const [anotherOpen, setAnotherOpen] = useState(false);
  const shared = sharedPaths(project);
  const rows = allAgents(project);
  const active = rows.filter((row) => row.agent.status === "active").length;
  const subagentCount = rows.reduce((count, row) => count + row.agent.subagents.length, 0);
  const you = project.people.find((person) => person.isYou);
  const others = project.people.filter((person) => !person.isYou && person.agents.length > 0);
  const showStarter = you !== undefined && (you.agents.length === 0 || anotherOpen);

  return (
    <aside aria-label="Agents" className="ws-sans ws-pane" style={variant === "rail" ? railStyle : columnStyle}>
      <div style={headerRow}>
        <h2 style={titleStyle}>Agents</h2>
        <span style={metaStyle}>{columnMeta(rows.length, active, subagentCount)}</span>
      </div>

      {you ? (
        <section aria-label={you.name} style={personSection}>
          {you.agents.length === 0 ? (
            <div style={starterPanel}>
              <PersonHeader person={you} />
              <StarterForm projectId={project.id} harness={harness} onHarness={onHarness} onStart={onStart} unavailable={unavailable} options={options} />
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
                  <StarterForm projectId={project.id} harness={harness} onHarness={onHarness} onStart={onStart} unavailable={unavailable} options={options} />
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
      <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{person.name}</span>
      {person.isYou ? <span style={youTag}>You</span> : null}
      <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--fg2)", whiteSpace: "nowrap" }}>{personMeta(person)}</span>
    </div>
  );
}

function StarterForm(props: {
  projectId: string;
  harness: Harness;
  onHarness: (harness: Harness) => void;
  onStart: () => void;
  unavailable?: Partial<Record<Harness, string>>;
  options?: Harness[];
}) {
  const { projectId, harness, onHarness, onStart, unavailable, options } = props;
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ padding: 0, marginBottom: 8, fontSize: 12, fontWeight: 500, color: "var(--fg2)" }}>Start an agent with</legend>
      {(options && options.length > 0 ? options : harnesses).map((option) => {
        const selected = option === harness;
        const missing = unavailable?.[option];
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
              disabled={Boolean(missing)}
              onChange={() => onHarness(option)}
              style={{ margin: 0, accentColor: "var(--accent)" }}
            />
            <Mark harness={option} size={18} />
            {option}
            {missing ? <span style={{ marginLeft: "auto", fontSize: 11.5, fontWeight: 400, color: "var(--fg3)" }}>{missing}</span> : null}
          </label>
        );
      })}
      <button type="button" onClick={onStart} disabled={Boolean(unavailable?.[harness])} style={{ ...primaryButton, height: 32, padding: "0 12px", fontSize: 12.5, alignSelf: "flex-start", opacity: unavailable?.[harness] ? 0.45 : 1 }}>
        Start agent
      </button>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: "var(--fg2)" }}>
        Run as many as you like, from any harness. Each one gets its own branch and claims.
      </p>
    </fieldset>
  );
}

function agentDetailsLabel(claims: number, subagents: number): string {
  const parts = ["Agent details"];
  if (claims > 0) parts.push(`${claims} ${claims === 1 ? "claim" : "claims"}`);
  if (subagents > 0) parts.push(`${subagents} ${subagents === 1 ? "subagent" : "subagents"}`);
  return parts.join(" · ");
}

function AgentCard(props: { agent: Agent; inChat: boolean; shared: Set<string>; onSelect: () => void }) {
  const { agent, inChat, shared, onSelect } = props;
  const active = agent.status === "active";
  const ranked = agent.claims.map((claim) => ({ claim, kind: claimBadge(claim.path, claim.kind, shared) }));
  const overlaps = ranked.filter((item) => item.kind === "shared");
  const extras = ranked.filter((item) => item.kind !== "shared");
  const hasDetails = extras.length > 0 || agent.subagents.length > 0;
  return (
    <div
      style={{
        width: "100%",
        boxSizing: "border-box",
        background: "var(--panel)",
        border: inChat ? "1px solid var(--accent)" : "1px solid var(--line)",
        borderRadius: 12,
        padding: "9px 10px",
        display: "flex",
        flexDirection: "column",
        gap: 7,
        color: "inherit",
      }}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={inChat}
        style={{
          width: "100%",
          margin: 0,
          padding: 0,
          textAlign: "left",
          font: "inherit",
          cursor: "pointer",
          background: "transparent",
          border: 0,
          color: "inherit",
          display: "flex",
          flexDirection: "column",
          gap: 7,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0, flexWrap: "wrap" }}>
          <Mark harness={agent.harness} size={20} />
          <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)", whiteSpace: "nowrap" }}>{agent.label}</span>
          {agent.taskId ? (
            <span className="ws-mono" style={{ display: "inline-flex", alignItems: "center", height: 22, boxSizing: "border-box", padding: "0 6px", fontSize: 12, fontWeight: 600, color: "var(--fg)", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel2)" }}>
              {agent.taskId}
            </span>
          ) : (
            <span style={{ fontSize: 12, color: "var(--fg3)" }}>No task</span>
          )}
          <span style={{ marginLeft: "auto" }}>
            <StatusPill tone={active ? "active" : "idle"}>{active ? "Active" : agent.idleLabel ?? "Idle"}</StatusPill>
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, color: "var(--fg2)" }}>
          <BranchIcon />
          <span className="ws-mono" style={{ fontSize: 12, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {agent.branch}
          </span>
          {inChat ? <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 500, color: "var(--fg)", whiteSpace: "nowrap" }}>In this work</span> : null}
        </div>
      </button>
      {overlaps.length > 0 ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {overlaps.map(({ claim, kind }) => (
            <ClaimLine key={`${claim.path}-${claim.since}`} path={claim.path} kind={kind} via={claim.viaSubagent} />
          ))}
        </ul>
      ) : null}
      {hasDetails ? (
        <Disclosure label={agentDetailsLabel(extras.length, agent.subagents.length)}>
          {extras.length > 0 ? (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {extras.map(({ claim, kind }) => (
                <ClaimLine key={`${claim.path}-${claim.since}`} path={claim.path} kind={kind} via={claim.viaSubagent} />
              ))}
            </ul>
          ) : null}
          {agent.subagents.length > 0 ? (
            <ul style={{ listStyle: "none", margin: extras.length > 0 ? "8px 0 0" : 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {agent.subagents.map((subagent) => (
                <li key={subagent.name} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 22, fontSize: 12 }}>
                  <span className="ws-mono" style={{ color: "var(--fg)" }}>{subagent.name}</span>
                  <StatusPill tone={subagent.status === "running" ? "active" : "done"}>{subagent.status === "running" ? "Running" : "Done"}</StatusPill>
                  <span style={{ flex: 1, minWidth: 0, color: "var(--fg3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subagent.note}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </Disclosure>
      ) : null}
    </div>
  );
}

function ClaimLine({ path, kind, via }: { path: string; kind: ReturnType<typeof claimBadge>; via?: string }) {
  const { dir, file } = splitPath(path);
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 22, padding: "2px 4px", borderRadius: 8, background: kind === "shared" ? "var(--conf-bg)" : "transparent" }}>
      <span className="ws-mono" style={{ flex: 1, minWidth: 0, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {dir ? <span style={{ color: "var(--fg3)" }}>{dir}</span> : null}
        <span style={{ color: "var(--fg)", fontWeight: 500 }}>{file}</span>
        {via ? <span style={{ color: "var(--fg3)", fontWeight: 400 }}> · via {via}</span> : null}
      </span>
      <Badge kind={kind} />
    </li>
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
  flex: "1 1 auto",
  width: "100%",
  maxHeight: "100%",
  minHeight: 0,
  minWidth: 0,
  overflowY: "auto",
  boxSizing: "border-box",
  padding: "16px 14px 18px",
  background: "var(--bg)",
  borderRight: "1px solid var(--line)",
  display: "flex",
  flexDirection: "column",
  gap: 14,
  color: "var(--fg)",
  fontSize: 14,
  lineHeight: 1.45,
};

const railStyle: CSSProperties = {
  ...columnStyle,
  maxHeight: "none",
  overflow: "visible",
  padding: 0,
  background: "transparent",
  borderRight: 0,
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
const metaStyle: CSSProperties = { fontSize: 12, color: "var(--fg3)", whiteSpace: "nowrap" };
const personSection: CSSProperties = { display: "flex", flexDirection: "column", gap: 6 };
const youTag: CSSProperties = {
  fontSize: 11,
  fontWeight: 500,
  color: "var(--accent)",
  background: "var(--accent-bg)",
  padding: "1px 6px",
  borderRadius: 3,
};
const kickerStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "var(--fg2)",
};
const starterPanel: CSSProperties = {
  background: "var(--panel)",
  border: "1px solid var(--accent-line)",
  borderRadius: 6,
  padding: 12,
  display: "flex",
  flexDirection: "column",
  gap: 12,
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
