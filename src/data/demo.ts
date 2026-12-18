import type {
  ActivityEvent,
  CodingAgent,
  Employee,
  FileClaim,
  HandoffNote,
  Project,
  PullRequestOverlap,
  Task,
} from "@/src/types/control-plane";

/** Fixed clock so the sample board does not drift during the hackathon day. */
export const demoNow = "2026-12-18T10:00:00.000Z";

export const employees: Employee[] = [
  { id: "emp_florian", name: "Florian Neuninger", handle: "florianneuninger" },
  { id: "emp_alex", name: "Alex", handle: "Alex-saldo" },
];

export const projects: Project[] = [
  {
    id: "prj_vie",
    name: "VIE-HACK",
    repoUrl: "https://github.com/florianneuninger/VIE-HACK",
    defaultBranch: "main",
  },
];

export const agents: CodingAgent[] = [
  {
    id: "agt_claude",
    kind: "claude-code",
    employeeId: "emp_florian",
    status: "active",
    projectId: "prj_vie",
    branch: "agent/claude-code/claims",
    worktree: null,
  },
  {
    id: "agt_codex",
    kind: "codex",
    employeeId: "emp_alex",
    status: "active",
    projectId: "prj_vie",
    branch: "agent/codex/board",
    worktree: ".worktrees/codex-board",
  },
  {
    id: "agt_grok",
    kind: "grok-build",
    employeeId: "emp_florian",
    status: "idle",
    projectId: null,
    branch: null,
    worktree: null,
  },
];

export const claims: FileClaim[] = [
  {
    id: "clm_claude_page",
    agentId: "agt_claude",
    projectId: "prj_vie",
    branch: "agent/claude-code/claims",
    files: ["app/page.tsx", "src/types/control-plane.ts"],
    mode: "warning",
    createdAt: "2026-12-18T09:10:00.000Z",
    expiresAt: "2026-12-18T14:00:00.000Z",
  },
  {
    id: "clm_codex_page",
    agentId: "agt_codex",
    projectId: "prj_vie",
    branch: "agent/codex/board",
    files: ["app/page.tsx", "src/data/demo.ts"],
    mode: "warning",
    createdAt: "2026-12-18T09:40:00.000Z",
    expiresAt: "2026-12-18T13:30:00.000Z",
  },
  {
    id: "clm_codex_logo",
    agentId: "agt_codex",
    projectId: "prj_vie",
    branch: "agent/codex/board",
    files: ["public/brand/imploa-logo.svg"],
    mode: "strict",
    createdAt: "2026-12-18T09:20:00.000Z",
    expiresAt: "2026-12-18T16:00:00.000Z",
  },
  {
    id: "clm_grok_spec",
    agentId: "agt_grok",
    projectId: "prj_vie",
    branch: "agent/grok-build/tokens",
    files: ["SPEC.md"],
    mode: "warning",
    createdAt: "2026-12-18T08:00:00.000Z",
    expiresAt: "2026-12-18T09:00:00.000Z",
  },
];

export const tasks: Task[] = [
  {
    id: "tsk_feed",
    projectId: "prj_vie",
    title: "Activity-Feed an echte Events anbinden",
    status: "unclaimed",
    claimedByAgentId: null,
  },
  {
    id: "tsk_overlap",
    projectId: "prj_vie",
    title: "Overlap-Warnung für gemeinsame Dateien",
    status: "in_progress",
    claimedByAgentId: "agt_claude",
  },
  {
    id: "tsk_board",
    projectId: "prj_vie",
    title: "Freie Tasks auf dem Board übernehmen",
    status: "in_progress",
    claimedByAgentId: "agt_codex",
  },
  {
    id: "tsk_tokens",
    projectId: "prj_vie",
    title: "Imploa Tokens in Tailwind v4 legen",
    status: "done",
    claimedByAgentId: "agt_grok",
  },
];

export const events: ActivityEvent[] = [
  {
    id: "evt_pr",
    at: "2026-12-18T09:55:00.000Z",
    kind: "pr_opened",
    projectId: "prj_vie",
    agentId: null,
    summary: "PR #12 und PR #13 überlappen sich in app/page.tsx.",
    files: ["app/page.tsx"],
  },
  {
    id: "evt_overlap",
    at: "2026-12-18T09:45:00.000Z",
    kind: "overlap_warning",
    projectId: "prj_vie",
    agentId: "agt_codex",
    summary:
      "Codex und Claude Code wollen beide app/page.tsx ändern. Warnung, kein Block.",
    files: ["app/page.tsx"],
  },
  {
    id: "evt_codex_claim",
    at: "2026-12-18T09:40:00.000Z",
    kind: "claim_announced",
    projectId: "prj_vie",
    agentId: "agt_codex",
    summary: "Codex meldet Branch agent/codex/board und zwei Dateien an.",
    files: ["app/page.tsx", "src/data/demo.ts"],
  },
  {
    id: "evt_claude_task",
    at: "2026-12-18T09:15:00.000Z",
    kind: "task_claimed",
    projectId: "prj_vie",
    agentId: "agt_claude",
    summary: "Claude Code übernimmt die freie Overlap-Task.",
    files: [],
  },
  {
    id: "evt_handoff",
    at: "2026-12-18T08:40:00.000Z",
    kind: "handoff",
    projectId: "prj_vie",
    agentId: "agt_grok",
    summary:
      "Grok Build übergibt die Tokens. Nächster Schritt ist die Claim-Anbindung.",
    files: ["app/globals.css", "brand/tailwind-v4-theme.css"],
  },
];

export const handoffs: HandoffNote[] = [
  {
    id: "hnd_tokens",
    projectId: "prj_vie",
    taskId: "tsk_tokens",
    fromAgentId: "agt_grok",
    toAgentId: null,
    summary:
      "Tokens und Theme liegen in app/globals.css und brand/. Die Schrift kommt über next/font. Keine Prompt-Inhalte.",
    files: ["app/globals.css", "brand/tailwind-v4-theme.css"],
    createdAt: "2026-12-18T08:40:00.000Z",
  },
];

export const pullRequestOverlaps: PullRequestOverlap[] = [
  {
    id: "pro_page",
    projectId: "prj_vie",
    pullRequests: [
      {
        number: 12,
        title: "Claims und Ablauf",
        branch: "agent/claude-code/claims",
        agentId: "agt_claude",
        url: null,
      },
      {
        number: 13,
        title: "Board-Spalten",
        branch: "agent/codex/board",
        agentId: "agt_codex",
        url: null,
      },
    ],
    files: ["app/page.tsx"],
  },
];

function assertDemo(): void {
  const employeeIds = new Set(employees.map((employee) => employee.id));
  const projectIds = new Set(projects.map((project) => project.id));
  const agentIds = new Set(agents.map((agent) => agent.id));
  const taskIds = new Set(tasks.map((task) => task.id));

  for (const agent of agents) {
    if (!employeeIds.has(agent.employeeId)) {
      throw new Error(`Agent ${agent.id} has no employee`);
    }
    if (agent.projectId !== null && !projectIds.has(agent.projectId)) {
      throw new Error(`Agent ${agent.id} has no project`);
    }
  }

  for (const claim of claims) {
    if (!agentIds.has(claim.agentId) || !projectIds.has(claim.projectId)) {
      throw new Error(`Claim ${claim.id} is dangling`);
    }
    if (claim.expiresAt <= claim.createdAt) {
      throw new Error(`Claim ${claim.id} expires before it starts`);
    }
  }

  for (const task of tasks) {
    if (!projectIds.has(task.projectId)) {
      throw new Error(`Task ${task.id} has no project`);
    }
    if (task.status === "unclaimed" && task.claimedByAgentId !== null) {
      throw new Error(`Task ${task.id} is unclaimed but has an agent`);
    }
    if (task.status !== "unclaimed" && task.claimedByAgentId === null) {
      throw new Error(`Task ${task.id} has no agent`);
    }
    if (
      task.claimedByAgentId !== null &&
      !agentIds.has(task.claimedByAgentId)
    ) {
      throw new Error(`Task ${task.id} points at a missing agent`);
    }
  }

  for (const event of events) {
    if (!projectIds.has(event.projectId)) {
      throw new Error(`Event ${event.id} has no project`);
    }
    if (event.agentId !== null && !agentIds.has(event.agentId)) {
      throw new Error(`Event ${event.id} has no agent`);
    }
  }

  for (const note of handoffs) {
    if (!agentIds.has(note.fromAgentId) || !projectIds.has(note.projectId)) {
      throw new Error(`Handoff ${note.id} is dangling`);
    }
    if (note.toAgentId !== null && !agentIds.has(note.toAgentId)) {
      throw new Error(`Handoff ${note.id} has no recipient`);
    }
    if (note.taskId !== null && !taskIds.has(note.taskId)) {
      throw new Error(`Handoff ${note.id} has no task`);
    }
  }

  for (const overlap of pullRequestOverlaps) {
    if (!projectIds.has(overlap.projectId)) {
      throw new Error(`PR overlap ${overlap.id} has no project`);
    }
    for (const pullRequest of overlap.pullRequests) {
      if (!agentIds.has(pullRequest.agentId)) {
        throw new Error(`PR #${pullRequest.number} has no agent`);
      }
    }
  }
}

assertDemo();
