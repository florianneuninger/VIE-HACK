"use client";

import { useEffect, useState } from "react";
import { Chrome } from "./chrome";
import { ConfirmDialog } from "./confirm";
import { ProjectsScreen } from "./projects";
import { AgentsColumn } from "./agents";
import { PlanColumn } from "./plan";
import { MainColumn } from "./main";
import {
  describeHandoff,
  describeReleaseTask,
  describeSettle,
  describeTakeTask,
  handoffTask,
  releaseTask,
  settleClaim,
  takeTask,
  type ActionResult,
  type ConfirmCopy,
  type SettleAction,
} from "@/src/workspace/actions";
import { cloneProjects } from "@/src/workspace/sample";
import type { Agent, ChatItem, Harness, PlanChange, Project, ThemeName } from "@/src/workspace/types";

const THEME_STORAGE_KEY = "vie-workspace-theme";

function readStoredTheme(): ThemeName | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    return null;
  }
  return null;
}

function themeFromPreference(): ThemeName {
  const stored = readStoredTheme();
  if (stored) return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

type Pending =
  | { kind: "settle"; action: SettleAction; path: string; agentId: string; copy: ConfirmCopy }
  | { kind: "take-task"; taskId: string; agentId: string; copy: ConfirmCopy }
  | { kind: "release-task"; taskId: string; copy: ConfirmCopy }
  | { kind: "handoff"; taskId: string; agentId: string; copy: ConfirmCopy };

export default function Ui() {
  const [theme, setTheme] = useState<ThemeName>("light");
  const [projects, setProjects] = useState(cloneProjects);
  const [pending, setPending] = useState<Pending | null>(null);
  const [undo, setUndo] = useState<{ announcement: string; projects: Project[] } | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [chatAgentId, setChatAgentId] = useState<string | null>(null);
  const [harness, setHarness] = useState<Harness>("Claude Code");
  const [tab, setTab] = useState<"chat" | "graph" | "doc">("chat");
  const [docPath, setDocPath] = useState<string | null>(null);
  const [docMode, setDocMode] = useState<"preview" | "edit">("preview");
  const [docDraft, setDocDraft] = useState("");
  const [docSaved, setDocSaved] = useState("");
  const [draft, setDraft] = useState("");
  const [attachedTaskId, setAttachedTaskId] = useState<string | null>(null);
  const [settledNote, setSettledNote] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const project = projects.find((item) => item.id === openId) ?? null;

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setTheme(themeFromPreference());
    apply();
    const onChange = () => {
      if (!readStoredTheme()) apply();
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const shell = document.querySelector<HTMLElement>(".ws-root");
    const measured = shell ? getComputedStyle(shell).backgroundColor : "";
    const fallback = theme === "dark" ? "#14161a" : "#f4f4f5";
    const background = measured && measured !== "transparent" && measured !== "rgba(0, 0, 0, 0)" ? measured : fallback;
    const scheme = theme === "dark" ? "dark" : "light";
    const previous = {
      rootBackground: root.style.backgroundColor,
      bodyBackground: body.style.backgroundColor,
      rootScheme: root.style.colorScheme,
      bodyScheme: body.style.colorScheme,
      rootOverflow: root.style.overflow,
      bodyOverflow: body.style.overflow,
      rootHeight: root.style.height,
      bodyHeight: body.style.height,
    };

    root.style.backgroundColor = background;
    body.style.backgroundColor = background;
    root.style.colorScheme = scheme;
    body.style.colorScheme = scheme;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    root.style.height = "100dvh";
    body.style.height = "100dvh";

    return () => {
      root.style.backgroundColor = previous.rootBackground;
      body.style.backgroundColor = previous.bodyBackground;
      root.style.colorScheme = previous.rootScheme;
      body.style.colorScheme = previous.bodyScheme;
      root.style.overflow = previous.rootOverflow;
      body.style.overflow = previous.bodyOverflow;
      root.style.height = previous.rootHeight;
      body.style.height = previous.bodyHeight;
    };
  }, [theme]);

  function toggleTheme() {
    setTheme((current) => {
      const next = current === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        /* Private mode or a full disk leaves the choice for this view only. */
      }
      return next;
    });
  }

  function patch(id: string, change: (current: Project) => Project) {
    setProjects((current) => current.map((item) => (item.id === id ? change(item) : item)));
  }

  function openProject(id: string) {
    const next = projects.find((item) => item.id === id);
    const you = next?.people.find((person) => person.isYou);
    setOpenId(id);
    setChatAgentId(you?.agents[0]?.id ?? null);
    setTab("chat");
    setDocPath(null);
    setSettledNote(null);
    setAttachedTaskId(null);
    setSelectedTaskId(null);
    setDraft("");
  }

  function openDoc(path: string) {
    if (!project) return;
    const doc = project.docs.find((item) => item.path === path);
    setDocPath(path);
    setDocDraft(doc?.body ?? "");
    setDocSaved(doc?.body ?? "");
    setDocMode("preview");
    setTab("doc");
  }

  function commit(result: ActionResult) {
    if (!result.announcement) return;
    setUndo({ announcement: result.announcement, projects });
    setProjects((current) => current.map((item) => (item.id === result.project.id ? result.project : item)));
    setSettledNote(result.announcement);
    setStatusMessage(result.announcement);
    setPending(null);
  }

  function requestSettle(action: SettleAction, path: string) {
    if (!project || !chatAgentId) return;
    const copy = describeSettle(project, chatAgentId, path, action);
    if (!copy) return;
    setPending({ kind: "settle", action, path, agentId: chatAgentId, copy });
  }

  function requestTake(taskId: string) {
    if (!project || !chatAgentId) return;
    const copy = describeTakeTask(project, taskId, chatAgentId);
    if (!copy) return;
    setPending({ kind: "take-task", taskId, agentId: chatAgentId, copy });
  }

  function requestRelease(taskId: string) {
    if (!project) return;
    const copy = describeReleaseTask(project, taskId);
    if (!copy) return;
    setPending({ kind: "release-task", taskId, copy });
  }

  function requestHandoff(taskId: string, agentId: string) {
    if (!project) return;
    const copy = describeHandoff(project, taskId, agentId);
    if (!copy) return;
    setPending({ kind: "handoff", taskId, agentId, copy });
  }

  function confirmPending() {
    if (!project || !pending) return;
    if (pending.kind === "settle") {
      commit(settleClaim(project, pending.agentId, pending.path, pending.action));
      return;
    }
    if (pending.kind === "take-task") {
      commit(takeTask(project, pending.taskId, pending.agentId));
      return;
    }
    if (pending.kind === "release-task") {
      commit(releaseTask(project, pending.taskId));
      return;
    }
    commit(handoffTask(project, pending.taskId, pending.agentId));
  }

  function undoLast() {
    if (!undo) return;
    setProjects(undo.projects);
    setSettledNote(null);
    setStatusMessage(`Undid the last change. ${undo.announcement}`);
    setUndo(null);
  }

  function startAgent() {
    if (!project) return;
    const you = project.people.find((person) => person.isYou);
    if (!you) return;
    const same = you.agents.filter((agent) => agent.harness === harness);
    const label = same.length === 0 && you.agents.every((agent) => agent.harness !== harness) ? harness : `${harness} ${same.length + 1}`;
    const id = `${harness.slice(0, 2).toLowerCase()}-${project.id}-${you.agents.length + 1}`;
    const agent: Agent = {
      id,
      harness,
      label,
      status: "active",
      branch: `agent/${harness.toLowerCase().replace(" ", "-")}`,
      claims: [],
      subagents: [],
    };
    patch(project.id, (current) => ({
      ...current,
      people: current.people.map((person) =>
        person.isYou ? { ...person, agents: [...person.agents, agent] } : person,
      ),
    }));
    setChatAgentId(id);
    setTab("chat");
  }

  function send() {
    if (!project || !chatAgentId || !draft.trim()) return;
    const text = draft.trim();
    const task = project.tasks.find((item) => item.id === attachedTaskId);
    const items: ChatItem[] = [{ type: "user", at: "Just now", text, attachedTaskId: attachedTaskId ?? undefined }];
    if (task) {
      items.push({
        type: "agent",
        at: "Just now",
        agentId: chatAgentId,
        blocks: [
          { kind: "text", markdown: "Here is the change to the plan. Nothing changes until you apply it." },
          { kind: "planChange", change: proposalFor(task) },
        ],
      });
    }
    patch(project.id, (current) => ({ ...current, chat: [...current.chat, ...items] }));
    setDraft("");
    setAttachedTaskId(null);
  }

  function applyPlan(index: number) {
    if (!project) return;
    const message = project.chat[index];
    if (!message || message.type !== "agent") return;
    const block = message.blocks.find((item) => item.kind === "planChange");
    if (!block || block.kind !== "planChange" || block.change.applied) return;
    setUndo({ announcement: "Applied the plan change.", projects });
    setStatusMessage("Applied the plan change. The task list now includes that edit.");
    patch(project.id, (current) => {
      const currentMessage = current.chat[index];
      if (!currentMessage || currentMessage.type !== "agent") return current;
      const currentBlock = currentMessage.blocks.find((item) => item.kind === "planChange");
      if (!currentBlock || currentBlock.kind !== "planChange" || currentBlock.change.applied) return current;
      return {
        ...current,
        tasks: applyChange(current.tasks, currentBlock.change),
        chat: current.chat.map((item, itemIndex) =>
          itemIndex === index && item.type === "agent"
            ? {
                ...item,
                blocks: item.blocks.map((part) =>
                  part.kind === "planChange" ? { ...part, change: { ...part.change, applied: true } } : part,
                ),
              }
            : item,
        ),
      };
    });
  }

  function discardPlan(index: number) {
    if (!project) return;
    const message = project.chat[index];
    if (!message || message.type !== "agent") return;
    setUndo({ announcement: "Discarded the plan change.", projects });
    setStatusMessage("Discarded the plan change. The task list is unchanged.");
    patch(project.id, (current) => ({
      ...current,
      chat: current.chat.filter((_, itemIndex) => itemIndex !== index),
    }));
  }

  function editTask(taskId: string) {
    setAttachedTaskId(taskId);
    setTab("chat");
    const task = project?.tasks.find((item) => item.id === taskId);
    if (task?.id === "T-18") {
      setDraft(
        "Split this. A 1k smoke test can start once T-14 and T-19 are done, without waiting for Jonas’s webhook work. Keep the full 10k run for the end.",
      );
    }
  }

  function saveDoc() {
    if (!project || !docPath) return;
    patch(project.id, (current) => ({
      ...current,
      docs: current.docs.map((doc) =>
        doc.path === docPath ? { ...doc, body: docDraft, updatedAt: "Just now", updatedBy: "You" } : doc,
      ),
    }));
    setDocSaved(docDraft);
  }

  const feedback = undo?.announcement ?? statusMessage;

  return (
    <div className={`ws-root ws-sans ${theme === "dark" ? "t-dark" : "t-light"}`}>
      <Chrome theme={theme} onToggleTheme={toggleTheme} repo={project?.name} onProjects={project ? () => setOpenId(null) : undefined} />
      {feedback ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "8px 16px",
            borderBottom: "1px solid var(--line)",
            background: "var(--panel)",
            color: "var(--fg)",
            fontSize: 13,
            lineHeight: 1.45,
          }}
        >
          <span style={{ flex: "1 1 240px" }}>{feedback}</span>
          {undo ? (
            <>
              <button type="button" onClick={undoLast} style={{ height: 32, borderRadius: 999, border: "1px solid var(--btn)", background: "var(--btn)", color: "var(--on-btn)", padding: "0 14px", fontWeight: 500 }}>
                Undo
              </button>
              <button type="button" onClick={() => setUndo(null)} style={{ height: 32, borderRadius: 999, border: "1px solid var(--border-strong)", background: "var(--panel)", color: "var(--fg)", padding: "0 14px", fontWeight: 500 }}>
                Dismiss
              </button>
            </>
          ) : null}
        </div>
      ) : (
        <div className="sr-only" role="status" aria-live="polite" />
      )}
      {project === null ? (
        <ProjectsScreen projects={projects} onOpen={openProject} />
      ) : (
        <div className="ws-columns">
          <div className="ws-col ws-col-agents">
            <AgentsColumn
              project={project}
              chatAgentId={chatAgentId}
              harness={harness}
              onHarness={setHarness}
              onStart={startAgent}
              onSelectAgent={(id) => {
                setChatAgentId(id);
                setTab("chat");
              }}
            />
          </div>
          <div className="ws-col ws-col-main">
            <MainColumn
              project={project}
              chatAgentId={chatAgentId}
              onChatAgent={setChatAgentId}
              tab={tab}
              docPath={docPath}
              docMode={docMode}
              onOpenDoc={openDoc}
              onOpenGraph={() => setTab("graph")}
              onOpenChat={() => setTab("chat")}
              onCloseTab={() => setTab("chat")}
              onDocMode={setDocMode}
              docDraft={docDraft}
              docDirty={docDraft !== docSaved}
              onDocDraft={setDocDraft}
              onSaveDoc={saveDoc}
              onDiscardDoc={() => setDocDraft(docSaved)}
              draft={draft}
              onDraft={setDraft}
              onSend={send}
              attachedTaskId={attachedTaskId}
              onApplyPlan={applyPlan}
              onDiscardPlan={discardPlan}
              settledNote={settledNote}
              onSettle={requestSettle}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
            />
          </div>
          <div className="ws-col ws-col-plan">
            <PlanColumn
              project={project}
              canAct={Boolean(project.people.find((person) => person.isYou)?.agents.length)}
              selectedTaskId={selectedTaskId}
              onTake={requestTake}
              onRelease={requestRelease}
              onHand={requestHandoff}
              onEdit={editTask}
              onOpenGraph={() => setTab("graph")}
            />
          </div>
        </div>
      )}
      {pending ? (
        <ConfirmDialog
          title={pending.copy.title}
          body={pending.copy.body}
          confirmLabel={pending.copy.confirmLabel}
          onConfirm={confirmPending}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}

function proposalFor(task: Project["tasks"][number]): PlanChange {
  if (task.id === "T-18") {
    return {
      summary: "Plan change · 1 task becomes 2",
      removed: [task],
      added: [
        { id: "T-18", title: "Smoke test, 1k sockets", status: "waiting", needs: ["T-14", "T-19"] },
        { id: "T-23", title: "Load-test 10k sockets", status: "waiting", needs: ["T-18", "T-12"] },
      ],
      note: "The smoke test moves up to run beside T-17 and T-16. T-20 Release 0.9 now waits on T-23, so it moves to stage 5.",
      applied: false,
    };
  }
  return {
    summary: `Plan change · split ${task.id}`,
    removed: [task],
    added: [
      { ...task, title: `${task.title} (first half)` },
      { id: `${task.id}-b`, title: `${task.title} (second half)`, status: "waiting", needs: [task.id], ownerAgentId: task.ownerAgentId },
    ],
    note: "Nothing in the plan changes until you apply this.",
    applied: false,
  };
}

function applyChange(tasks: Project["tasks"], change: PlanChange): Project["tasks"] {
  const removed = new Set(change.removed.map((task) => task.id));
  const next = tasks.filter((task) => !removed.has(task.id));
  for (const added of change.added) {
    const index = next.findIndex((task) => task.id === added.id);
    if (index >= 0) next[index] = added;
    else next.push(added);
  }
  if (change.added.some((task) => task.id === "T-23")) {
    return next.map((task) => (task.id === "T-20" ? { ...task, needs: ["T-17", "T-23", "T-16"] } : task));
  }
  return next;
}
