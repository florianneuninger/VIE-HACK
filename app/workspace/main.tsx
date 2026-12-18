"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ChatThread } from "@/src/control-plane/setup-types";
import type { SettleAction } from "@/src/workspace/actions";
import { diffStat, isRoutineActivity, openQuestions, overlapsForAgent, pendingApprovals, type FileOverlap } from "@/src/workspace/attention";
import { claimBadge, findAgent, sharedPaths, stages, statusWord } from "@/src/workspace/derive";
import type { ActivityRow, Agent, ChatItem, PlanChange, Project, Task, TaskStatus } from "@/src/workspace/types";
import { Avatar, Badge, Mark, primaryButton, quietButton, StatusPill } from "./bits";
import { Disclosure } from "./disclosure";
import { EmptyState } from "./illustrations";

const codeStyle: CSSProperties = {
  fontSize: 12,
  padding: "1px 5px",
  borderRadius: 3,
  background: "var(--panel2)",
  border: "1px solid var(--line2)",
  color: "var(--fg)",
};

const idStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  height: 18,
  boxSizing: "border-box",
  padding: "0 5px",
  fontSize: 12,
  fontWeight: 500,
  color: "var(--fg2)",
  border: "1px solid var(--line)",
  borderRadius: 3,
  background: "var(--panel2)",
  flex: "0 0 auto",
};

function baseName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] || path;
}

function changedLineCount(saved: string, draft: string): number {
  const left = saved.split("\n");
  const right = draft.split("\n");
  const count = Math.max(left.length, right.length);
  let changed = 0;
  for (let index = 0; index < count; index += 1) {
    if ((left[index] ?? "") !== (right[index] ?? "")) changed += 1;
  }
  return changed;
}

function statusColor(status: TaskStatus): string {
  if (status === "done") return "var(--status-done-fg)";
  if (status === "in_progress") return "var(--status-active-fg)";
  return "var(--fg3)";
}

function inlineNodes(text: string, key: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, index) => {
    const id = `${key}-${index}`;
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code key={id} className="ws-mono" style={codeStyle}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return (
        <strong key={id} style={{ color: "var(--fg)", fontWeight: 500 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={id}>{part}</span>;
  });
}

function Markdown({ text, variant }: { text: string; variant: "chat" | "doc" }) {
  const doc = variant === "doc";
  const color = doc ? "var(--fg2)" : "var(--fg)";
  const size = doc ? 14.5 : 13.5;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: doc ? 0 : 8 }}>
      {text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((block, index) => {
        const lines = block.split("\n");
        const key = `${variant}-${index}`;
        const heading = lines.length === 1 ? /^(#{1,2})\s+(.+)$/.exec(lines[0]) : null;
        if (heading && doc) {
          const h1 = heading[1].length === 1;
          return h1 ? (
            <h2 key={key} style={{ margin: "0 0 10px", fontSize: 26, lineHeight: "32px", fontWeight: 500, letterSpacing: "-0.015em", color: "var(--fg)" }}>{inlineNodes(heading[2], key)}</h2>
          ) : (
            <h3 key={key} style={{ margin: "28px 0 10px", paddingBottom: 8, borderBottom: "1px solid var(--line2)", fontSize: 17, lineHeight: "24px", fontWeight: 500, color: "var(--fg)" }}>{inlineNodes(heading[2], key)}</h3>
          );
        }
        const numbered = lines.every((line) => /^\d+\.\s+/.test(line));
        const bullets = doc && lines.every((line) => /^[-*]\s+/.test(line));
        if (numbered || bullets) {
          const List = numbered ? "ol" : "ul";
          return (
            <List key={key} style={{ margin: doc ? "8px 0 14px" : 0, paddingLeft: bullets ? 22 : 20, listStyleType: bullets ? "disc" : "decimal", fontSize: size, lineHeight: bullets ? 1.8 : 1.7, color }}>
              {lines.map((line, lineIndex) => <li key={`${key}-${lineIndex}`}>{inlineNodes(line.replace(numbered ? /^\d+\.\s+/ : /^[-*]\s+/, ""), `${key}-${lineIndex}`)}</li>)}
            </List>
          );
        }
        return (
          <p key={key} style={{ margin: doc ? "0 0 12px" : 0, fontSize: size, lineHeight: 1.55, color }}>
            {lines.map((line, lineIndex) => <span key={`${key}-${lineIndex}`}>{lineIndex > 0 ? <br /> : null}{inlineNodes(line, `${key}-${lineIndex}`)}</span>)}
          </p>
        );
      })}
    </div>
  );
}

function IdChip({ id }: { id: string }) {
  return (
    <span className="ws-mono" style={idStyle}>
      {id}
    </span>
  );
}

function Meta({ meta }: { meta: string }) {
  const parts = meta.split(/(\+\d+|−\d+|-\d+)/g);
  return (
    <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--fg3)", whiteSpace: "nowrap" }}>
      {parts.map((part, index) => {
        if (/^\+\d+$/.test(part)) return <span key={index} style={{ color: "var(--add-fg)" }}>{part}</span>;
        if (/^(−|-)\d+$/.test(part)) return <span key={index} style={{ color: "var(--remove-fg)" }}>{part.replace("-", "−")}</span>;
        return <span key={index}>{part}</span>;
      })}
    </span>
  );
}

function tabStyle(current: boolean): CSSProperties {
  return { display: "inline-flex", alignItems: "center", gap: 7, height: 42, boxSizing: "border-box", padding: current ? "0 6px 0 12px" : "0 12px", marginBottom: -1, border: 0, borderBottom: current ? "2px solid var(--accent)" : "2px solid transparent", background: "transparent", color: current ? "var(--fg)" : "var(--fg2)", fontWeight: current ? 600 : 500, fontSize: 13, whiteSpace: "nowrap", cursor: "pointer" };
}

function CloseTab({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <button type="button" aria-label={`Close ${label}`} onClick={(event) => { event.stopPropagation(); onClose(); }} style={{ width: 20, height: 20, border: 0, borderRadius: 3, background: "transparent", color: "var(--fg3)", padding: 0, cursor: "pointer" }}>
      ×
    </button>
  );
}

function EmptyChat({ title, body }: { title: string; body: string }) {
  return <EmptyState kind="agents" title={title} body={body} />;
}

function ConflictCard({ overlap, onSettle }: { overlap: FileOverlap; onSettle: (action: SettleAction, path: string) => void }) {
  const actions: { action: SettleAction; title: string; help: string }[] = [
    { action: "take", title: "Take claim", help: "This agent keeps the file. The other claim is released. Nothing is edited yet." },
    { action: "leave", title: "Leave claim", help: "This agent's claim is released. The file stays with the other agent." },
    { action: "lock", title: "Strict lock", help: "This agent keeps a strict lock. The other claim is released." },
  ];
  return (
    <section style={{ border: "1px solid var(--conf-line)", background: "var(--conf-bg)", borderRadius: 12, padding: "14px 16px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <StatusPill tone="overlap">Overlap</StatusPill>
        <span style={{ fontSize: 13, color: "var(--fg)" }}>Waiting for a decision. A warning does not block. A strict lock does.</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h3 className="ws-mono" style={{ margin: 0, fontSize: 15, fontWeight: 500, color: "var(--fg)" }}>{overlap.path}</h3>
        <HolderLine holder={overlap.you} />
        {overlap.others.map((holder) => (
          <HolderLine key={holder.agentId} holder={holder} />
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
        {actions.map((item) => (
          <button
            key={item.action}
            type="button"
            onClick={() => onSettle(item.action, overlap.path)}
            style={{
              ...quietButton,
              height: "auto",
              minHeight: 32,
              borderRadius: 8,
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 3,
              textAlign: "left",
              whiteSpace: "normal",
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 700 }}>{item.title}</span>
            <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--fg2)" }}>Consequence</span>
            <span style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 400, color: "var(--fg)" }}>{item.help}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function HolderLine({ holder }: { holder: FileOverlap["you"] }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontSize: 13 }}>
      <Mark harness={holder.harness} size={20} />
      <span style={{ fontWeight: 500 }}>{holder.isYou ? "You" : holder.person} · {holder.label}</span>
      <StatusPill tone={holder.kind === "lock" ? "done" : "idle"}>{holder.kind === "lock" ? "Strict lock" : "Warning"}</StatusPill>
      <span style={{ color: "var(--fg2)" }}>since {holder.since} · {holder.branch}</span>
    </span>
  );
}

function WorkStrip({ project, agent }: { project: Project; agent: Agent }) {
  const task = project.tasks.find((item) => item.id === agent.taskId);
  const shared = sharedPaths(project);
  const ranked = agent.claims.map((claim) => ({ claim, kind: claimBadge(claim.path, claim.kind, shared) }));
  const overlap = ranked.filter((item) => item.kind === "shared");
  const rest = ranked.filter((item) => item.kind !== "shared");
  const taskTone = task?.status === "done" ? "done" : task?.status === "in_progress" ? "active" : "idle";
  const claimsLabel = `Claims details · ${rest.length} ${rest.length === 1 ? "claim" : "claims"}`;
  return (
    <section aria-label="Current task and files" style={{ border: "1px solid var(--line)", borderRadius: 12, background: "var(--panel)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 14px" }}>
        {task ? (
          <>
            <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--fg3)" }}>Task</span>
            <IdChip id={task.id} />
            <span style={{ fontSize: 14, fontWeight: 500 }}>{task.title}</span>
            <StatusPill tone={taskTone}>{statusWord(task.status)}</StatusPill>
          </>
        ) : (
          <span style={{ fontSize: 13, color: "var(--fg2)" }}>No task</span>
        )}
        <span className="ws-mono" style={{ marginLeft: task ? "auto" : undefined, display: "inline-flex", alignItems: "center", gap: 5, color: "var(--fg2)", fontSize: 12 }}>
          {agent.branch}
        </span>
      </div>
      {agent.claims.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 14px 12px", borderTop: "1px solid var(--line2)" }}>
          {overlap.map(({ claim, kind }) => (
            <ClaimChip key={`${claim.path}-${claim.since}`} path={claim.path} kind={kind} via={claim.viaSubagent} />
          ))}
          {rest.length > 0 ? (
            <Disclosure label={claimsLabel}>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {rest.map(({ claim, kind }) => (
                  <ClaimChip key={`${claim.path}-${claim.since}`} path={claim.path} kind={kind} via={claim.viaSubagent} />
                ))}
              </div>
            </Disclosure>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ClaimChip({ path, kind, via }: { path: string; kind: ReturnType<typeof claimBadge>; via?: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 28, boxSizing: "border-box", maxWidth: "100%", fontSize: 14 }}>
      <span className="ws-mono" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis" }}>{path}</span>
      <Badge kind={kind} />
      {via ? <span style={{ fontSize: 12, color: "var(--fg3)" }}>via {via}</span> : null}
    </span>
  );
}

function PlanChangeCard({ change, index, onApplyPlan, onDiscardPlan }: { change: PlanChange; index: number; onApplyPlan: (index: number) => void; onDiscardPlan: (index: number) => void }) {
  const heading = change.summary.startsWith("Plan change") ? change.summary : `Plan change · ${change.summary || "1 task becomes 2"}`;
  const rows = [
    ...change.removed.map((task) => ({ sign: "−" as const, task, struck: true })),
    ...change.added.map((task) => ({ sign: "+" as const, task, struck: false })),
  ];
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel)", boxShadow: "none", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", background: "var(--panel2)", fontSize: 12, fontWeight: 500 }}>
        <span>{heading}</span>
        <span style={{ marginLeft: "auto", fontWeight: 500, color: "var(--fg3)" }}>{change.applied ? "Applied" : "Not applied yet"}</span>
      </div>
      {rows.map((row) => (
        <div key={`${row.sign}-${row.task.id}-${row.task.title}`} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 12px", borderTop: "1px solid var(--line2)", fontSize: 12.5, background: row.struck ? "var(--panel2)" : "transparent" }}>
          <span style={{ width: 10, fontWeight: 500, color: row.sign === "−" ? "var(--conf)" : "var(--ok-fg)" }}>{row.sign}</span>
          <IdChip id={row.task.id} />
          <span style={{ color: row.struck ? "var(--fg3)" : "var(--fg)", fontWeight: 500, textDecoration: row.struck ? "line-through" : "none" }}>{row.task.title}</span>
          {row.task.needs.length > 0 ? (
            <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap", fontSize: 11.5, color: "var(--fg3)" }}>
              needs
              {row.task.needs.map((need) => <IdChip key={need} id={need} />)}
            </span>
          ) : null}
        </div>
      ))}
      {change.note ? <div style={{ padding: "9px 12px", borderTop: "1px solid var(--line2)", fontSize: 12, lineHeight: 1.5, color: "var(--fg2)" }}>{change.note}</div> : null}
      {change.applied ? null : (
        <div style={{ display: "flex", gap: 8, padding: "0 12px 12px" }}>
          <button type="button" style={primaryButton} onClick={() => onApplyPlan(index)}>Apply to plan</button>
          <button type="button" style={quietButton} onClick={() => onDiscardPlan(index)}>Discard</button>
        </div>
      )}
    </div>
  );
}

function visibleBlocks(item: ChatItem) {
  if (item.type !== "agent") return [];
  return item.blocks.filter((block) => {
    if (block.kind === "conflict") return false;
    if (block.kind === "planChange" && !block.change.applied) return false;
    return true;
  });
}

function ActivityRows({ rows }: { rows: ActivityRow[] }) {
  const [openDiff, setOpenDiff] = useState<string | null>(null);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {rows.map((row, rowIndex) => {
        const stat = diffStat(row.meta);
        const key = `${row.icon}-${row.text}-${rowIndex}`;
        const open = openDiff === key;
        return (
          <div key={key} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 0", borderTop: rowIndex === 0 ? 0 : "1px solid var(--line)", fontSize: 14, color: "var(--fg)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="ws-mono" style={{ minWidth: 72, flex: "0 0 auto", fontSize: 13, fontWeight: 600, color: "var(--fg2)" }}>{row.icon}</span>
              <span style={{ minWidth: 0 }}>{row.text}</span>
              {stat ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`${key}-diff`}
                  onClick={() => setOpenDiff(open ? null : key)}
                  style={{ ...quietButton, marginLeft: "auto", height: 32, padding: "0 10px", fontSize: 13 }}
                >
                  {open ? "Hide changes" : `Changes +${stat.added} −${stat.removed}`}
                </button>
              ) : (
                <Meta meta={row.meta} />
              )}
            </div>
            {open && stat ? (
              <p id={`${key}-diff`} style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: "var(--fg2)" }}>
                Recorded line changes +{stat.added} −{stat.removed}.
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function ActivityList({ rows }: { rows: ActivityRow[] }) {
  const routine = rows.filter((row) => isRoutineActivity(row.icon));
  const notable = rows.filter((row) => !isRoutineActivity(row.icon));
  return (
    <div aria-label="Agent activity" style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel2)", padding: "4px 12px 8px" }}>
      {notable.length > 0 ? <ActivityRows rows={notable} /> : null}
      {routine.length > 0 ? (
        <Disclosure label={`Routine terminal lines · ${routine.length}`}>
          <ActivityRows rows={routine} />
        </Disclosure>
      ) : null}
    </div>
  );
}

function ChatEntry({ item, index, project, onApplyPlan, onDiscardPlan }: { item: ChatItem; index: number; project: Project; onApplyPlan: (index: number) => void; onDiscardPlan: (index: number) => void }) {
  if (item.type === "system") {
    const text = item.text.includes(item.at) ? item.text : `${item.text} · ${item.at}`;
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--fg3)" }}>
        <span style={{ flex: 1, height: 1, background: "var(--line2)" }} />
        <span>{text}</span>
        <span style={{ flex: 1, height: 1, background: "var(--line2)" }} />
      </div>
    );
  }
  if (item.type === "user") {
    const attached = item.attachedTaskId ? project.tasks.find((task) => task.id === item.attachedTaskId) : undefined;
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
        <span style={{ fontSize: 11.5, color: "var(--fg3)" }}>You · {item.at}</span>
        <div style={{ maxWidth: "80%", boxSizing: "border-box", background: "var(--panel2)", border: "1px solid var(--line2)", borderRadius: 6, padding: "9px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          {attached ? (
            <span style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, minHeight: 24, padding: "2px 6px", border: "1px solid var(--accent-line)", borderRadius: 4, background: "var(--accent-bg)", fontSize: 12 }}>
              <IdChip id={attached.id} />
              <span style={{ fontWeight: 500 }}>{attached.title}</span>
            </span>
          ) : null}
          <Markdown text={item.text} variant="chat" />
        </div>
      </div>
    );
  }
  const blocks = visibleBlocks(item);
  if (blocks.length === 0) return null;
  const found = findAgent(project, item.agentId);
  return (
    <div style={{ display: "flex", gap: 10 }}>
      {found ? <Mark harness={found.agent.harness} size={24} /> : <span style={{ width: 24, flex: "0 0 auto" }} />}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 7 }}>
        <div style={{ fontSize: 13, lineHeight: "24px" }}>
          <span style={{ fontWeight: 500 }}>{found?.agent.label ?? item.agentId}</span>
          <span style={{ color: "var(--fg3)" }}> · {item.at}</span>
        </div>
        {blocks.map((block, blockIndex) => {
          if (block.kind === "text") return <Markdown key={blockIndex} text={block.markdown} variant="chat" />;
          if (block.kind === "planChange") {
            return <PlanChangeCard key={blockIndex} change={block.change} index={index} onApplyPlan={onApplyPlan} onDiscardPlan={onDiscardPlan} />;
          }
          if (block.kind !== "activity") return null;
          return <ActivityList key={blockIndex} rows={block.rows} />;
        })}
      </div>
    </div>
  );
}

export interface AgentChatProps {
  thread: ChatThread | null;
  notice: string | null;
  running: boolean;
  agent: Agent;
}

/** The real conversation with one of your own agents. It runs in the background, in its worktree. */
function AgentChatView({ chat }: { chat: AgentChatProps }) {
  const { thread, notice, running, agent } = chat;
  const end = useRef<HTMLDivElement | null>(null);
  const count = thread?.items.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, running]);
  const items = thread?.items ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-label={`Conversation with ${agent.label}`} aria-live="polite">
      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Conversation</h3>
      {notice ? (
        <div role="status" style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--panel2)", fontSize: 13, color: "var(--fg2)" }}>{notice}</div>
      ) : null}
      {items.length === 0 && !running ? (
        <EmptyState kind="chat" title={`Tell ${agent.label} what to do`} body={`Tell ${agent.label} what to do. It works in its own branch and claims files on the board.`} />
      ) : null}
      {items.map((item) => {
        const at = formatChatTime(item.at);
        if (item.role === "user") {
          return (
            <div key={item.id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
              <span style={{ fontSize: 11.5, color: "var(--fg3)" }}>You · {at}</span>
              <div style={{ maxWidth: "80%", boxSizing: "border-box", background: "var(--panel2)", border: "1px solid var(--line2)", borderRadius: 6, padding: "9px 12px" }}>
                <Markdown text={item.text} variant="chat" />
              </div>
            </div>
          );
        }
        if (item.role === "tool") {
          return (
            <div key={item.id} className="ws-mono" style={{ display: "flex", gap: 8, paddingLeft: 34, fontSize: 12, lineHeight: 1.4, color: "var(--fg3)", overflowWrap: "anywhere" }}>
              <span aria-hidden="true">›</span>
              <span>{item.text}</span>
            </div>
          );
        }
        if (item.role === "error") {
          return (
            <div key={item.id} role="alert" style={{ marginLeft: 34, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--status-warn-line, var(--border-strong))", background: "var(--status-warn-bg, var(--panel2))", color: "var(--status-warn-fg, var(--fg))", fontSize: 13 }}>
              {item.text}
            </div>
          );
        }
        return (
          <div key={item.id} style={{ display: "flex", gap: 10 }}>
            <Mark harness={agent.harness} size={24} />
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 7 }}>
              <div style={{ fontSize: 13, lineHeight: "24px" }}>
                <span style={{ fontWeight: 500 }}>{agent.label}</span>
                <span style={{ color: "var(--fg3)" }}> · {at}</span>
              </div>
              <Markdown text={item.text} variant="chat" />
            </div>
          </div>
        );
      })}
      {running ? (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--fg2)" }}>
          <Mark harness={agent.harness} size={24} />
          <span>{agent.label} is working…</span>
        </div>
      ) : null}
      <div ref={end} />
    </div>
  );
}

function formatChatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ChatBar({ project, chatAgentId, draft, attachedTaskId, onDraft, onSend, onChatAgent, busy }: { project: Project; chatAgentId: string | null; draft: string; attachedTaskId: string | null; onDraft: (text: string) => void; onSend: () => void; onChatAgent: (agentId: string) => void; busy?: boolean }) {
  const you = project.people.find((person) => person.isYou);
  const options = [...(you?.agents ?? [])];
  const current = findAgent(project, chatAgentId ?? undefined);
  if (current && !options.some((agent) => agent.id === current.agent.id)) options.unshift(current.agent);
  const label = current?.agent.label;
  const attached = attachedTaskId ? project.tasks.find((task) => task.id === attachedTaskId) : undefined;
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 16, background: "var(--panel)", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
      {attached ? (
        <span style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, minHeight: 24, padding: "2px 6px", border: "1px solid var(--accent-line)", borderRadius: 4, background: "var(--accent-bg)", fontSize: 12 }}>
          <IdChip id={attached.id} />
          <span style={{ fontWeight: 500 }}>{attached.title}</span>
        </span>
      ) : null}
      <textarea
        aria-label={label ? `Message ${label}` : "Message"}
        placeholder={label ? `Message ${label}. Ask it about its work, or to change a task.` : "Message. Ask it about its work, or to change a task."}
        value={draft}
        rows={2}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!busy) onSend();
          }
        }}
        style={{ width: "100%", boxSizing: "border-box", border: 0, resize: "none", background: "transparent", fontSize: 13.5, lineHeight: 1.5, color: "var(--fg)", padding: 0 }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {current ? (
          <span className="ws-mono" style={{ fontSize: 12, color: "var(--fg3)" }}>
            Branch {current.agent.branch}
          </span>
        ) : null}
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}>
          <label htmlFor="ws-chat-agent" style={{ fontSize: 12, color: "var(--fg3)" }}>To</label>
          <select id="ws-chat-agent" value={chatAgentId ?? ""} onChange={(event) => onChatAgent(event.target.value)} style={{ height: 32, border: "1px solid var(--border-strong)", borderRadius: 999, background: "var(--panel)", color: "var(--fg)", fontSize: 13, padding: "0 10px" }}>
            {chatAgentId ? null : <option value="">Choose an agent</option>}
            {options.map((agent) => (
              <option key={agent.id} value={agent.id}>{agent.label}</option>
            ))}
          </select>
        </span>
        <button type="button" aria-label="Send" onClick={onSend} disabled={busy} style={{ ...primaryButton, opacity: busy ? 0.55 : 1 }}>
          {busy ? "Working…" : "Send"}
        </button>
      </div>
    </div>
  );
}

function DocView({ project, docPath, docMode, docDraft, docDirty, onDocMode, onDocDraft, onSaveDoc, onDiscardDoc }: { project: Project; docPath: string | null; docMode: "preview" | "edit"; docDraft: string; docDirty: boolean; onDocMode: (mode: "preview" | "edit") => void; onDocDraft: (text: string) => void; onSaveDoc: () => void; onDiscardDoc: () => void }) {
  const doc = project.docs.find((item) => item.path === docPath);
  const path = doc?.path ?? docPath ?? "Document";
  const name = baseName(path);
  const changed = doc ? changedLineCount(doc.body, docDraft) : changedLineCount("", docDraft);
  const lines = docDraft.length === 0 ? [""] : docDraft.split("\n");
  const editorLines = Math.max(lines.length, 16);
  const linePx = 24;
  const editorPadTop = 14;
  const editorPadBottom = 18;
  const editorHeight = editorLines * linePx + editorPadTop + editorPadBottom;
  const modeStyle = (pressed: boolean): CSSProperties => ({ height: 26, boxSizing: "border-box", padding: "0 10px", borderRadius: 4, border: pressed ? "1px solid var(--line)" : "1px solid transparent", background: pressed ? "var(--panel)" : "transparent", color: pressed ? "var(--fg)" : "var(--fg2)", fontWeight: pressed ? 600 : 500, fontSize: 12.5, boxShadow: "none", cursor: "pointer" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>{name}</h3>
          <span className="ws-mono" style={{ fontSize: 12, color: "var(--fg3)" }}>{project.name} / {path}</span>
        </div>
        <div style={{ display: "inline-flex", gap: 2, padding: 2, border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel2)" }}>
          <button type="button" aria-pressed={docMode === "preview"} onClick={() => onDocMode("preview")} style={modeStyle(docMode === "preview")}>Preview</button>
          <button type="button" aria-pressed={docMode === "edit"} onClick={() => onDocMode("edit")} style={modeStyle(docMode === "edit")}>Edit</button>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {docDirty ? (
            <>
              <span style={{ fontSize: 12, color: "var(--fg3)" }}>{changed} unsaved changes</span>
              <button type="button" style={quietButton} onClick={onDiscardDoc}>Discard</button>
              <button type="button" style={primaryButton} onClick={onSaveDoc}>
                Save <span style={{ fontWeight: 500, opacity: 0.65, marginLeft: 2 }}>⌘S</span>
              </button>
            </>
          ) : (
            <span style={{ fontSize: 12, color: "var(--fg3)" }}>
              {doc ? `Saved by ${doc.updatedBy} at ${doc.updatedAt}` : "Not saved yet"}
            </span>
          )}
        </div>
      </div>
      {docMode === "preview" ? (
        <article style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "none", maxWidth: 680, padding: "28px 36px 36px" }}>
          <Markdown text={docDraft} variant="doc" />
        </article>
      ) : (
        <div className="ws-mono" style={{ display: "flex", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "none", overflow: "hidden" }}>
          <div aria-hidden style={{ flex: "0 0 52px", boxSizing: "border-box", height: editorHeight, padding: `${editorPadTop}px 12px ${editorPadBottom}px 0`, textAlign: "right", color: "var(--fg3)", fontSize: 12, lineHeight: `${linePx}px` }}>
            {Array.from({ length: editorLines }, (_, index) => <div key={index}>{index + 1}</div>)}
          </div>
          <textarea
            className="ws-mono"
            aria-label={`${name} source`}
            value={docDraft}
            spellCheck={false}
            rows={editorLines}
            onChange={(event) => onDocDraft(event.target.value)}
            onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "s") { event.preventDefault(); onSaveDoc(); } }}
            style={{ flex: 1, minWidth: 0, boxSizing: "border-box", height: editorHeight, border: 0, resize: "none", background: "transparent", color: "var(--fg)", fontSize: 13, lineHeight: `${linePx}px`, padding: `${editorPadTop}px 20px ${editorPadBottom}px 14px`, whiteSpace: "pre", overflowX: "auto", overflowY: "hidden" }}
          />
        </div>
      )}
    </div>
  );
}

function TaskCard({ project, task, selected, onSelectTask }: { project: Project; task: Task; selected: boolean; onSelectTask: (taskId: string) => void }) {
  const owner = findAgent(project, task.ownerAgentId);
  return (
    <button
      type="button"
      onClick={() => onSelectTask(task.id)}
      aria-pressed={selected}
      style={{
        width: "100%",
        boxSizing: "border-box",
        padding: "8px 9px",
        border: selected ? "1px solid var(--accent)" : "1px solid var(--line)",
        borderRadius: 6,
        background: selected ? "var(--accent-bg)" : task.status === "done" ? "var(--panel2)" : "var(--panel)",
        boxShadow: "none",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        textAlign: "left",
        cursor: "pointer",
        color: "var(--fg)",
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, boxSizing: "border-box", background: task.status === "waiting" ? "transparent" : statusColor(task.status), border: task.status === "waiting" ? "1.5px solid var(--fg3)" : 0, flex: "0 0 auto" }} />
        <span className="ws-mono" style={{ fontSize: 11, fontWeight: 500, color: "var(--fg3)" }}>{task.id}</span>
        <span style={{ fontSize: 11, fontWeight: 500, color: statusColor(task.status) }}>{statusWord(task.status)}</span>
        {owner ? (
          <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4 }}>
            <Avatar initials={owner.person.initials} avatar={owner.person.avatar} size={16} />
            <Mark harness={owner.agent.harness} size={16} />
          </span>
        ) : (
          <span aria-hidden style={{ marginLeft: "auto", width: 16, height: 16, borderRadius: 99, border: "1.5px dashed var(--dash)", boxSizing: "border-box" }} />
        )}
      </span>
      <span style={{ fontSize: 12.5, fontWeight: 500, lineHeight: "16px", color: task.status === "done" ? "var(--fg2)" : "var(--fg)" }}>{task.title}</span>
    </button>
  );
}

export function GraphView({ project, selectedTaskId, onSelectTask }: { project: Project; selectedTaskId: string | null; onSelectTask: (taskId: string) => void }) {
  const columns = stages(project.tasks);
  const selected = project.tasks.find((task) => task.id === selectedTaskId) ?? null;
  const stage = selected ? columns.find((item) => item.tasks.some((task) => task.id === selected.id)) : undefined;
  const needs = selected ? selected.needs.map((id) => project.tasks.find((task) => task.id === id) ?? { id, title: id, status: "waiting" as const, needs: [] }) : [];
  const unblocks = selected ? project.tasks.filter((task) => task.needs.includes(selected.id)) : [];
  const legend = [
    { label: "Done", color: "var(--ok)" },
    { label: "In progress", color: "var(--accent)" },
    { label: "Waiting", color: "var(--fg3)" },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 14, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>Plan graph</h3>
          <span style={{ fontSize: 12.5, color: "var(--fg2)" }}>Stages run left to right. Tasks in the same stage can run at the same time.</span>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 12, fontSize: 12, color: "var(--fg2)" }}>
          {legend.map((item) => (
            <span key={item.label} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: item.label === "Waiting" ? "transparent" : item.color, border: item.label === "Waiting" ? "1.5px solid var(--fg3)" : 0, boxSizing: "border-box" }} />
              {item.label}
            </span>
          ))}
        </div>
      </div>
      <div style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel2)", padding: 16, overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 18, alignItems: "flex-start", minWidth: "min-content" }}>
          {columns.map((column) => (
            <div key={column.index} style={{ width: 168, flex: "0 0 auto", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ minHeight: 32, fontSize: 11, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--fg3)" }}>{column.label}</div>
              {column.tasks.map((task) => (
                <TaskCard key={task.id} project={project} task={task} selected={task.id === selectedTaskId} onSelectTask={onSelectTask} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {selected && stage ? (
        <section aria-label={`${selected.id} details`} style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "none", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <IdChip id={selected.id} />
            <span style={{ fontSize: 15, fontWeight: 500 }}>{selected.title}</span>
            <span style={{ fontSize: 12, color: "var(--fg3)" }}>{stage.label}</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: statusColor(selected.status) }}>{statusWord(selected.status)}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
            <TaskList title="Needs" project={project} tasks={needs} />
            <TaskList title="Unblocks" project={project} tasks={unblocks} />
          </div>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "var(--fg3)" }}>Runs beside the other tasks in its stage once its needs are done.</p>
        </section>
      ) : null}
    </div>
  );
}

function TaskList({ title, project, tasks }: { title: string; project: Project; tasks: Task[] }) {
  return (
    <div>
      <div style={{ marginBottom: 4, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--fg3)" }}>{title}</div>
      {tasks.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--fg3)" }}>None</div> : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {tasks.map((task) => {
            const owner = findAgent(project, task.ownerAgentId);
            return (
              <li key={task.id} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28, fontSize: 12.5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 99, background: task.status === "waiting" ? "transparent" : statusColor(task.status), border: task.status === "waiting" ? "1.5px solid var(--fg3)" : 0, boxSizing: "border-box", flex: "0 0 auto" }} />
                <IdChip id={task.id} />
                <span style={{ minWidth: 0 }}>{task.title}</span>
                <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, color: "var(--fg2)", whiteSpace: "nowrap" }}>
                  {owner ? (
                    <>
                      <Avatar initials={owner.person.initials} avatar={owner.person.avatar} size={18} />
                      <span style={{ fontWeight: 500 }}>{owner.person.short} · {owner.agent.label}</span>
                    </>
                  ) : "Unassigned"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ProjectStatusLine({ project, agent }: { project: Project; agent?: Agent }) {
  const task = agent?.taskId ? project.tasks.find((item) => item.id === agent.taskId) : undefined;
  const active = agent?.status === "active";
  const summary = agent
    ? `${agent.label} is ${active ? "active" : "idle"}${task ? ` on ${task.title}` : ", with no task assigned"}.`
    : "No agent selected.";
  return (
    <section aria-label="Project status" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ margin: 0, fontSize: 18, lineHeight: 1.4, fontWeight: 700, color: "var(--fg)" }}>{summary}</p>
      <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 14 }}>
        {agent ? <StatusPill tone={active ? "active" : "idle"}>{active ? "Active" : agent.idleLabel ?? "Idle"}</StatusPill> : null}
        <span>
          <span style={{ fontWeight: 700 }}>Now. </span>
          {project.now}
        </span>
      </p>
      <Disclosure label="Next and technical details">
        <p style={{ margin: "0 0 8px", fontSize: 14, lineHeight: 1.45 }}>
          <span style={{ fontWeight: 700 }}>Next. </span>
          {project.next}
        </p>
        {agent ? (
          <p className="ws-mono" style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: "var(--fg2)" }}>
            Branch {agent.branch}
            {task ? ` · ${task.id}` : ""}
          </p>
        ) : (
          <p style={{ margin: 0, fontSize: 14, color: "var(--fg2)" }}>Pick an agent in the chat bar or in Details.</p>
        )}
      </Disclosure>
    </section>
  );
}

function AttentionPanel({ project, chatAgentId, onSettle, onApplyPlan, onDiscardPlan }: { project: Project; chatAgentId: string | null; onSettle: (action: SettleAction, path: string) => void; onApplyPlan: (index: number) => void; onDiscardPlan: (index: number) => void }) {
  const overlaps = overlapsForAgent(project, chatAgentId);
  const questions = openQuestions(project);
  const approvals = pendingApprovals(project);
  if (overlaps.length === 0 && questions.length === 0 && approvals.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {questions.length > 0 || overlaps.length > 0 ? (
        <div role="alert" aria-live="assertive" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {questions.map((question) => (
            <section key={question.id} style={{ border: "1px solid var(--conf-line)", background: "var(--conf-bg)", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <StatusPill tone="overlap">Question</StatusPill>
                <span style={{ fontWeight: 500 }}>{question.agentLabel}</span>
                <span style={{ color: "var(--fg2)" }}>{question.at}</span>
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{question.text}</p>
            </section>
          ))}
          {overlaps.map((overlap) => (
            <ConflictCard key={overlap.path} overlap={overlap} onSettle={onSettle} />
          ))}
        </div>
      ) : null}
      {approvals.length > 0 ? (
        <div role="status" aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {approvals.map((approval) => {
            const message = project.chat[approval.chatIndex];
            if (!message || message.type !== "agent") return null;
            const block = message.blocks.find((item) => item.kind === "planChange" && !item.change.applied);
            if (!block || block.kind !== "planChange") return null;
            return (
              <div key={approval.id}>
                <StatusPill tone="idle">Approval</StatusPill>
                <div style={{ marginTop: 8 }}>
                  <PlanChangeCard change={block.change} index={approval.chatIndex} onApplyPlan={onApplyPlan} onDiscardPlan={onDiscardPlan} />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function MainColumn(props: {
  project: import("@/src/workspace/types").Project; chatAgentId: string | null; onChatAgent: (agentId: string) => void;
  tab: "chat" | "graph" | "doc"; docPath: string | null; docMode: "preview" | "edit";
  onOpenDoc: (path: string) => void; onOpenGraph: () => void; onOpenChat: () => void; onCloseTab: () => void;
  onDocMode: (mode: "preview" | "edit") => void; docDraft: string; docDirty: boolean; onDocDraft: (text: string) => void;
  onSaveDoc: () => void; onDiscardDoc: () => void; draft: string; onDraft: (text: string) => void; onSend: () => void;
  attachedTaskId: string | null; onApplyPlan: (index: number) => void; onDiscardPlan: (index: number) => void;
  settledNote: string | null; onSettle: (action: SettleAction, path: string) => void;
  selectedTaskId: string | null; onSelectTask: (taskId: string) => void;
  showTabs?: boolean;
  showChatbar?: boolean;
  /** Set when the selected agent is yours: its real conversation. */
  agentChat?: AgentChatProps;
}) {
  const { project, chatAgentId, tab, docPath, docDirty } = props;
  const showTabs = props.showTabs !== false;
  const showChatbar = props.showChatbar !== false;
  const [docsOpen, setDocsOpen] = useState(false);
  const chat = findAgent(project, chatAgentId ?? undefined);
  const you = project.people.find((person) => person.isYou);
  const anyAgents = project.people.some((person) => person.agents.length > 0);
  const docName = docPath ? baseName(docPath) : "Document";
  const overlaps = overlapsForAgent(project, chatAgentId);
  const questions = openQuestions(project);

  useEffect(() => {
    if (!docsOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setDocsOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [docsOpen]);

  let body: ReactNode;
  if (tab === "doc") {
    body = (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div aria-label="Project files" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {project.docs.map((doc) => (
            <button key={doc.path} type="button" aria-pressed={doc.path === docPath} onClick={() => props.onOpenDoc(doc.path)} style={{ ...quietButton, background: doc.path === docPath ? "var(--accent-bg)" : "var(--panel)", color: doc.path === docPath ? "var(--accent)" : "var(--fg)" }}>
              {doc.path}
            </button>
          ))}
        </div>
        <DocView project={project} docPath={docPath} docMode={props.docMode} docDraft={props.docDraft} docDirty={docDirty} onDocMode={props.onDocMode} onDocDraft={props.onDocDraft} onSaveDoc={props.onSaveDoc} onDiscardDoc={props.onDiscardDoc} />
      </div>
    );
  } else if (tab === "graph") {
    body = <GraphView project={project} selectedTaskId={props.selectedTaskId} onSelectTask={props.onSelectTask} />;
  } else if (!chatAgentId && !anyAgents) {
    body = <EmptyChat title={`No agents on ${project.name}`} body="Start an agent from Details, then tell it what to do right here." />;
  } else if (!chatAgentId && (you?.agents.length ?? 0) === 0) {
    body = <EmptyChat title={`You have no agent on ${project.name}`} body="Start one from Details, then take a task from Plan & Claims. Other people's agents can still be selected." />;
  } else {
    body = (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label={chat ? `Work for ${chat.agent.label}` : "Work"}>
        {overlaps.length === 0 && props.settledNote ? (
          <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 8, background: "var(--status-active-bg)", border: "1px solid var(--line)", fontSize: 14, color: "var(--status-active-fg)" }}>
            {props.settledNote}
          </div>
        ) : null}
        {overlaps.length === 0 && questions.length === 0 && anyAgents ? (
          <EmptyState kind="clear" title="All clear" body="No open overlap for the selected agent. When a file is shared, Take claim, Leave claim, and Strict lock stay on this page." />
        ) : null}
        {chat ? <WorkStrip project={project} agent={chat.agent} /> : null}
        {props.agentChat ? (
          <AgentChatView chat={props.agentChat} />
        ) : project.chat.length === 0 ? (
          <EmptyState kind="chat" title="No messages yet" body="Write to the selected agent in the chat bar. A message to someone else's agent waits on the board until it reads it." />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }} aria-label="Conversation">
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Conversation</h3>
            {project.chat.map((item, index) => (
              <ChatEntry key={index} item={item} index={index} project={project} onApplyPlan={props.onApplyPlan} onDiscardPlan={props.onDiscardPlan} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="ws-sans ws-main ws-pane" aria-label="Work" style={{ flex: "1 1 auto", width: "100%", minWidth: 0, minHeight: 0, maxHeight: "100%", background: "var(--panel)", display: "flex", flexDirection: "column", overflow: "hidden", color: "var(--fg)", fontSize: 14, lineHeight: 1.5 }}>
      <style>{`
        .ws-main button, .ws-main textarea, .ws-main select { font: inherit; }
        .ws-main button:focus-visible, .ws-main textarea:focus-visible, .ws-main select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      `}</style>
      {showTabs ? <div style={{ display: "flex", alignItems: "flex-end", flexWrap: "wrap", gap: 2, borderBottom: "1px solid var(--line)", padding: "0 20px", flex: "0 0 auto", position: "relative", zIndex: 6 }}>
        <button type="button" aria-current={tab === "chat" ? "page" : undefined} onClick={props.onOpenChat} style={tabStyle(tab === "chat")}>
          {chat ? (
            <>
              Work
              <span style={{ fontWeight: 500, color: "var(--fg3)" }}>· {chat.agent.label}</span>
            </>
          ) : "Work"}
        </button>
        {tab === "graph" ? (
          <span aria-current="page" style={tabStyle(true)}>
            <button type="button" onClick={props.onOpenGraph} style={{ border: 0, background: "transparent", color: "inherit", font: "inherit", fontWeight: "inherit", padding: 0, cursor: "pointer" }}>Plan graph</button>
            <CloseTab label="Plan graph" onClose={props.onCloseTab} />
          </span>
        ) : null}
        {tab === "doc" ? (
          <span aria-current="page" style={tabStyle(true)}>
            <button type="button" onClick={() => { if (docPath) props.onOpenDoc(docPath); }} style={{ border: 0, background: "transparent", color: "inherit", font: "inherit", fontWeight: "inherit", padding: 0, cursor: "pointer", fontSize: 13 }}>{docName}</button>
            {docDirty ? <span style={{ fontSize: 12, fontWeight: 500, color: "var(--fg)" }}>Unsaved</span> : null}
            <CloseTab label={docName} onClose={props.onCloseTab} />
          </span>
        ) : null}
        <div style={{ marginLeft: "auto", alignSelf: "center", position: "relative", padding: "8px 0 8px 12px" }}>
          <button type="button" aria-expanded={docsOpen} aria-haspopup="true" onClick={() => setDocsOpen((current) => !current)} style={{ ...quietButton, height: 28, padding: "0 12px", fontSize: 13 }}>
            Project files · {project.docs.length}
          </button>
          {docsOpen ? (
            <div role="region" aria-label="Project files" style={{ position: "absolute", right: 0, top: "100%", zIndex: 5, minWidth: 220, padding: 8, border: "1px solid var(--line)", borderRadius: 12, background: "var(--panel)", display: "flex", flexDirection: "column", gap: 4 }}>
              {project.docs.map((doc) => (
                <button key={doc.path} type="button" onClick={() => { props.onOpenDoc(doc.path); setDocsOpen(false); }} style={{ ...quietButton, width: "100%", justifyContent: "flex-start", border: "1px solid transparent", background: "transparent" }}>
                  {doc.path}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div> : null}
      <div className="ws-main-scroll" style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "16px var(--ws-gutter, 24px) 24px", display: "flex", flexDirection: "column", gap: 16 }}>
        <ProjectStatusLine project={project} agent={chat?.agent} />
        <AttentionPanel project={project} chatAgentId={chatAgentId} onSettle={props.onSettle} onApplyPlan={props.onApplyPlan} onDiscardPlan={props.onDiscardPlan} />
        {body}
      </div>
      {tab === "chat" && showChatbar ? (
        <div className="ws-chatbar">
          <ChatBar project={project} chatAgentId={chatAgentId} draft={props.draft} attachedTaskId={props.attachedTaskId} onDraft={props.onDraft} onSend={props.onSend} onChatAgent={props.onChatAgent} />
        </div>
      ) : null}
    </section>
  );
}
