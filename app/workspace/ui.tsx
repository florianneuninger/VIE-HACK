"use client";

import { useState } from "react";
import { Chrome } from "./chrome";
import { ProjectsScreen } from "./projects";
import { AgentsColumn } from "./agents";
import { PlanColumn } from "./plan";
import { MainColumn } from "./main";
import { cloneProjects } from "@/src/workspace/sample";
import { allAgents, findAgent, sharedPaths } from "@/src/workspace/derive";
import type { Agent, ChatItem, Harness, PlanChange, Project, ThemeName } from "@/src/workspace/types";

export default function Ui() {
  const [theme, setTheme] = useState<ThemeName>("light");
  const [projects, setProjects] = useState(cloneProjects);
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

  const conflict = conflictFor(project, chatAgentId);

  function settle(action: "take" | "leave" | "lock") {
    if (!project || !conflict || !chatAgentId) return;
    const path = conflict.path;
    const label = findAgent(project, chatAgentId)?.agent.label ?? "your agent";
    patch(project.id, (current) => ({
      ...current,
      people: current.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => settleAgent(agent, path, action, agent.id === chatAgentId)),
      })),
      chat: [
        ...current.chat,
        {
          type: "system",
          at: "Just now",
          text:
            action === "leave"
              ? `You left ${path} with ${conflict.otherName}.`
              : action === "lock"
                ? `You locked ${path} for ${label}.`
                : `You took ${path} for ${label}.`,
        } satisfies ChatItem,
      ],
    }));
    setSettledNote(
      action === "lock"
        ? `${path} is locked to ${label}. ${conflict.otherName}'s claim was released. · Just now`
        : action === "leave"
          ? `${path} stays with ${conflict.otherName}. Your claim was released. · Just now`
          : `${path} stays with ${label}. ${conflict.otherName}'s claim was released. · Just now`,
    );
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
    patch(project.id, (current) => {
      const message = current.chat[index];
      if (!message || message.type !== "agent") return current;
      const block = message.blocks.find((item) => item.kind === "planChange");
      if (!block || block.kind !== "planChange" || block.change.applied) return current;
      return {
        ...current,
        tasks: applyChange(current.tasks, block.change),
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

  function takeTask(taskId: string) {
    if (!project || !chatAgentId) return;
    patch(project.id, (current) => ({
      ...current,
      tasks: current.tasks.map((task) =>
        task.id === taskId ? { ...task, ownerAgentId: chatAgentId, status: task.status === "done" ? "done" : "in_progress" } : task,
      ),
      people: current.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => (agent.id === chatAgentId ? { ...agent, taskId, status: "active" } : agent)),
      })),
    }));
  }

  function releaseTask(taskId: string) {
    if (!project) return;
    patch(project.id, (current) => ({
      ...current,
      tasks: current.tasks.map((task) =>
        task.id === taskId ? { ...task, ownerAgentId: undefined, status: "waiting" } : task,
      ),
    }));
  }

  function handTask(taskId: string, agentId: string) {
    if (!project) return;
    patch(project.id, (current) => ({
      ...current,
      tasks: current.tasks.map((task) => (task.id === taskId ? { ...task, ownerAgentId: agentId } : task)),
      people: current.people.map((person) => ({
        ...person,
        agents: person.agents.map((agent) => (agent.id === agentId ? { ...agent, taskId, status: "active" } : agent)),
      })),
    }));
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

  return (
    <div className={`ws-root ws-sans ${theme === "dark" ? "t-dark" : "t-light"}`}>
      <Chrome
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
        repo={project?.name}
        onProjects={project ? () => setOpenId(null) : undefined}
      />
      {project === null ? (
        <ProjectsScreen projects={projects} onOpen={openProject} />
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexWrap: "wrap", alignItems: "stretch" }}>
          <div style={{ flex: "1 1 300px", minWidth: 280, maxWidth: 360, minHeight: 0, display: "flex" }}>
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
          <div style={{ flex: "999 1 560px", minWidth: 0, minHeight: 0, display: "flex", background: "var(--panel)" }}>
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
              conflict={conflict}
              settledNote={settledNote}
              onSettle={settle}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
            />
          </div>
          <div style={{ flex: "1 1 340px", minWidth: 300, maxWidth: 420, minHeight: 0, display: "flex" }}>
            <PlanColumn
              project={project}
              canAct={Boolean(project.people.find((person) => person.isYou)?.agents.length)}
              selectedTaskId={selectedTaskId}
              onTake={takeTask}
              onRelease={releaseTask}
              onHand={handTask}
              onEdit={editTask}
              onOpenGraph={() => setTab("graph")}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function conflictFor(project: Project | null, chatAgentId: string | null) {
  if (!project || !chatAgentId) return null;
  const you = findAgent(project, chatAgentId);
  if (!you) return null;
  const shared = sharedPaths(project);
  for (const claim of you.agent.claims) {
    if (claim.kind === "expired" || !shared.has(claim.path)) continue;
    const other = allAgents(project).find(
      (row) => row.agent.id !== you.agent.id && row.agent.claims.some((item) => item.path === claim.path && item.kind !== "expired"),
    );
    if (!other) continue;
    const otherClaim = other.agent.claims.find((item) => item.path === claim.path && item.kind !== "expired");
    return {
      path: claim.path,
      youSince: claim.since,
      otherName: other.person.short,
      otherHarness: other.agent.harness,
      otherSince: otherClaim?.since ?? "",
    };
  }
  return null;
}

function settleAgent(agent: Agent, path: string, action: "take" | "leave" | "lock", isYou: boolean): Agent {
  if (isYou && action === "leave") {
    return { ...agent, claims: agent.claims.filter((claim) => claim.path !== path) };
  }
  if (!isYou && action !== "leave") {
    return { ...agent, claims: agent.claims.filter((claim) => claim.path !== path) };
  }
  if (isYou && action === "lock") {
    const rest = agent.claims.filter((claim) => claim.path !== path);
    return { ...agent, claims: [...rest, { path, kind: "lock", since: "Just now" }] };
  }
  return agent;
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
