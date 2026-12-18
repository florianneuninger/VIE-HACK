/**
 * `npm run demo:seed`: replace the local board with a working demo.
 *
 * It makes a real git repository (relay-server) with code and tests, two teammates whose
 * agents have real worktrees and claims, and a plan with dependencies. Every change goes
 * through the same ops an agent uses, so an agent you start from the app can take a task,
 * claim files, and run into the teammate's claim on the socket gateway.
 *
 * The old board is copied next to it first. Env: VIE_DATA_PATH, VIE_DEMO_REPO.
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { contextFromEnv, perform } from "@/src/control-plane/perform";
import { vieHome } from "@/src/control-plane/paths";
import type { PlaneState } from "@/src/control-plane/types";

const ctx = contextFromEnv();
const dataPath = ctx.dataPath;
const repo = process.env.VIE_DEMO_REPO ?? path.join(vieHome(), "demo", "relay-server");
const vieHackRepo = path.resolve(process.cwd());

const files: Record<string, string> = {
  "package.json": `${JSON.stringify(
    { name: "relay-server", version: "0.1.0", private: true, type: "module", scripts: { test: "node --test", start: "node src/server.js" } },
    null,
    2,
  )}\n`,
  "README.md": `# relay-server

A small realtime relay. Clients connect over a socket, join rooms, and get every message sent to that room.
Stripe webhooks are checked and forwarded to the \`billing\` room.

- \`src/gateway/socket.js\`: connections, join and leave
- \`src/gateway/router.js\`: rooms and fan-out
- \`src/webhooks/stripe.js\`: webhook signature check
- \`npm test\` runs the tests in \`test/\`
`,
  "SPEC.md": `# Spec

## Gateway

A client connects, sends \`{ "type": "join", "room": "<name>" }\`, and then receives every message sent to that room.
A client that sends nothing for 30 seconds should get a ping. Two missed pings close the connection.

## Webhooks

Stripe events are accepted only with a valid \`stripe-signature\` header and are forwarded to the \`billing\` room.
`,
  "src/gateway/router.js": `/** Rooms and fan-out. */
export class Router {
  constructor() {
    this.rooms = new Map();
  }

  join(room, client) {
    if (!this.rooms.has(room)) this.rooms.set(room, new Set());
    this.rooms.get(room).add(client);
  }

  leave(room, client) {
    this.rooms.get(room)?.delete(client);
  }

  /** Sends to every client in the room. Returns how many got it. */
  publish(room, message) {
    const clients = this.rooms.get(room) ?? new Set();
    for (const client of clients) client.send(JSON.stringify(message));
    return clients.size;
  }
}
`,
  "src/gateway/socket.js": `import { Router } from "./router.js";

/** One connected client. \`send\` is whatever the transport gives us. */
export function createGateway(router = new Router()) {
  return {
    router,
    connect(client) {
      return {
        receive(raw) {
          const message = JSON.parse(raw);
          if (message.type === "join") router.join(message.room, client);
          if (message.type === "leave") router.leave(message.room, client);
          if (message.type === "send") router.publish(message.room, message.body);
        },
        close() {
          for (const room of router.rooms.keys()) router.leave(room, client);
        },
      };
    },
    // TODO: heartbeat pings, see SPEC.md
  };
}
`,
  "src/webhooks/stripe.js": `/** Forwards a Stripe event to the billing room. Signature check is still missing. */
export function handleStripe(router, headers, body) {
  if (!headers["stripe-signature"]) return { status: 400 };
  router.publish("billing", JSON.parse(body));
  return { status: 200 };
}
`,
  "src/server.js": `import { createGateway } from "./gateway/socket.js";

const gateway = createGateway();
console.log("relay-server ready with", gateway.router.rooms.size, "rooms");
`,
  "test/router.test.js": `import assert from "node:assert/strict";
import test from "node:test";
import { Router } from "../src/gateway/router.js";

test("a message reaches everyone in the room", () => {
  const router = new Router();
  const got = [];
  const client = { send: (text) => got.push(text) };
  router.join("lobby", client);
  assert.equal(router.publish("lobby", { hi: 1 }), 1);
  assert.deepEqual(got, ['{"hi":1}']);
});
`,
};

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

async function op<T = unknown>(body: Record<string, unknown>): Promise<T> {
  return (await perform(ctx, body)) as T;
}

async function main() {
  // 1. The demo repository.
  if (existsSync(repo)) {
    const listed = git(repo, "worktree", "list", "--porcelain");
    for (const line of listed.split("\n")) {
      const dir = line.startsWith("worktree ") ? line.slice("worktree ".length) : null;
      if (dir && path.resolve(dir) !== path.resolve(repo)) git(repo, "worktree", "remove", "--force", dir);
    }
    await rm(repo, { recursive: true, force: true });
  }
  await mkdir(repo, { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(repo, name)), { recursive: true });
    await writeFile(path.join(repo, name), body, "utf8");
  }
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", ".");
  git(repo, "-c", "user.name=Crowd Controll", "-c", "user.email=demo@localhost", "commit", "-q", "-m", "Start relay-server.");

  // 2. A fresh board with the team. The old one is kept next to it.
  await mkdir(path.dirname(dataPath), { recursive: true });
  if (existsSync(dataPath)) {
    const backup = `${dataPath}.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`;
    await copyFile(dataPath, backup);
    console.log(`Old board kept at ${backup}`);
  }
  const empty: PlaneState = {
    employees: [
      { id: "emp_alex", name: "Alex", handle: "Alex-saldo" },
      { id: "emp_florian", name: "Florian Neuninger", handle: "florianneuninger" },
      { id: "emp_jonas", name: "Jonas Berger", handle: "jonas-b" },
    ],
    projects: [],
    agents: [],
    claims: [],
    tasks: [],
    events: [],
    handoffs: [],
    pullRequestOverlaps: [],
    delegations: [],
    messages: [],
  };
  await writeFile(dataPath, `${JSON.stringify(empty, null, 2)}\n`, "utf8");
  await op({ op: "save_profile", name: "Alex", handle: "Alex-saldo" });

  // 3. Projects from real checkouts.
  const relay = await op<{ project: { id: string } }>({ op: "add_project", localPath: repo });
  const projectId = relay.project.id;
  if (existsSync(path.join(vieHackRepo, ".git"))) await op({ op: "add_project", localPath: vieHackRepo });

  // 4. Teammates with their own worktrees. No process is started for them.
  const florian = await op<{ agent: { id: string; worktree: string } }>({ op: "register_agent", projectId, employeeId: "emp_florian", kind: "claude-code" });
  const jonas = await op<{ agent: { id: string; worktree: string } }>({ op: "register_agent", projectId, employeeId: "emp_jonas", kind: "codex" });
  // Your own agent, so the demo opens on a conflict you can settle and an agent you can talk to.
  const mine = await op<{ agent: { id: string } }>({ op: "register_agent", projectId, employeeId: "emp_alex", kind: "claude-code" });
  const f = florian.agent.id;
  const j = jonas.agent.id;
  const a = mine.agent.id;

  // 5. The plan: stages through dependencies.
  const tasks: Array<{ id: string; title: string; needs?: string[] }> = [
    { id: "T-1", title: "Set up the server skeleton" },
    { id: "T-2", title: "Route messages by room in the router", needs: ["T-1"] },
    { id: "T-3", title: "Verify Stripe webhook signatures", needs: ["T-1"] },
    { id: "T-4", title: "Add heartbeat pings to the socket gateway (src/gateway/socket.js, see SPEC.md)", needs: ["T-1"] },
    { id: "T-5", title: "Rate-limit reconnects per client", needs: ["T-4"] },
    { id: "T-6", title: "Load test 1k sockets", needs: ["T-2", "T-4"] },
    { id: "T-7", title: "Document the gateway protocol in SPEC.md", needs: ["T-2"] },
  ];
  for (const task of tasks) {
    await op({ op: "update_plan", action: "add", agentId: f, projectId, taskId: task.id, title: task.title, ...(task.needs ? { needs: task.needs } : {}) });
  }
  await op({ op: "update_plan", action: "claim", agentId: f, projectId, taskId: "T-1" });
  await op({ op: "update_plan", action: "done", agentId: f, projectId, taskId: "T-1" });
  await op({ op: "update_plan", action: "claim", agentId: f, projectId, taskId: "T-2" });
  await op({ op: "update_plan", action: "claim", agentId: j, projectId, taskId: "T-3" });

  // 6. Claims. Florian also holds the socket gateway, so taking T-4 runs into his claim.
  await op({ op: "announce_claim", agentId: f, projectId, files: ["src/gateway/router.js", "src/gateway/socket.js"] });
  await op({ op: "announce_claim", agentId: j, projectId, files: ["src/webhooks/stripe.js"] });
  // The conflict to show off: you and Florian both hold socket.js. Take it, leave it, or lock it.
  await op({ op: "announce_claim", agentId: a, projectId, files: ["src/gateway/socket.js", "SPEC.md"] });
  await op({
    op: "message_agent",
    agentId: j,
    toAgentId: f,
    projectId,
    body: "Stripe events go to the billing room through router.publish. Please keep that signature while you add rooms.",
    files: ["src/gateway/router.js"],
  });

  // 7. Some real work in the teammates' worktrees, so their branches have commits.
  await writeFile(
    path.join(florian.agent.worktree, "src/gateway/router.js"),
    `${files["src/gateway/router.js"]}\nexport function roomNames(router) {\n  return [...router.rooms.keys()].sort();\n}\n`,
    "utf8",
  );
  git(florian.agent.worktree, "-c", "user.name=Florian Neuninger", "-c", "user.email=florian@localhost", "commit", "-qam", "List room names.");

  // The teammates are working.
  const state = JSON.parse(await import("node:fs/promises").then((fs) => fs.readFile(dataPath, "utf8"))) as PlaneState;
  state.agents = state.agents.map((agent) =>
    agent.id === f || agent.id === j || agent.id === a
      ? { ...agent, status: "active", ...(agent.id === a ? { harnessId: "claude-code", harnessLabel: "Claude Code" } : {}) }
      : agent,
  );
  await writeFile(dataPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");

  console.log(`Demo repository: ${repo}`);
  console.log(`Board: ${dataPath}`);
  console.log(`Project ${projectId}: Florian (${f}) on T-2, Jonas (${j}) on T-3. T-4 is open and touches Florian's socket.js claim.`);
  console.log(`Your agent ${a} shares src/gateway/socket.js with Florian: open relay-server and settle it with Take, Leave or Lock.`);
  console.log("Then tell your agent in the chat to take T-4.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
