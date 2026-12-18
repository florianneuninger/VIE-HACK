"use client";

import { useState } from "react";

type Doc = { name: string; text: string };

type Claim = {
  id: string;
  mode: "warning" | "strict";
  files: string[];
  expired?: boolean;
};

type Agent = {
  id: string;
  person: string;
  tool: string;
  status: "active" | "idle";
  branch: string | null;
  you?: boolean;
  away?: boolean;
  claims: Claim[];
};

type Task = {
  id: string;
  title: string;
  status: "unclaimed" | "in_progress" | "done";
  owner: string | null;
};

type Project = {
  id: string;
  name: string;
  repo: string;
  agents: Agent[];
  tasks: Task[];
};

const youId = "you";

const seed: Project[] = [
  {
    id: "vie",
    name: "VIE-HACK",
    repo: "florianneuninger/VIE-HACK",
    agents: [
      {
        id: youId,
        person: "You",
        tool: "Claude Code",
        status: "active",
        branch: "agent/claude-code/claims",
        you: true,
        claims: [
          {
            id: "c1",
            mode: "warning",
            files: ["app/page.tsx", "src/types/control-plane.ts"],
          },
        ],
      },
      {
        id: "alex",
        person: "Alex",
        tool: "Codex",
        status: "active",
        branch: "agent/codex/board",
        claims: [
          { id: "c2", mode: "warning", files: ["app/page.tsx", "src/data/demo.ts"] },
          { id: "c3", mode: "strict", files: ["public/brand/imploa-logo.svg"] },
        ],
      },
      {
        id: "grok",
        person: "Florian",
        tool: "Grok Build",
        status: "idle",
        branch: null,
        away: true,
        claims: [{ id: "c4", mode: "warning", files: ["SPEC.md"], expired: true }],
      },
    ],
    tasks: [
      {
        id: "t1",
        title: "Warn when two agents share a file",
        status: "in_progress",
        owner: youId,
      },
      {
        id: "t2",
        title: "Take a free task from the board",
        status: "in_progress",
        owner: "alex",
      },
      {
        id: "t3",
        title: "Connect the activity feed to real events",
        status: "unclaimed",
        owner: null,
      },
      {
        id: "t4",
        title: "Put the Imploa tokens into Tailwind",
        status: "done",
        owner: "grok",
      },
    ],
  },
  {
    id: "site",
    name: "imploa-site",
    repo: "imploa/site",
    agents: [
      {
        id: "alex",
        person: "Alex",
        tool: "Codex",
        status: "active",
        branch: "agent/codex/site",
        claims: [{ id: "s1", mode: "warning", files: ["app/page.tsx"] }],
      },
    ],
    tasks: [
      {
        id: "s-open",
        title: "Refresh the case study grid",
        status: "unclaimed",
        owner: null,
      },
      {
        id: "s-alex",
        title: "Update the homepage hero",
        status: "in_progress",
        owner: "alex",
      },
    ],
  },
  {
    id: "handoff",
    name: "client-handoff",
    repo: "imploa/client-handoff",
    agents: [],
    tasks: [],
  },
];

function label(agent: Agent): string {
  return `${agent.person} · ${agent.tool}`;
}

function findAgent(project: Project, id: string | null): Agent | undefined {
  if (id === null) return undefined;
  return project.agents.find((agent) => agent.id === id);
}

export default function Ui({ docs }: { docs: Doc[] }) {
  const [projects, setProjects] = useState(seed);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [files, setFiles] = useState(docs);

  const project = projects.find((item) => item.id === openId) ?? null;
  const doc = files.find((file) => file.name === fileName) ?? null;

  function patch(id: string, change: (current: Project) => Project) {
    setProjects((current) =>
      current.map((item) => (item.id === id ? change(item) : item)),
    );
  }

  function ensureYou(current: Project): Project {
    if (current.agents.some((agent) => agent.you)) return current;
    return {
      ...current,
      agents: [
        ...current.agents,
        {
          id: youId,
          person: "You",
          tool: "Claude Code",
          status: "active",
          branch: null,
          you: true,
          claims: [],
        },
      ],
    };
  }

  function give(taskId: string, owner: string | null) {
    if (project === null) return;
    patch(project.id, (current) => {
      const next = owner === youId ? ensureYou(current) : current;
      return {
        ...next,
        agents:
          owner === null
            ? next.agents
            : next.agents.map((agent) =>
                agent.id === owner
                  ? { ...agent, status: "active", away: false }
                  : agent,
              ),
        tasks: next.tasks.map((task) =>
          task.id === taskId
            ? {
                ...task,
                owner,
                status:
                  owner === null
                    ? "unclaimed"
                    : task.status === "done"
                      ? "done"
                      : "in_progress",
              }
            : task,
        ),
      };
    });
  }

  function startSession() {
    if (project === null) return;
    patch(project.id, ensureYou);
  }

  function settle(file: string, action: "take" | "leave" | "lock") {
    if (project === null) return;
    patch(project.id, (current) => {
      const next = action === "leave" ? current : ensureYou(current);
      return {
        ...next,
        agents: next.agents.map((agent) => {
          if (agent.you) {
            if (action === "leave") return dropFile(agent, file);
            if (action === "lock") return addFile(dropFile(agent, file), file, "strict");
            return addFile(agent, file, "warning");
          }
          if (action === "leave") return agent;
          return dropFile(agent, file);
        }),
      };
    });
  }

  if (project === null) {
    return (
      <main className="flex h-dvh flex-col bg-canvas text-ink">
        <TopBar title="Projects" />
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid grid-cols-[1.2fr_72px_1.4fr] border-b border-border bg-surface px-4 py-2 text-xs text-ink-subtle">
            <span>Project</span>
            <span>Agents</span>
            <span>Working</span>
          </div>
          <div className="bg-surface">
            {projects.map((item) => {
              const working = item.agents.filter((agent) => agent.status === "active");
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFileName(null);
                    setOpenId(item.id);
                  }}
                  className="grid w-full grid-cols-[1.2fr_72px_1.4fr] items-center border-b border-border px-4 py-3 text-left hover:bg-canvas"
                >
                  <span>
                    <span className="block text-sm font-medium">{item.name}</span>
                    <span className="block text-xs text-ink-subtle">{item.repo}</span>
                  </span>
                  <span className="text-sm tabular-nums">{working.length}</span>
                  <span className="text-sm text-ink-muted">
                    {working.length === 0
                      ? "Nobody"
                      : working.map((agent) => label(agent)).join(", ")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </main>
    );
  }

  const you = project.agents.find((agent) => agent.you);
  const mine = project.tasks.find(
    (task) => task.owner === youId && task.status === "in_progress",
  );
  const next = project.tasks.find((task) => task.status === "unclaimed");
  const shared = sharedFiles(project.agents);

  return (
    <main className="flex h-dvh min-w-[960px] flex-col bg-canvas text-ink">
      <TopBar
        title={project.name}
        detail={project.repo}
        onBack={() => setOpenId(null)}
      />
      <div className="grid min-h-0 flex-1 grid-cols-[280px_minmax(0,1fr)_320px]">
        <aside className="flex min-h-0 flex-col border-r border-border bg-surface">
          <Section title="On this project" />
          <div className="min-h-0 flex-1 overflow-auto">
            {project.agents.length === 0 && (
              <p className="px-3 py-2 text-sm text-ink-muted">Nobody is in this project.</p>
            )}
            {project.agents.map((agent) => (
              <div
                key={agent.id}
                className={
                  agent.you
                    ? "border-b border-border border-l-2 border-l-ink px-3 py-2"
                    : "border-b border-border px-3 py-2"
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">{label(agent)}</div>
                    {agent.away && (
                      <div className="text-xs text-ink-subtle">Not in this project</div>
                    )}
                  </div>
                  <Status status={agent.status} />
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-ink-muted">
                  {agent.branch ?? "No branch"}
                </div>
                {agent.claims.map((claim) => (
                  <div key={claim.id} className="mt-2">
                    <Mode mode={claim.mode} expired={claim.expired} />
                    {claim.files.map((file) => (
                      <div
                        key={file}
                        className={
                          claim.expired
                            ? "mt-0.5 truncate font-mono text-[11px] text-ink-subtle line-through"
                            : "mt-0.5 truncate font-mono text-[11px] text-ink"
                        }
                      >
                        {file}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
            <span className="truncate text-sm font-medium">
              {doc ? doc.name : "Your work"}
            </span>
            {doc && (
              <button type="button" onClick={() => setFileName(null)} className={quietButton}>
                Close file
              </button>
            )}
          </div>
          {shared.length > 0 && (
            <div className="border-b border-border bg-tile-sand px-4 py-3">
              <div className="text-xs font-medium text-tile-olive">Shared files</div>
              {shared.map((file) => (
                <div key={file.name} className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-ink">{file.name}</span>
                  <span className="text-xs text-tile-olive">
                    Also open for {file.who.filter((name) => name !== "You").join(", ") || "you"}
                  </span>
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    <button type="button" className={quietButton} onClick={() => settle(file.name, "take")}>
                      Take it
                    </button>
                    {you?.claims.some(
                      (claim) => !claim.expired && claim.mode === "warning" && claim.files.includes(file.name),
                    ) && (
                      <button type="button" className={quietButton} onClick={() => settle(file.name, "leave")}>
                        Leave it
                      </button>
                    )}
                    <button type="button" className={sendClass} onClick={() => settle(file.name, "lock")}>
                      Lock it
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {doc ? (
            <textarea
              value={doc.text}
              onChange={(event) => {
                const text = event.target.value;
                setFiles((current) =>
                  current.map((file) => (file.name === doc.name ? { ...file, text } : file)),
                );
              }}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none bg-canvas p-4 font-mono text-[12px] leading-5 text-ink outline-none"
            />
          ) : you ? (
            <div className="min-h-0 flex-1 overflow-auto px-4 py-4">
              <div className="text-xs text-ink-subtle">Now</div>
              <div className="mt-1 text-sm font-medium">
                {mine?.title ?? "No task in progress."}
              </div>
              <div className="mt-5 text-xs text-ink-subtle">Your files</div>
              <div className="mt-2">
                {yourFiles(you).length === 0 && (
                  <p className="text-sm text-ink-muted">No files claimed.</p>
                )}
                {yourFiles(you).map((file) => (
                  <div key={file.name} className="flex items-center gap-2 border-b border-border py-1.5">
                    <Mode mode={file.mode} />
                    <span className="truncate font-mono text-xs">{file.name}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="px-4 py-4">
              <p className="text-sm text-ink-muted">You have no session in this project.</p>
              <button type="button" onClick={startSession} className={`${sendClass} mt-3`}>
                Start a session
              </button>
            </div>
          )}
        </section>

        <aside className="flex min-h-0 flex-col border-l border-border bg-surface">
          <Section title="Plan" />
          <div className="border-b border-border px-3 py-2">
            <div className="text-xs text-ink-subtle">Now</div>
            <div className="text-sm">{mine?.title ?? "Nothing in progress for you"}</div>
            <div className="mt-2 text-xs text-ink-subtle">Next</div>
            <div className="text-sm">{next?.title ?? "No free step"}</div>
          </div>
          <Section title="Tasks" />
          <div className="min-h-0 flex-1 overflow-auto">
            {project.tasks.length === 0 && (
              <p className="px-3 py-2 text-sm text-ink-muted">No tasks.</p>
            )}
            {project.tasks.map((task) => {
              const owner = findAgent(project, task.owner);
              return (
                <div key={task.id} className="border-b border-border px-3 py-2">
                  <div className="text-sm">{task.title}</div>
                  <div className="mt-0.5 text-xs text-ink-muted">
                    {task.status === "in_progress"
                      ? "In progress"
                      : task.status === "done"
                        ? "Done"
                        : "Open"}
                    {" · "}
                    {owner ? label(owner) : "Nobody"}
                  </div>
                  {task.status !== "done" && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {task.owner !== youId && (
                        <button type="button" className={quietButton} onClick={() => give(task.id, youId)}>
                          Take
                        </button>
                      )}
                      {task.owner === youId && (
                        <>
                          <select
                            className="h-7 rounded-sm border border-border-strong bg-surface px-1 text-xs"
                            value=""
                            onChange={(event) => {
                              if (event.target.value) give(task.id, event.target.value);
                            }}
                          >
                            <option value="">Give to…</option>
                            {project.agents
                              .filter((agent) => !agent.you)
                              .map((agent) => (
                                <option key={agent.id} value={agent.id}>
                                  {label(agent)}
                                </option>
                              ))}
                          </select>
                          <button type="button" className={quietButton} onClick={() => give(task.id, null)}>
                            Release
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="border-t border-border">
            <Section title="Markdown" />
            <div className="px-2 pb-2">
              {files.map((file) => (
                <button
                  key={file.name}
                  type="button"
                  onClick={() => setFileName(file.name)}
                  className={
                    file.name === fileName
                      ? "mt-1 block w-full rounded-sm bg-ink px-2 py-1.5 text-left text-sm text-inverse-ink"
                      : "mt-1 block w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-canvas"
                  }
                >
                  {file.name}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

function dropFile(agent: Agent, file: string): Agent {
  return {
    ...agent,
    claims: agent.claims
      .map((claim) =>
        claim.expired || claim.mode === "strict"
          ? claim
          : { ...claim, files: claim.files.filter((name) => name !== file) },
      )
      .filter((claim) => claim.files.length > 0),
  };
}

function addFile(agent: Agent, file: string, mode: "warning" | "strict"): Agent {
  const has = agent.claims.some(
    (claim) => !claim.expired && claim.mode === mode && claim.files.includes(file),
  );
  if (has) return agent;
  return {
    ...agent,
    status: "active",
    away: false,
    claims: [...agent.claims, { id: `${agent.id}-${file}-${mode}`, mode, files: [file] }],
  };
}

function yourFiles(agent: Agent): { name: string; mode: "warning" | "strict" }[] {
  const files: { name: string; mode: "warning" | "strict" }[] = [];
  for (const claim of agent.claims) {
    if (claim.expired) continue;
    for (const name of claim.files) files.push({ name, mode: claim.mode });
  }
  return files;
}

function sharedFiles(agents: Agent[]): { name: string; who: string[] }[] {
  const holders = new Map<string, string[]>();
  for (const agent of agents) {
    if (agent.status !== "active") continue;
    const files = new Set<string>();
    for (const claim of agent.claims) {
      if (claim.expired || claim.mode === "strict") continue;
      for (const file of claim.files) files.add(file);
    }
    for (const file of files) {
      const list = holders.get(file) ?? [];
      list.push(agent.person);
      holders.set(file, list);
    }
  }
  return [...holders.entries()]
    .filter(([, who]) => who.length > 1)
    .map(([name, who]) => ({ name, who }));
}

function TopBar({
  title,
  detail,
  onBack,
}: {
  title: string;
  detail?: string;
  onBack?: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
      {onBack ? (
        <button type="button" onClick={onBack} className={quietButton}>
          All projects
        </button>
      ) : (
        <span className="text-sm font-medium">TBD</span>
      )}
      <span className="text-sm font-medium">{title}</span>
      {detail && <span className="text-xs text-ink-subtle">{detail}</span>}
      <span className="ml-auto text-xs text-ink-subtle">UI sample · nothing is connected</span>
    </header>
  );
}

function Section({ title }: { title: string }) {
  return <div className="px-3 py-2 text-xs font-medium text-ink-subtle">{title}</div>;
}

function Status({ status }: { status: "active" | "idle" }) {
  return (
    <span
      className={
        status === "active"
          ? "rounded-sm bg-tile-sky px-1.5 py-0.5 text-[11px] font-medium text-tile-petrol"
          : "rounded-sm bg-tile-sand px-1.5 py-0.5 text-[11px] font-medium text-ink"
      }
    >
      {status === "active" ? "Active" : "Idle"}
    </span>
  );
}

function Mode({ mode, expired }: { mode: "warning" | "strict"; expired?: boolean }) {
  if (expired) {
    return (
      <span className="shrink-0 rounded-sm bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-ink-subtle">
        Expired
      </span>
    );
  }
  if (mode === "strict") {
    return (
      <span className="shrink-0 rounded-sm bg-inverse px-1.5 py-0.5 text-[11px] font-medium text-inverse-ink">
        Strict
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-sm bg-tile-sand px-1.5 py-0.5 text-[11px] font-medium text-tile-olive">
      Warning
    </span>
  );
}

const sendClass =
  "h-8 shrink-0 rounded-sm bg-accent px-3 text-sm font-medium text-accent-ink";

const quietButton =
  "h-7 shrink-0 rounded-sm border border-border-strong bg-surface px-2 text-xs font-medium";
