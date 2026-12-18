import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { ControlPlaneError } from "../control-plane/errors";
import { contextFromEnv, perform } from "../control-plane/perform";

const server = new McpServer({ name: "vie-hack", version: "0.1.0" });

async function run(op: string, input: Record<string, unknown>) {
  const fields = { ...input };
  delete fields.agentId;
  try {
    const result = await perform(contextFromEnv(), { op, ...fields });
    return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    if (!(error instanceof ControlPlaneError)) {
      console.error(error);
    }
    const text = error instanceof ControlPlaneError ? `${error.code}: ${error.message}` : "The control plane failed.";
    return { content: [{ type: "text" as const, text }], isError: true as const };
  }
}

server.registerTool(
  "delegate_task",
  {
    description:
      "Start one child agent with only `task`. Parent history is not copied. The child gets its own git worktree and branch, off the project's default branch. Keep `taskId` for task_status, task_cancel, and task_complete.",
    inputSchema: {
      task: z.string(),
      role: z.enum(["implementation", "research", "review", "design", "test", "general"]).optional(),
      kind: z.enum(["claude-code", "codex", "grok-build"]).optional(),
      title: z.string().optional(),
      mode: z.enum(["async", "wait"]).optional(),
      timeoutMs: z.number().optional(),
      clientRequestId: z.string().optional(),
    },
  },
  async (args) => run("delegate_task", args),
);

server.registerTool(
  "task_status",
  {
    description: "Read a delegation you started, or your own child delegation. `summary` is the child's result.",
    inputSchema: { taskId: z.string() },
  },
  async (args) => run("task_status", args),
);

server.registerTool(
  "task_cancel",
  {
    description: "Stop a child agent you started, and children it started. A finished delegation stays readable.",
    inputSchema: { taskId: z.string() },
  },
  async (args) => run("task_cancel", args),
);

server.registerTool(
  "task_complete",
  {
    description: "Finish your own delegation with a summary of what changed. Only the child agent can call this.",
    inputSchema: { taskId: z.string(), summary: z.string() },
  },
  async (args) => run("task_complete", args),
);

server.registerTool(
  "message_agent",
  {
    description:
      "Send one message to another agent on this project. The body is the whole message. Do not include your conversation history.",
    inputSchema: {
      toAgentId: z.string(),
      body: z.string(),
      files: z.array(z.string()).optional(),
    },
  },
  async (args) => run("message_agent", args),
);

server.registerTool(
  "read_messages",
  {
    description: "Read messages you sent or received.",
    inputSchema: { since: z.string().optional(), projectId: z.string().optional() },
  },
  async (args) => run("read_messages", args),
);

server.registerTool(
  "read_plan",
  {
    description: "Read the project plan: current tasks, next tasks whose dependencies are done, later tasks, and the agents on the project.",
    inputSchema: { projectId: z.string().optional() },
  },
  async (args) => run("read_plan", args),
);

server.registerTool(
  "update_plan",
  {
    description:
      "Change the shared plan. action is add, claim, release, hand, done, or edit. hand needs toAgentId. add needs title.",
    inputSchema: {
      action: z.enum(["add", "claim", "release", "hand", "done", "edit"]),
      taskId: z.string().optional(),
      title: z.string().optional(),
      needs: z.array(z.string()).optional(),
      toAgentId: z.string().optional(),
      projectId: z.string().optional(),
    },
  },
  async (args) => run("update_plan", args),
);

server.registerTool(
  "announce_claim",
  {
    description:
      "Announce files before editing them. A new claim is a warning. A file locked strict by someone else is refused. Overlap does not block.",
    inputSchema: {
      files: z.array(z.string()),
      projectId: z.string().optional(),
    },
  },
  async (args) => run("announce_claim", args),
);

server.registerTool(
  "resolve_conflict",
  {
    description:
      "Settle one shared file: take it, leave it, or lock it strict for yourself. After take or lock, only one agent holds it. A strict lock blocks take and lock until it expires.",
    inputSchema: {
      path: z.string(),
      action: z.enum(["take", "leave", "lock"]),
      projectId: z.string().optional(),
    },
  },
  async (args) => run("resolve_conflict", args),
);

server.registerTool(
  "list_conflicts",
  {
    description: "List files held by more than one active agent. blocked is true when one of them holds a strict lock.",
    inputSchema: { projectId: z.string().optional() },
  },
  async (args) => run("list_conflicts", args),
);

server.registerTool(
  "read_markdown",
  {
    description: "Read one markdown file. An agent reads it from its own worktree.",
    inputSchema: {
      path: z.string(),
      projectId: z.string().optional(),
    },
  },
  async (args) => run("read_markdown", args),
);

server.registerTool(
  "write_markdown",
  {
    description: "Write one markdown file in your worktree. The file is claimed first.",
    inputSchema: {
      path: z.string(),
      body: z.string(),
    },
  },
  async (args) => run("write_markdown", args),
);

server.registerTool(
  "attach_checkout",
  {
    description:
      "Point a project at a local git checkout. Worktrees are created from that checkout's default branch. A running agent cannot call this.",
    inputSchema: {
      localPath: z.string(),
      projectId: z.string().optional(),
    },
  },
  async (args) => run("attach_checkout", args),
);

server.registerTool(
  "register_agent",
  {
    description:
      "Open a worktree and branch for an agent, starting from the project's default branch. The agent does not edit the default branch. Pass task to launch the harness.",
    inputSchema: {
      employeeId: z.string(),
      kind: z.enum(["claude-code", "codex", "grok-build"]),
      projectId: z.string().optional(),
      task: z.string().optional(),
    },
  },
  async (args) => run("register_agent", args),
);

const transport = new StdioServerTransport();
await server.connect(transport);
