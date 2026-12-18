import assert from "node:assert/strict";
import test from "node:test";
import { boardToProject, viewerId, type LiveBoard } from "./live.ts";

const employees = [
  { id: "emp_florian", name: "Florian Neuninger", handle: "florianneuninger" },
  { id: "emp_alex", name: "Alex", handle: "Alex-saldo" },
];

function board(): LiveBoard {
  return {
    now: "2026-12-18T16:00:00.000Z",
    project: {
      id: "prj_vie",
      name: "VIE-HACK",
      repoUrl: "https://github.com/florianneuninger/VIE-HACK",
      defaultBranch: "main",
      localPath: "/tmp/vie",
    },
    agents: [
      { id: "agt_claude", kind: "claude-code", employeeId: "emp_florian", status: "active", branch: "agent/claude-code/claims" },
      { id: "agt_codex", kind: "codex", employeeId: "emp_alex", status: "active", branch: "agent/codex/board" },
    ],
    claims: [
      {
        agentId: "agt_claude",
        files: ["app/page.tsx"],
        mode: "warning",
        createdAt: "2026-12-18T15:00:00.000Z",
        expiresAt: "2026-12-18T20:00:00.000Z",
      },
      {
        agentId: "agt_codex",
        files: ["app/page.tsx"],
        mode: "strict",
        createdAt: "2026-12-18T15:10:00.000Z",
        expiresAt: "2026-12-18T20:00:00.000Z",
      },
    ],
    tasks: [
      { id: "tsk_live", title: "E2E live task", status: "unclaimed", claimedByAgentId: null, needs: [] },
      { id: "tsk_now", title: "Overlap warning", status: "in_progress", claimedByAgentId: "agt_claude", needs: [] },
    ],
    messages: [
      { fromAgentId: "agt_claude", toAgentId: "agt_codex", body: "Leave app/page.tsx to me.", createdAt: "2026-12-18T15:20:00.000Z" },
    ],
    events: [{ at: "2026-12-18T15:05:00.000Z", summary: "Claude took the overlap task.", agentId: "agt_claude" }],
    delegations: [
      { parentAgentId: "agt_claude", childAgentId: "agt_child", status: "working", task: "Adjust the helper.", title: "Helper" },
    ],
  };
}

test("the board becomes the workspace project, with Alex as you", () => {
  const source = board();
  const you = viewerId(employees, source.agents);
  const project = boardToProject(source, employees, you);
  assert.equal(project.name, "VIE-HACK");
  assert.equal(project.path, "/tmp/vie");
  assert.equal(project.now, "Overlap warning");
  assert.equal(project.next, "E2E live task");
  const alex = project.people.find((person) => person.isYou);
  assert.equal(alex?.id, "emp_alex");
  assert.equal(alex?.agents[0]?.id, "agt_codex");
  assert.equal(alex?.agents[0]?.claims[0]?.kind, "lock");
  const claude = project.people.flatMap((person) => person.agents).find((agent) => agent.id === "agt_claude");
  assert.equal(claude?.claims[0]?.kind, "warning");
  assert.equal(claude?.subagents[0]?.name, "Helper");
  assert.equal(claude?.taskId, "tsk_now");
  const live = project.tasks.find((task) => task.id === "tsk_live");
  assert.equal(live?.status, "waiting");
  assert.equal(live?.ownerAgentId, undefined);
  assert.equal(project.chat.some((item) => item.type === "agent"), true);
});
