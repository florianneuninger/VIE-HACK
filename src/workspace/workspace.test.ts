import assert from "node:assert/strict";
import test from "node:test";
import { describeHandoff, describeSettle, handoffTask, releaseTask, settleClaim, takeTask } from "./actions.ts";
import { overviewTotals } from "./overview.ts";
import { cloneProjects } from "./sample.ts";
import { diffStat, isRoutineActivity, openQuestions, overlapsForAgent, pendingApprovals, questionsInChat } from "./attention.ts";
import type { Project } from "./types.ts";

function project(): Project {
  return {
    id: "relay",
    name: "relay-server",
    path: "~/code/relay-server",
    now: "Harden the gateway.",
    next: "Ship 0.9.",
    docs: [],
    chat: [
      {
        type: "agent",
        at: "14:09",
        agentId: "cc1",
        blocks: [{ kind: "conflict", text: "Settle socket.ts before editing it." }],
      },
      {
        type: "agent",
        at: "14:10",
        agentId: "cc1",
        blocks: [
          {
            kind: "planChange",
            change: {
              summary: "Plan change · split T-18",
              removed: [],
              added: [],
              note: "Nothing changes until you apply this.",
              applied: false,
            },
          },
        ],
      },
    ],
    tasks: [
      { id: "T-14", title: "Rate-limit", status: "in_progress", ownerAgentId: "cc1", needs: [] },
      { id: "T-18", title: "Load-test", status: "waiting", needs: ["T-14"] },
    ],
    people: [
      {
        id: "mara",
        name: "Mara Okafor",
        short: "Mara",
        initials: "MO",
        avatar: 1,
        isYou: true,
        agents: [
          {
            id: "cc1",
            harness: "Claude Code",
            label: "Claude Code 1",
            status: "active",
            branch: "feat/rate-limit",
            taskId: "T-14",
            subagents: [],
            claims: [
              { path: "src/gateway/socket.ts", kind: "warning", since: "14:02" },
              { path: "src/gateway/auth.ts", kind: "expired", since: "09:00" },
            ],
          },
          {
            id: "cx-mara",
            harness: "Codex",
            label: "Codex",
            status: "idle",
            branch: "feat/config",
            subagents: [],
            claims: [],
          },
        ],
      },
      {
        id: "jonas",
        name: "Jonas Weber",
        short: "Jonas",
        initials: "JW",
        avatar: 2,
        isYou: false,
        agents: [
          {
            id: "cx-jonas",
            harness: "Codex",
            label: "Codex",
            status: "active",
            branch: "fix/webhook-retry",
            taskId: "T-12",
            subagents: [],
            claims: [
              { path: "src/gateway/socket.ts", kind: "warning", since: "14:09" },
              { path: "src/webhooks/retry.ts", kind: "lock", since: "11:05" },
            ],
          },
        ],
      },
    ],
  };
}

test("overlaps ignore expired claims and list every shared file", () => {
  const overlaps = overlapsForAgent(project(), "cc1");
  assert.deepEqual(
    overlaps.map((item) => item.path),
    ["src/gateway/socket.ts"],
  );
  assert.equal(overlaps[0]?.others[0]?.person, "Jonas Weber");
  assert.equal(overlapsForAgent(project(), "cx-jonas")[0]?.you.person, "Jonas Weber");
});

test("questions and unapplied plan changes stay visible as attention", () => {
  const sample = project();
  assert.equal(questionsInChat(sample)[0]?.text, "Settle socket.ts before editing it.");
  assert.equal(openQuestions(sample).length, 1);
  const resolved = structuredClone(sample);
  resolved.chat.push({ type: "system", at: "Just now", text: "Left the claim." });
  assert.equal(openQuestions(resolved).length, 0);
  assert.equal(pendingApprovals(sample).length, 1);
  const applied = structuredClone(sample);
  const message = applied.chat[1];
  if (message?.type === "agent") {
    const block = message.blocks[0];
    if (block?.kind === "planChange") block.change.applied = true;
  }
  assert.equal(pendingApprovals(applied).length, 0);
});

test("strict lock names both holders and does not invent an expiry", () => {
  const copy = describeSettle(project(), "cc1", "src/gateway/socket.ts", "lock");
  assert.ok(copy);
  assert.equal(copy?.confirmLabel, "Strict lock");
  assert.match(copy?.body ?? "", /Mara Okafor/);
  assert.match(copy?.body ?? "", /Jonas Weber/);
  assert.match(copy?.body ?? "", /src\/gateway\/socket\.ts/);
  assert.match(copy?.body ?? "", /does not add an expiry/);
  assert.doesNotMatch(copy?.body ?? "", /ETA|remaining/i);

  const next = settleClaim(project(), "cc1", "src/gateway/socket.ts", "lock");
  const mara = next.project.people[0]?.agents[0];
  const jonas = next.project.people[1]?.agents[0];
  assert.equal(mara?.claims.find((claim) => claim.path === "src/gateway/socket.ts")?.kind, "lock");
  assert.equal(jonas?.claims.some((claim) => claim.path === "src/gateway/socket.ts"), false);
  assert.equal(jonas?.claims.some((claim) => claim.path === "src/webhooks/retry.ts"), true);
});

test("leave releases only the acting claim", () => {
  const next = settleClaim(project(), "cc1", "src/gateway/socket.ts", "leave");
  const mara = next.project.people[0]?.agents[0];
  const jonas = next.project.people[1]?.agents[0];
  assert.equal(mara?.claims.some((claim) => claim.path === "src/gateway/socket.ts"), false);
  assert.equal(jonas?.claims.some((claim) => claim.path === "src/gateway/socket.ts"), true);
});

test("handoff and release retarget the task without moving file claims", () => {
  const handed = handoffTask(project(), "T-14", "cx-mara");
  assert.match(describeHandoff(project(), "T-14", "cx-mara")?.body ?? "", /File claims are not moved/);
  assert.equal(handed.project.tasks.find((task) => task.id === "T-14")?.ownerAgentId, "cx-mara");
  assert.equal(handed.project.people[0]?.agents[0]?.taskId, undefined);
  assert.equal(handed.project.people[0]?.agents[1]?.taskId, "T-14");
  assert.equal(handed.project.people[0]?.agents[0]?.claims.length, 2);

  const taken = takeTask(project(), "T-18", "cc1");
  assert.equal(taken.project.tasks.find((task) => task.id === "T-18")?.status, "in_progress");
  assert.match(taken.announcement, /No file claim is created/);

  const released = releaseTask(project(), "T-14");
  assert.equal(released.project.tasks.find((task) => task.id === "T-14")?.ownerAgentId, undefined);
  assert.equal(released.project.tasks.find((task) => task.id === "T-14")?.status, "waiting");
  assert.equal(released.project.people[0]?.agents[0]?.taskId, undefined);
  assert.equal(released.project.people[0]?.agents[0]?.claims.length, 2);
});

test("overview totals use the five sample projects only", () => {
  assert.deepEqual(overviewTotals(cloneProjects()), {
    projects: 5,
    activeAgents: 8,
    overlaps: 1,
    questions: 1,
  });
});

test("routine activity and diff stats use only recorded text", () => {
  assert.equal(isRoutineActivity("edit"), true);
  assert.equal(isRoutineActivity("lock"), true);
  assert.deepEqual(diffStat("+84 −0"), { added: "84", removed: "0" });
  assert.equal(diffStat("13:49"), null);
});
