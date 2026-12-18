"use client";

import { useEffect, useState } from "react";
import { Chrome } from "./chrome";
import { ConfirmDialog } from "./confirm";
import { ProjectsScreen } from "./projects";
import { PlanColumn } from "./plan";
import { ChatBar, GraphView, MainColumn } from "./main";
import { MetaRail } from "./meta";
import { ProjectHeader, type ProjectView } from "./header";
import { Sidebar } from "./sidebar";
import { findAgent } from "@/src/workspace/derive";
import {
  describeHandoff,
  describeReleaseTask,
  describeSettle,
  describeTakeTask,
  type ConfirmCopy,
  type SettleAction,
} from "@/src/workspace/actions";
import { boardToProject, viewerId, type LiveBoard, type LiveEmployee } from "@/src/workspace/live";
import { LaunchNotice, useStartAgent } from "./setup/start-agent";
import type { ChatItem, Harness, PlanChange, Project, ThemeName } from "@/src/workspace/types";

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
  const [projects, setProjects] = useState<Project[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [undo, setUndo] = useState<{ announcement: string; projects: Project[] } | null>(null);
  const [statusMessage, setStatusMessage] = useState("Loading projects.");
  const [openId, setOpenId] = useState<string | null>(null);
  const [chatAgentId, setChatAgentId] = useState<string | null>(null);
  const [harness, setHarness] = useState<Harness>("Claude Code");
  const [docPath, setDocPath] = useState<string | null>(null);
  const [docMode, setDocMode] = useState<"preview" | "edit">("preview");
  const [docDraft, setDocDraft] = useState("");
  const [docSaved, setDocSaved] = useState("");
  const [draft, setDraft] = useState("");
  const [attachedTaskId, setAttachedTaskId] = useState<string | null>(null);
  const [settledNote, setSettledNote] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [view, setView] = useState<ProjectView>("workspace");
  const [navOpen, setNavOpen] = useState(true);
  const [metaOpen, setMetaOpen] = useState(true);
  const [showGraph, setShowGraph] = useState(false);

  const project = projects.find((item) => item.id === openId) ?? null;
  const starter = useStartAgent({
    onStarted: async (agentId) => {
      await loadProjects();
      setChatAgentId(agentId);
    },
    onMessage: setStatusMessage,
    redirectOnFirstRun: true,
  });

  async function loadProjects() {
    const listResponse = await fetch("/api/control-plane");
    if (!listResponse.ok) throw new Error("The project list failed.");
    const list = (await listResponse.json()) as { projects: Array<{ id: string; name: string; people: LiveEmployee[] }> };
    const next: Project[] = [];
    for (const item of list.projects) {
      const response = await fetch(`/api/control-plane?projectId=${encodeURIComponent(item.id)}`);
      if (!response.ok) throw new Error(`Could not open ${item.name}.`);
      const board = (await response.json()) as LiveBoard & { viewerEmployeeId?: string | null };
      const you = typeof board.viewerEmployeeId === "string" ? board.viewerEmployeeId : viewerId(item.people, board.agents);
      next.push(boardToProject(board, item.people, you));
    }
    setProjects(next);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const session = await fetch("/api/control-plane/session");
      const payload = (await session.json()) as { authenticated?: boolean; error?: string };
      if (!session.ok || payload.authenticated !== true) throw new Error(payload.error ?? "The control plane did not accept this page.");
      if (cancelled) return;
      await loadProjects();
      if (!cancelled) setStatusMessage("");
    }
    load().catch((error: unknown) => {
      if (!cancelled) setStatusMessage(error instanceof Error ? error.message : "The control plane failed.");
    });
    const timer = window.setInterval(() => {
      if (!cancelled && document.visibilityState === "visible") void loadProjects().catch(() => undefined);
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setTheme(themeFromPreference());
    apply();
    const onChange = () => {
      if (!readStoredTheme()) apply();
    };
    media.addEventListener("change", onChange);
    const navQuery = window.matchMedia("(max-width: 1080px)");
    const metaQuery = window.matchMedia("(max-width: 860px)");
    const applyLayout = () => {
      setNavOpen(!navQuery.matches);
      setMetaOpen(!metaQuery.matches);
    };
    applyLayout();
    navQuery.addEventListener("change", applyLayout);
    metaQuery.addEventListener("change", applyLayout);
    return () => {
      media.removeEventListener("change", onChange);
      navQuery.removeEventListener("change", applyLayout);
      metaQuery.removeEventListener("change", applyLayout);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const shell = document.querySelector<HTMLElement>(".ws-root");
    const measured = shell ? getComputedStyle(shell).backgroundColor : "";
    const fallback = theme === "dark" ? "#1d2125" : "#f7f8fa";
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
    setView("workspace");
    setShowGraph(false);
    setDocPath(null);
    if (window.matchMedia("(max-width: 1080px)").matches) setNavOpen(false);
    setSettledNote(null);
    setAttachedTaskId(null);
    setSelectedTaskId(null);
    setDraft("");
  }

  async function openDoc(path: string) {
    if (!project) return;
    setDocPath(path);
    setDocMode("preview");
    setView("readme");
    const response = await fetch("/api/control-plane", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "read_markdown", path, projectId: project.id, ...(chatAgentId ? { agentId: chatAgentId } : {}) }),
    });
    const payload = (await response.json()) as { body?: string; error?: string };
    if (!response.ok) {
      setDocDraft("");
      setDocSaved("");
      setStatusMessage(payload.error ?? "The file could not be read.");
      return;
    }
    setDocDraft(payload.body ?? "");
    setDocSaved(payload.body ?? "");
  }

  function showReadme() {
    if (!project) return;
    if (!docPath) {
      const doc = project.docs.find((item) => item.path === "README.md") ?? project.docs[0];
      void openDoc(doc?.path ?? "README.md");
      return;
    }
    setView("readme");
  }

  async function write(body: Record<string, unknown>, announcement: string) {
    const response = await fetch("/api/control-plane", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as { error?: string; body?: string };
    if (!response.ok) {
      setStatusMessage(payload.error ?? "The control plane refused that change.");
      setPending(null);
      return;
    }
    await loadProjects();
    setSettledNote(announcement);
    setStatusMessage(announcement);
    setPending(null);
    return payload;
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
    const task = project.tasks.find((item) => item.id === ("taskId" in pending ? pending.taskId : ""));
    if (pending.kind === "settle") {
      void write(
        { op: "resolve_conflict", action: pending.action, path: pending.path, agentId: pending.agentId, projectId: project.id },
        pending.copy.confirmLabel,
      );
      return;
    }
    if (pending.kind === "take-task") {
      void write(
        { op: "update_plan", action: "claim", taskId: pending.taskId, agentId: pending.agentId, projectId: project.id },
        pending.copy.body,
      );
      return;
    }
    const holder = task?.ownerAgentId ?? chatAgentId;
    if (!holder) return;
    if (pending.kind === "release-task") {
      void write({ op: "update_plan", action: "release", taskId: pending.taskId, agentId: holder, projectId: project.id }, pending.copy.body);
      return;
    }
    void write(
      { op: "update_plan", action: "hand", taskId: pending.taskId, agentId: holder, toAgentId: pending.agentId, projectId: project.id },
      pending.copy.body,
    );
  }

  function undoLast() {
    if (!undo) return;
    setProjects(undo.projects);
    setSettledNote(null);
    setStatusMessage(`Undid the last change. ${undo.announcement}`);
    setUndo(null);
  }

  function startAgent() {
    if (project) void starter.start(project.id, harness);
  }

  function send() {
    if (!project || !chatAgentId || !draft.trim()) return;
    const text = draft.trim();
    const you = project.people.find((person) => person.isYou);
    const from = you?.agents[0]?.id;
    if (from && from !== chatAgentId && !you?.agents.some((agent) => agent.id === chatAgentId)) {
      void write({ op: "message_agent", agentId: from, toAgentId: chatAgentId, body: text, projectId: project.id, files: [] }, "Sent.").then(
        (result) => {
          if (!result) return;
          setDraft("");
          setAttachedTaskId(null);
        },
      );
      return;
    }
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
    setView("workspace");
    const task = project?.tasks.find((item) => item.id === taskId);
    if (task?.id === "T-18") {
      setDraft(
        "Split this. A 1k smoke test can start once T-14 and T-19 are done, without waiting for Jonas’s webhook work. Keep the full 10k run for the end.",
      );
    }
  }

  function saveDoc() {
    if (!project || !docPath) return;
    if (!chatAgentId) {
      setStatusMessage("Start an agent first. Markdown is saved in your agent's worktree, never on the default branch.");
      return;
    }
    void write({ op: "write_markdown", path: docPath, body: docDraft, agentId: chatAgentId, projectId: project.id }, `Saved ${docPath}.`).then(
      (result) => {
        if (result) setDocSaved(docDraft);
      },
    );
  }

  const feedback = undo?.announcement ?? statusMessage;

  const currentTaskId = project ? findAgent(project, chatAgentId ?? undefined)?.agent.taskId ?? null : null;

  function selectAgent(id: string) {
    setChatAgentId(id);
    setView("workspace");
  }

  const main = project ? (
    <MainColumn
      project={project}
      chatAgentId={chatAgentId}
      onChatAgent={selectAgent}
      tab={view === "readme" ? "doc" : "chat"}
      showTabs={false}
      showChatbar={false}
      docPath={docPath}
      docMode={docMode}
      onOpenDoc={openDoc}
      onOpenGraph={() => {
        setShowGraph(true);
        setView("plan");
      }}
      onOpenChat={() => setView("workspace")}
      onCloseTab={() => setView("workspace")}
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
  ) : null;

  const chatbar = project ? (
    <div className="ws-chatbar">
      <ChatBar
        project={project}
        chatAgentId={chatAgentId}
        draft={draft}
        attachedTaskId={attachedTaskId}
        onDraft={setDraft}
        onSend={send}
        onChatAgent={setChatAgentId}
      />
    </div>
  ) : null;

  return (
    <div className={`ws-root ws-sans ${theme === "dark" ? "t-dark" : "t-light"}`}>
      <div className="ws-frame">
        <Sidebar
          open={navOpen}
          projects={projects}
          openId={openId}
          onAll={() => {
            setOpenId(null);
            if (window.matchMedia("(max-width: 1080px)").matches) setNavOpen(false);
          }}
          onOpen={openProject}
        />
        {navOpen ? (
          <button type="button" className="ws-scrim" aria-label="Close projects" onClick={() => setNavOpen(false)} />
        ) : null}
        <div className="ws-stage">
          <Chrome
            theme={theme}
            onToggleTheme={toggleTheme}
            navOpen={navOpen}
            onToggleNav={() => setNavOpen((current) => !current)}
            repo={project?.name}
            onProjects={project ? () => setOpenId(null) : undefined}
            setupHref="/workspace/setup"
          />
          {feedback ? (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                padding: "8px 16px",
                borderBottom: "1px solid var(--line)",
                background: "var(--panel)",
                color: "var(--fg)",
                fontSize: 14,
                lineHeight: 1.45,
              }}
            >
              <span style={{ flex: "1 1 240px" }}>{feedback}</span>
              <LaunchNotice notice={starter.notice} message={feedback} />
              {undo ? (
                <>
                  <button type="button" onClick={undoLast} style={{ height: 32, borderRadius: 8, border: "1px solid var(--btn)", background: "var(--btn)", color: "var(--on-btn)", padding: "0 12px", fontWeight: 700 }}>
                    Undo
                  </button>
                  <button type="button" onClick={() => setUndo(null)} style={{ height: 32, borderRadius: 8, border: "1px solid var(--border-strong)", background: "var(--panel)", color: "var(--fg)", padding: "0 12px", fontWeight: 600 }}>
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
            <>
              <ProjectHeader
                project={project}
                view={view}
                metaOpen={metaOpen}
                onToggleMeta={() => setMetaOpen((current) => !current)}
                onView={(next) => {
                  if (next === "readme") showReadme();
                  else setView(next);
                }}
              />
              <div id={`ws-panel-${view}`} role="tabpanel" aria-labelledby={`ws-tab-${view}`} className="ws-project">
                {view === "workspace" ? (
                  <div className={`ws-issue ${metaOpen ? "is-meta-open" : ""}`}>
                    <div className="ws-issue-main">
                      {main}
                      {chatbar}
                    </div>
                    {metaOpen ? (
                      <MetaRail
                        project={project}
                        chatAgentId={chatAgentId}
                        harness={harness}
                        onHarness={setHarness}
                        onStart={startAgent}
                        unavailable={starter.unavailable}
                        options={starter.options}
                        starting={starter.starting}
                        onSelectAgent={selectAgent}
                        onOpenPlan={() => setView("plan")}
                      />
                    ) : null}
                  </div>
                ) : null}
                {view === "plan" ? (
                  <div className="ws-issue-main">
                    <div className={showGraph ? "ws-plan-layout" : "ws-plan-solo"}>
                      <PlanColumn
                        project={project}
                        variant="page"
                        currentTaskId={currentTaskId}
                        canAct={Boolean(project.people.find((person) => person.isYou)?.agents.length)}
                        selectedTaskId={selectedTaskId}
                        onTake={requestTake}
                        onRelease={requestRelease}
                        onHand={requestHandoff}
                        onEdit={editTask}
                        onOpenGraph={() => setShowGraph((current) => !current)}
                      />
                      {showGraph ? (
                        <div className="ws-plan-graph">
                          <GraphView project={project} selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId} />
                        </div>
                      ) : null}
                    </div>
                    {chatbar}
                  </div>
                ) : null}
                {view === "readme" ? (
                  <div className="ws-issue-main">
                    {main}
                    {chatbar}
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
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
