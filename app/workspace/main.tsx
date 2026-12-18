"use client";

import type { CSSProperties, ReactNode } from "react";
import { Badge, Mark, Avatar, primaryButton, quietButton } from "./bits";
import { claimBadge, findAgent, sharedPaths, stages, statusWord } from "@/src/workspace/derive";
import type { Agent, ChatItem, PlanChange, Project, Task, TaskStatus } from "@/src/workspace/types";

type Conflict = {
  path: string;
  youSince: string;
  otherName: string;
  otherHarness: string;
  otherSince: string;
};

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
  fontSize: 10.5,
  fontWeight: 600,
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
  if (status === "done") return "var(--ok)";
  if (status === "in_progress") return "var(--accent)";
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
        <strong key={id} style={{ color: "var(--fg)", fontWeight: 600 }}>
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
            <h2 key={key} style={{ margin: "0 0 10px", fontSize: 26, lineHeight: "32px", fontWeight: 600, letterSpacing: "-0.015em", color: "var(--fg)" }}>{inlineNodes(heading[2], key)}</h2>
          ) : (
            <h3 key={key} style={{ margin: "28px 0 10px", paddingBottom: 8, borderBottom: "1px solid var(--line2)", fontSize: 17, lineHeight: "24px", fontWeight: 600, color: "var(--fg)" }}>{inlineNodes(heading[2], key)}</h3>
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
        if (/^\+\d+$/.test(part)) return <span key={index} style={{ color: "var(--ok-fg)" }}>{part}</span>;
        if (/^(−|-)\d+$/.test(part)) return <span key={index} style={{ color: "var(--conf)" }}>{part.replace("-", "−")}</span>;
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
  return (
    <div style={{ border: "1px dashed var(--dash)", borderRadius: 8, padding: "44px 24px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8, background: "var(--panel2)" }}>
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h3>
      <p style={{ margin: 0, maxWidth: 420, fontSize: 13, lineHeight: 1.5, color: "var(--fg2)" }}>{body}</p>
    </div>
  );
}

function knownHarness(value: string | undefined) {
  if (value === "Claude Code" || value === "Codex" || value === "Grok Build") return value;
  return undefined;
}

function ConflictCard({ conflict, label, harness, onSettle }: { conflict: Conflict; label: string; harness?: "Claude Code" | "Codex" | "Grok Build"; onSettle: (action: "take" | "leave" | "lock") => void }) {
  const otherMark = knownHarness(conflict.otherHarness);
  const actions: { action: "take" | "leave" | "lock"; title: string; help: string; primary?: boolean }[] = [
    { action: "take", title: "Take it", help: `${conflict.otherName}'s claim is released. ${label} keeps the file.` },
    { action: "leave", title: "Leave it", help: "Your claim is released. The file stays with the other agent." },
    { action: "lock", title: "Lock it", help: "Your agent keeps it under a strict lock. The other claim is released.", primary: true },
  ];
  return (
    <section style={{ border: "1px solid var(--conf-line)", background: "var(--conf-bg)", borderRadius: 8, padding: "14px 16px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--conf)", fontSize: 12, fontWeight: 600 }}>
        Shared file · waiting for you to settle it
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <h3 className="ws-mono" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>{conflict.path}</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5 }}>
            {harness ? <Mark harness={harness} size={20} /> : null}
            <span style={{ fontWeight: 600 }}>Your {label}</span>
            <span style={{ color: "var(--warn-fg)" }}>warning since {conflict.youSince}</span>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5 }}>
            {otherMark ? <Mark harness={otherMark} size={20} /> : null}
            <span style={{ fontWeight: 600 }}>{conflict.otherName}&apos;s {conflict.otherHarness}</span>
            <span style={{ color: "var(--warn-fg)" }}>warning since {conflict.otherSince}</span>
          </span>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
        {actions.map((item) => (
          <button
            key={item.action}
            type="button"
            onClick={() => onSettle(item.action)}
            style={{
              ...(item.primary ? primaryButton : quietButton),
              height: "auto",
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 3,
              textAlign: "left",
              whiteSpace: "normal",
              boxShadow: item.primary ? undefined : "var(--shadow)",
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 600 }}>{item.title}</span>
            <span style={{ fontSize: 12, lineHeight: 1.4, fontWeight: 400, color: item.primary ? "var(--on-btn)" : "var(--fg2)" }}>{item.help}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function WorkStrip({ project, agent }: { project: Project; agent: Agent }) {
  const task = project.tasks.find((item) => item.id === agent.taskId);
  const shared = sharedPaths(project);
  const through = agent.claims.filter((claim) => claim.viaSubagent);
  return (
    <section aria-label="Current task and files" style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "var(--shadow)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 14px" }}>
        {task ? (
          <>
            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--fg3)" }}>Task</span>
            <IdChip id={task.id} />
            <span style={{ fontSize: 14, fontWeight: 600 }}>{task.title}</span>
            {task.status === "in_progress" ? (
              <span style={{ display: "inline-flex", alignItems: "center", height: 20, padding: "0 7px", borderRadius: 4, background: "var(--accent-bg)", color: "var(--accent)", fontSize: 11.5, fontWeight: 600 }}>
                In progress
              </span>
            ) : null}
          </>
        ) : null}
        <span className="ws-mono" style={{ marginLeft: task ? "auto" : undefined, display: "inline-flex", alignItems: "center", gap: 5, color: "var(--fg2)", fontSize: 11.5 }}>
          {agent.branch}
        </span>
      </div>
      {agent.claims.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "8px 14px 10px", borderTop: "1px solid var(--line2)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ marginRight: 4, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--fg3)" }}>Files</span>
            {agent.claims.map((claim) => {
              const kind = claimBadge(claim.path, claim.kind, shared);
              return (
                <span key={`${claim.path}-${claim.since}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 26, boxSizing: "border-box", padding: "0 3px 0 8px", border: `1px solid ${kind === "shared" ? "var(--conf-line)" : "var(--line)"}`, borderRadius: 4, background: kind === "shared" ? "var(--conf-bg)" : "var(--panel)" }}>
                  <span className="ws-mono" style={{ fontSize: 11.5 }}>{baseName(claim.path)}</span>
                  <Badge kind={kind} />
                </span>
              );
            })}
          </div>
          {through.map((claim) => (
            <div key={claim.path} style={{ fontSize: 11.5, color: "var(--fg3)" }}>
              test file claimed through {claim.viaSubagent}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function PlanChangeCard({ change, index, onApplyPlan, onDiscardPlan }: { change: PlanChange; index: number; onApplyPlan: (index: number) => void; onDiscardPlan: (index: number) => void }) {
  const heading = change.summary.startsWith("Plan change") ? change.summary : `Plan change · ${change.summary || "1 task becomes 2"}`;
  const rows = [
    ...change.removed.map((task) => ({ sign: "−" as const, task, struck: true })),
    ...change.added.map((task) => ({ sign: "+" as const, task, struck: false })),
  ];
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 6, background: "var(--panel)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", background: "var(--panel2)", fontSize: 12, fontWeight: 600 }}>
        <span>{heading}</span>
        <span style={{ marginLeft: "auto", fontWeight: 500, color: "var(--fg3)" }}>{change.applied ? "Applied" : "Not applied yet"}</span>
      </div>
      {rows.map((row) => (
        <div key={`${row.sign}-${row.task.id}-${row.task.title}`} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 12px", borderTop: "1px solid var(--line2)", fontSize: 12.5, background: row.struck ? "var(--panel2)" : "transparent" }}>
          <span style={{ width: 10, fontWeight: 600, color: row.sign === "−" ? "var(--conf)" : "var(--ok-fg)" }}>{row.sign}</span>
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
  const found = findAgent(project, item.agentId);
  return (
    <div style={{ display: "flex", gap: 10 }}>
      {found ? <Mark harness={found.agent.harness} size={24} /> : <span style={{ width: 24, flex: "0 0 auto" }} />}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 7 }}>
        <div style={{ fontSize: 12.5, lineHeight: "24px" }}>
          <span style={{ fontWeight: 600 }}>{found?.agent.label ?? item.agentId}</span>
          <span style={{ color: "var(--fg3)" }}> · {item.at}</span>
        </div>
        {item.blocks.map((block, blockIndex) => {
          if (block.kind === "text") return <Markdown key={blockIndex} text={block.markdown} variant="chat" />;
          if (block.kind === "conflict") {
            return (
              <div key={blockIndex} style={{ padding: "9px 12px", border: "1px solid var(--conf-line)", background: "var(--conf-bg)", borderRadius: 5, color: "var(--fg)" }}>
                <Markdown text={block.text} variant="chat" />
              </div>
            );
          }
          if (block.kind === "planChange") {
            return <PlanChangeCard key={blockIndex} change={block.change} index={index} onApplyPlan={onApplyPlan} onDiscardPlan={onDiscardPlan} />;
          }
          return (
            <div key={blockIndex} aria-label="Agent activity" style={{ border: "1px solid var(--line2)", borderRadius: 5, background: "var(--panel2)" }}>
              {block.rows.map((row, rowIndex) => (
                <div key={rowIndex} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderTop: rowIndex === 0 ? 0 : "1px solid var(--line2)", fontSize: 12, color: "var(--fg2)" }}>
                  <span className="ws-mono" style={{ width: 68, flex: "0 0 auto", fontSize: 11, color: "var(--fg3)" }}>{row.icon}</span>
                  <span style={{ minWidth: 0 }}>{row.text}</span>
                  <Meta meta={row.meta} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Composer({ project, chatAgentId, draft, attachedTaskId, onDraft, onSend, onChatAgent }: { project: Project; chatAgentId: string | null; draft: string; attachedTaskId: string | null; onDraft: (text: string) => void; onSend: () => void; onChatAgent: (agentId: string) => void }) {
  const you = project.people.find((person) => person.isYou);
  const options = [...(you?.agents ?? [])];
  const current = findAgent(project, chatAgentId ?? undefined);
  if (current && !options.some((agent) => agent.id === current.agent.id)) options.unshift(current.agent);
  const label = current?.agent.label;
  const attached = attachedTaskId ? project.tasks.find((task) => task.id === attachedTaskId) : undefined;
  return (
    <div style={{ marginTop: "auto", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "var(--shadow)", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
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
        rows={3}
        onChange={(event) => onDraft(event.target.value)}
        style={{ width: "100%", boxSizing: "border-box", border: 0, resize: "none", background: "transparent", fontSize: 13.5, lineHeight: 1.5, color: "var(--fg)", padding: 0 }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}>
          <label htmlFor="ws-chat-agent" style={{ fontSize: 12, color: "var(--fg3)" }}>To</label>
          <select id="ws-chat-agent" value={chatAgentId ?? ""} onChange={(event) => onChatAgent(event.target.value)} style={{ height: 28, border: "1px solid var(--line)", borderRadius: 4, background: "var(--panel)", color: "var(--fg)", fontSize: 12.5, padding: "0 6px" }}>
            {chatAgentId ? null : <option value="">Choose an agent</option>}
            {options.map((agent) => (
              <option key={agent.id} value={agent.id}>{agent.label}</option>
            ))}
          </select>
        </span>
        <button type="button" aria-label="Send" onClick={onSend} style={primaryButton}>
          Send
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
  const modeStyle = (pressed: boolean): CSSProperties => ({ height: 26, boxSizing: "border-box", padding: "0 10px", borderRadius: 4, border: pressed ? "1px solid var(--line)" : "1px solid transparent", background: pressed ? "var(--panel)" : "transparent", color: pressed ? "var(--fg)" : "var(--fg2)", fontWeight: pressed ? 600 : 500, fontSize: 12.5, boxShadow: pressed ? "var(--shadow)" : "none", cursor: "pointer" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{name}</h3>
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
        <article style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "var(--shadow)", maxWidth: 680, padding: "28px 36px 36px" }}>
          <Markdown text={docDraft} variant="doc" />
        </article>
      ) : (
        <div className="ws-mono" style={{ display: "flex", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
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
        boxShadow: selected ? "0 0 0 3px var(--accent-bg)" : "var(--shadow)",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        textAlign: "left",
        cursor: "pointer",
        color: "var(--fg)",
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
        <span aria-label={statusWord(task.status)} style={{ width: 8, height: 8, borderRadius: 99, boxSizing: "border-box", background: task.status === "waiting" ? "transparent" : statusColor(task.status), border: task.status === "waiting" ? "1.5px solid var(--fg3)" : 0, flex: "0 0 auto" }} />
        <span className="ws-mono" style={{ fontSize: 10.5, fontWeight: 600, color: "var(--fg3)" }}>{task.id}</span>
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

function GraphView({ project, selectedTaskId, onSelectTask }: { project: Project; selectedTaskId: string | null; onSelectTask: (taskId: string) => void }) {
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
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Plan graph</h3>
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
              <div style={{ minHeight: 32, fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--fg3)" }}>{column.label}</div>
              {column.tasks.map((task) => (
                <TaskCard key={task.id} project={project} task={task} selected={task.id === selectedTaskId} onSelectTask={onSelectTask} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {selected && stage ? (
        <section aria-label={`${selected.id} details`} style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", boxShadow: "var(--shadow)", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <IdChip id={selected.id} />
            <span style={{ fontSize: 15, fontWeight: 600 }}>{selected.title}</span>
            <span style={{ fontSize: 12, color: "var(--fg3)" }}>{stage.label}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: statusColor(selected.status) }}>{statusWord(selected.status)}</span>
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
      <div style={{ marginBottom: 4, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--fg3)" }}>{title}</div>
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

export function MainColumn(props: {
  project: import("@/src/workspace/types").Project; chatAgentId: string | null; onChatAgent: (agentId: string) => void;
  tab: "chat" | "graph" | "doc"; docPath: string | null; docMode: "preview" | "edit";
  onOpenDoc: (path: string) => void; onOpenGraph: () => void; onOpenChat: () => void; onCloseTab: () => void;
  onDocMode: (mode: "preview" | "edit") => void; docDraft: string; docDirty: boolean; onDocDraft: (text: string) => void;
  onSaveDoc: () => void; onDiscardDoc: () => void; draft: string; onDraft: (text: string) => void; onSend: () => void;
  attachedTaskId: string | null; onApplyPlan: (index: number) => void; onDiscardPlan: (index: number) => void;
  conflict: { path: string; youSince: string; otherName: string; otherHarness: string; otherSince: string } | null;
  settledNote: string | null; onSettle: (action: "take" | "leave" | "lock") => void;
  selectedTaskId: string | null; onSelectTask: (taskId: string) => void;
}) {
  const { project, chatAgentId, tab, docPath, docDirty } = props;
  const chat = findAgent(project, chatAgentId ?? undefined);
  const you = project.people.find((person) => person.isYou);
  const anyAgents = project.people.some((person) => person.agents.length > 0);
  const docName = docPath ? baseName(docPath) : "Document";

  let body: ReactNode;
  if (tab === "doc") {
    body = <DocView project={project} docPath={docPath} docMode={props.docMode} docDraft={props.docDraft} docDirty={docDirty} onDocMode={props.onDocMode} onDocDraft={props.onDocDraft} onSaveDoc={props.onSaveDoc} onDiscardDoc={props.onDiscardDoc} />;
  } else if (tab === "graph") {
    body = <GraphView project={project} selectedTaskId={props.selectedTaskId} onSelectTask={props.onSelectTask} />;
  } else if (!chatAgentId && !anyAgents) {
    body = <EmptyChat title={`No agent running on ${project.name}`} body="Start an agent on the left. You chat with it here, and it can draft tasks for the plan." />;
  } else if (!chatAgentId && (you?.agents.length ?? 0) === 0) {
    body = <EmptyChat title={`You have no agent on ${project.name}`} body="Start one on the left to chat with it here. Then take a task from the plan." />;
  } else {
    body = (
      <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1, minHeight: "100%" }} aria-label={chat ? `Chat with ${chat.agent.label}` : "Chat"}>
        {props.conflict ? <ConflictCard conflict={props.conflict} label={chat?.agent.label ?? "agent"} harness={chat?.agent.harness} onSettle={props.onSettle} /> : null}
        {!props.conflict && props.settledNote ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 6, background: "var(--panel2)", border: "1px solid var(--line)", fontSize: 13, color: "var(--fg2)" }}>
            {props.settledNote}
          </div>
        ) : null}
        {chat ? <WorkStrip project={project} agent={chat.agent} /> : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {project.chat.map((item, index) => (
            <ChatEntry key={index} item={item} index={index} project={project} onApplyPlan={props.onApplyPlan} onDiscardPlan={props.onDiscardPlan} />
          ))}
        </div>
        <Composer project={project} chatAgentId={chatAgentId} draft={props.draft} attachedTaskId={props.attachedTaskId} onDraft={props.onDraft} onSend={props.onSend} onChatAgent={props.onChatAgent} />
      </div>
    );
  }

  return (
    <section className="ws-sans ws-main" aria-label="Conversation" style={{ flex: "999 1 560px", minWidth: 0, height: "100%", background: "var(--panel)", display: "flex", flexDirection: "column", overflow: "hidden", color: "var(--fg)", fontSize: 13, lineHeight: 1.45 }}>
      <style>{`
        .ws-main button, .ws-main textarea, .ws-main select { font: inherit; }
        .ws-main button:focus-visible, .ws-main textarea:focus-visible, .ws-main select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      `}</style>
      <div style={{ display: "flex", alignItems: "flex-end", flexWrap: "wrap", gap: 2, borderBottom: "1px solid var(--line)", padding: "0 20px", flex: "0 0 auto" }}>
        <button type="button" aria-current={tab === "chat" ? "page" : undefined} onClick={props.onOpenChat} style={tabStyle(tab === "chat")}>
          {chat ? (
            <>
              Chat
              <span style={{ fontWeight: 500, color: "var(--fg3)" }}>· {chat.agent.label}</span>
            </>
          ) : "Chat"}
        </button>
        {tab === "graph" ? (
          <span aria-current="page" style={tabStyle(true)}>
            <button type="button" onClick={props.onOpenGraph} style={{ border: 0, background: "transparent", color: "inherit", font: "inherit", fontWeight: "inherit", padding: 0, cursor: "pointer" }}>Plan graph</button>
            <CloseTab label="Plan graph" onClose={props.onCloseTab} />
          </span>
        ) : null}
        {tab === "doc" ? (
          <span aria-current="page" style={tabStyle(true)}>
            <button type="button" onClick={() => { if (docPath) props.onOpenDoc(docPath); }} style={{ border: 0, background: "transparent", color: "inherit", font: "inherit", fontWeight: "inherit", padding: 0, cursor: "pointer", fontSize: 12.5 }}>{docName}</button>
            {docDirty ? <span aria-label="Unsaved changes" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--accent)", display: "inline-block" }} /> : null}
            <CloseTab label={docName} onClose={props.onCloseTab} />
          </span>
        ) : null}
        <div style={{ marginLeft: "auto", alignSelf: "center", display: "flex", alignItems: "center", gap: 4, padding: "8px 0 8px 12px" }}>
          <span style={{ fontSize: 11.5, color: "var(--fg3)", marginRight: 4 }}>Docs</span>
          {project.docs.map((doc) => (
            <button key={doc.path} type="button" onClick={() => props.onOpenDoc(doc.path)} style={{ display: "inline-flex", alignItems: "center", height: 26, boxSizing: "border-box", padding: "0 8px", borderRadius: 4, border: "1px solid var(--line)", background: "var(--panel)", fontSize: 11.5, color: "var(--fg2)", cursor: "pointer" }}>
              {doc.path}
            </button>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "18px 32px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
        {body}
      </div>
    </section>
  );
}
