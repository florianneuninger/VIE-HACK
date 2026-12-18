"use client";

import { useState } from "react";
import { claimBadge, findAgent, openTaskCount, sharedPaths, statusWord } from "@/src/workspace/derive";
import type { Harness, Project } from "@/src/workspace/types";
import { AgentsColumn } from "./agents";
import { Badge, StatusPill } from "./bits";
import { Disclosure } from "./disclosure";
import { EmptyState } from "./illustrations";

const harnesses: Harness[] = ["Claude Code", "Codex", "Grok Build"];

export function MetaRail(props: {
  project: Project;
  chatAgentId: string | null;
  harness: Harness;
  onHarness: (harness: Harness) => void;
  onStart: () => void;
  unavailable?: Partial<Record<Harness, string>>;
  options?: Harness[];
  starting?: boolean;
  onSelectAgent: (agentId: string) => void;
  onOpenPlan: () => void;
}) {
  const { project, chatAgentId, harness, onHarness, onStart, unavailable, options, starting, onSelectAgent, onOpenPlan } = props;
  const pickable = options && options.length > 0 ? options : harnesses;
  const selected = findAgent(project, chatAgentId ?? undefined);
  const task = selected?.agent.taskId ? project.tasks.find((item) => item.id === selected.agent.taskId) : undefined;
  const counts = openTaskCount(project.tasks);
  const running = project.tasks.filter((item) => item.status === "in_progress");
  const claims = selected?.agent.claims ?? [];
  const shared = sharedPaths(project);
  const you = project.people.find((person) => person.isYou);
  const [startOpen, setStartOpen] = useState(you?.agents.length === 0);

  return (
    <aside id="ws-meta" className="ws-meta" aria-label="Project details">
      <div className="ws-meta-scroll">
        <h2 className="ws-meta-title">Details</h2>

        <section aria-label="Selected agent">
          <h3 style={sectionTitle}>Selected agent</h3>
          {selected ? (
            <dl>
              <div className="ws-kv">
                <dt>Agent</dt>
                <dd>{selected.agent.label}</dd>
              </div>
              <div className="ws-kv">
                <dt>Status</dt>
                <dd>
                  <StatusPill tone={selected.agent.status === "active" ? "active" : "idle"}>
                    {selected.agent.status === "active" ? "Active" : selected.agent.idleLabel ?? "Idle"}
                  </StatusPill>
                </dd>
              </div>
              <div className="ws-kv">
                <dt>Person</dt>
                <dd>{selected.person.isYou ? `${selected.person.name} (you)` : selected.person.name}</dd>
              </div>
              <div className="ws-kv">
                <dt>Task</dt>
                <dd>{task ? `${task.title} · ${statusWord(task.status)}` : "No task assigned"}</dd>
              </div>
            </dl>
          ) : (
            <p style={quiet}>No agent selected.</p>
          )}
          <label htmlFor="ws-meta-agent" style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8, fontSize: 13, fontWeight: 600, color: "var(--fg2)" }}>
            Switch agent
            <select
              id="ws-meta-agent"
              value={chatAgentId ?? ""}
              onChange={(event) => {
                if (event.target.value) onSelectAgent(event.target.value);
              }}
              style={selectStyle}
            >
              {chatAgentId ? null : <option value="">Choose an agent</option>}
              {project.people.flatMap((person) =>
                person.agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {person.short} · {agent.label}
                  </option>
                )),
              )}
            </select>
          </label>
        </section>

        <section aria-label="People">
          <h3 style={sectionTitle}>People</h3>
          <ul style={plainList}>
            {project.people.map((person) => (
              <li key={person.id} className="ws-person-meta" style={personRow}>
                <span style={{ fontWeight: 600 }}>{person.isYou ? `${person.name} (you)` : person.name}</span>
                <span style={{ color: "var(--fg2)" }}>
                  {person.agents.length === 0 ? "No agents" : `${person.agents.length} ${person.agents.length === 1 ? "agent" : "agents"}`}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <Disclosure label={`Current plan · ${counts.open} open`}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <p style={quiet}>
              <strong style={{ color: "var(--fg)" }}>Now. </strong>
              {project.now}
            </p>
            <p style={quiet}>
              <strong style={{ color: "var(--fg)" }}>Next. </strong>
              {project.next}
            </p>
            <p style={quiet}>
              <strong style={{ color: "var(--fg)" }}>In progress. </strong>
              {running.length === 0 ? "None" : running.map((item) => item.title).join(", ")}
            </p>
            <button type="button" onClick={onOpenPlan} style={linkButton}>
              Open plan
            </button>
          </div>
        </Disclosure>

        <Disclosure label={claims.length === 0 ? "Claims · none" : `Claims · ${claims.length}`}>
          {claims.length === 0 ? (
            <EmptyState compact kind="claims" title="No claims" body="This agent is not holding a file. Claims show up here when it takes one." />
          ) : (
            <ul style={plainList}>
              {claims.map((claim) => {
                const kind = claimBadge(claim.path, claim.kind, shared);
                return (
                  <li key={`${claim.path}-${claim.since}`} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28, padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                    <span className="ws-mono" style={{ flex: 1, minWidth: 0, fontSize: 13, overflowWrap: "anywhere" }}>
                      {claim.path}
                    </span>
                    <Badge kind={kind} />
                  </li>
                );
              })}
            </ul>
          )}
        </Disclosure>

        <section aria-label="Start an agent">
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>
            <button type="button" aria-expanded={startOpen} aria-controls="ws-start-agent" onClick={() => setStartOpen((current) => !current)} style={linkButton}>
              {startOpen ? "Hide start agent" : "Start an agent"}
            </button>
          </h3>
          <div id="ws-start-agent" role="region" aria-label="Start an agent" hidden={!startOpen}>
            {you ? (
              <fieldset style={{ border: 0, margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                <legend style={{ padding: 0, fontSize: 13, fontWeight: 600, color: "var(--fg2)" }}>Harness</legend>
                {pickable.map((option) => (
                  <label key={option} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 32, fontSize: 14, opacity: unavailable?.[option] ? 0.55 : 1 }}>
                    <input
                      type="radio"
                      name={`meta-harness-${project.id}`}
                      checked={harness === option}
                      disabled={Boolean(unavailable?.[option])}
                      onChange={() => onHarness(option)}
                    />
                    {option}
                    {unavailable?.[option] ? <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--fg2)" }}>{unavailable[option]}</span> : null}
                  </label>
                ))}
                <button type="button" onClick={onStart} disabled={Boolean(starting) || Boolean(unavailable?.[harness])} style={linkButton}>
                  {starting ? "Starting…" : "Start agent"}
                </button>
                <p style={quiet}>
                  Each agent gets its own branch and worktree. You talk to it here, in the app. <a href="/workspace/setup">Set up harnesses</a>
                </p>
              </fieldset>
            ) : (
              <p style={quiet}>You are not on this project, so you cannot start an agent here.</p>
            )}
          </div>
        </section>

        <Disclosure label="Agent roster">
          <AgentsColumn
            variant="rail"
            project={project}
            chatAgentId={chatAgentId}
            harness={harness}
            onHarness={onHarness}
            onStart={onStart}
            unavailable={unavailable}
            options={options}
            onSelectAgent={onSelectAgent}
          />
        </Disclosure>
      </div>
    </aside>
  );
}

const sectionTitle = { margin: "0 0 4px", fontSize: 14, fontWeight: 700, color: "var(--fg)" } as const;
const quiet = { margin: 0, fontSize: 14, lineHeight: 1.45, color: "var(--fg2)" } as const;
const plainList = { listStyle: "none", margin: 0, padding: 0 } as const;
const personRow = {
  display: "flex",
  justifyContent: "space-between",
  gap: 8,
  minHeight: 32,
  alignItems: "center",
  borderBottom: "1px solid var(--line)",
  fontSize: 14,
} as const;
const selectStyle = {
  height: 32,
  border: "1px solid var(--border-strong)",
  borderRadius: 8,
  background: "var(--panel)",
  color: "var(--fg)",
  fontSize: 14,
  padding: "0 8px",
} as const;
const linkButton = {
  minHeight: 32,
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  background: "var(--panel)",
  color: "var(--fg)",
  padding: "0 12px",
  fontSize: 14,
  fontWeight: 600,
  width: "fit-content",
} as const;
