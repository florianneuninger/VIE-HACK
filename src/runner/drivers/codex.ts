/** Codex, through its app server. */
import type { Leash, StepKind } from "../../shared/types.ts";
import { Peer, RpcError } from "../peer.ts";
import { ALLOW, ALWAYS, REFUSE, clip, firstLine, reminded, short, type Driver, type Events, type NewItem, type Outcome, type Setup } from "./driver.ts";


interface CodexItem {
  type: string;
  id: string;
  text?: string;
  command?: string;
  commandActions?: { type: string; command?: string; path?: string | null; name?: string; query?: string | null }[];
  aggregatedOutput?: string | null;
  exitCode?: number | null;
  status?: string;
  changes?: { path: string; diff: string; kind: { type: string } }[];
  server?: string;
  tool?: string;
  query?: string;
  error?: { message?: string } | null;
}

export interface CodexModel {
  id: string;
  displayName: string;
  isDefault: boolean;
  hidden: boolean;
}

/** "/bin/zsh -lc 'npm test'" reads better as "npm test". */
function plain(command: string): string {
  const match = /^\S*\/(?:ba|z|fi)?sh -l?c (?:"([\s\S]*)"|'([\s\S]*)'|([\s\S]*))$/.exec(command);
  return (match?.[1]?.replace(/\\(["$`\\])/g, "$1") ?? match?.[2]?.replaceAll(`'"'"'`, "'") ?? match?.[3] ?? command).trim();
}

function describe(folder: string, item: CodexItem): (Partial<NewItem> & { doing: string }) | null {
  if (item.type === "commandExecution") {
    const command = plain(item.command ?? "");
    const only = item.commandActions?.length === 1 ? item.commandActions[0] : undefined;
    if (only?.type === "read" && only.path) return { step: "read", label: short(folder, only.path), doing: `Reading ${short(folder, only.path)}` };
    if (only?.type === "search" && only.query) return { step: "search", label: only.query, doing: `Searching for ${firstLine(only.query, 50)}` };
    return { step: "run", label: command, doing: `Running ${firstLine(command, 60)}` };
  }
  if (item.type === "fileChange") {
    const paths = (item.changes ?? []).map((change) => short(folder, change.path));
    let added = 0;
    let removed = 0;
    for (const change of item.changes ?? []) {
      const whole = change.kind.type === "add" || change.kind.type === "delete";
      for (const row of change.diff.replace(/\n$/, "").split("\n")) {
        if (whole ? change.kind.type === "add" : row.startsWith("+") && !row.startsWith("+++")) added += 1;
        else if (whole ? change.kind.type === "delete" : row.startsWith("-") && !row.startsWith("---")) removed += 1;
      }
    }
    return { step: "edit", label: paths.join(", "), doing: `Editing ${paths[0] ?? "files"}`, added, removed };
  }
  if (item.type === "mcpToolCall") {
    const board = item.server === "crowd";
    const label = `${board ? "" : `${item.server} · `}${(item.tool ?? "").replaceAll("_", " ")}`;
    return { step: board ? "board" : "other", label, doing: board ? "Updating the board" : `Using ${label}` };
  }
  if (item.type === "webSearch") return { step: "web", label: item.query || "the web", doing: "Searching the web" };
  return null;
}

const policy = (leash: Leash) => (leash === "off" ? "never" : leash === "normal" ? "on-request" : "untrusted");

export async function openCodex(setup: Setup, events: Events): Promise<Driver> {
  let leash = setup.leash;
  let thread: string | null = null;
  let fresh = true;
  let turnId: string | null = null;
  let running: { done(outcome: Outcome): void; stopping: boolean; problem: string | null } | null = null;
  let model = setup.model;

  const finish = (outcome: Outcome) => {
    const current = running;
    running = null;
    turnId = null;
    current?.done(current.stopping ? { outcome: "stopped" } : outcome);
  };

  const step = (item: CodexItem, done: boolean): void => {
    const known = describe(setup.folder, item);
    if (!known) return;
    const { doing, ...rest } = known;
    const failed = done && (item.status === "failed" || item.status === "declined" || (typeof item.exitCode === "number" && item.exitCode !== 0));
    if (!done) events.doing(doing);
    events.item({
      id: item.id,
      kind: "step",
      ...rest,
      status: done ? (failed ? "failed" : "ok") : "running",
      output: done && rest.step === "run" && item.aggregatedOutput ? clip(item.aggregatedOutput) : done && failed ? item.error?.message : undefined,
    });
    if (done && (["edit", "run"] as (StepKind | undefined)[]).includes(rest.step)) events.touched();
  };

  const patches = new Map<string, CodexItem>();
  const peer = new Peer(["codex", "app-server"], setup.folder, {}, {
    closed: (reason) => finish({ outcome: "failed", error: reason }),
    notice(method, params) {
      // Codex can have helpers of its own, in threads of their own. What they say stays inside.
      if (thread && typeof params.threadId === "string" && params.threadId !== thread) return;
      const item = params.item as CodexItem | undefined;
      if (method === "turn/started") turnId = (params.turn as { id: string }).id;
      else if (method === "item/agentMessage/delta") events.delta(params.itemId as string, params.delta as string);
      else if (method === "item/started" && item) {
        if (item.type === "agentMessage") events.doing("Writing");
        else if (item.type === "reasoning") events.doing("Thinking");
        else {
          if (item.type === "fileChange") patches.set(item.id, item);
          step(item, false);
        }
      } else if (method === "item/completed" && item) {
        if (item.type === "agentMessage" && item.text?.trim()) events.item({ id: item.id, kind: "agent", text: item.text });
        else step(item, true);
      } else if (method === "turn/plan/updated") {
        const plan = (params.plan as { step: string; status: string }[]).map((entry) => ({
          text: entry.step,
          status: entry.status === "completed" ? ("done" as const) : entry.status === "inProgress" ? ("doing" as const) : ("todo" as const),
        }));
        events.item({ id: `plan-${thread}`, kind: "plan", plan });
      } else if (method === "error" && running && params.willRetry !== true) running.problem = readable((params.error as { message?: string } | undefined)?.message);
      else if (method === "turn/completed") {
        const done = params.turn as { status: string; error?: { message?: string } | null };
        if (done.status === "failed") finish({ outcome: "failed", error: readable(done.error?.message) ?? running?.problem ?? "Codex could not finish." });
        else if (done.status === "interrupted") finish({ outcome: "stopped" });
        else finish({ outcome: "ready" });
      }
    },
    async request(method, params) {
      if (method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval") {
        if (leash === "off") return { decision: "accept" };
        const edit = method.startsWith("item/fileChange");
        const patch = patches.get(params.itemId as string);
        const paths = (patch?.changes ?? []).map((change) => short(setup.folder, change.path));
        const holder = paths.map(events.holder).find(Boolean);
        if (holder) return { decision: "decline" };
        const reason = typeof params.reason === "string" && params.reason ? `\n\n${params.reason}` : "";
        const given = await events.ask({
          kind: "permission",
          title: edit ? (paths.length > 1 ? "Edit files" : "Edit a file") : "Run a command",
          detail: edit ? `${paths.join("\n")}${patch?.changes?.length === 1 ? `\n\n${clip(patch.changes[0]!.diff, 3000)}` : ""}${reason}` : `${plain((params.command as string | null) ?? "")}${reason}`,
          options: [ALLOW, ALWAYS, REFUSE],
          questions: [],
        });
        if (!given) return { decision: "cancel" };
        if (given.option === "no" && given.note && thread && turnId) {
          void peer.call("turn/steer", { threadId: thread, expectedTurnId: turnId, input: [{ type: "text", text: given.note, text_elements: [] }] }).catch(() => {});
        }
        return { decision: given.option === "yes" ? "accept" : given.option === "always" ? "acceptForSession" : "decline" };
      }
      if (method === "item/tool/requestUserInput") {
        const questions = params.questions as { id: string; header?: string; question: string; options?: { label: string; description?: string }[] | null }[];
        const given = await events.ask({
          kind: "question",
          title: questions[0]?.question ?? "A question",
          detail: null,
          options: [],
          questions: questions.map((item) => ({
            id: item.id,
            question: item.question,
            header: item.header,
            options: (item.options ?? []).map((option) => ({ id: option.label, label: option.label, help: option.description })),
          })),
        });
        return { answers: Object.fromEntries(Object.entries(given?.answers ?? {}).map(([id, answers]) => [id, { answers }])) };
      }
      // Codex asks before it uses a tool. The board's own tools are always fine.
      if (method === "mcpServer/elicitation/request") {
        const tool = params._meta as { tool_name?: string } | null;
        if (params.serverName === "crowd" || leash === "off") return { action: "accept", content: {}, _meta: null };
        const given = await events.ask({
          kind: "permission",
          title: `Use ${String(params.serverName)}`,
          detail: [params.message, tool?.tool_name].filter(Boolean).join("\n") || null,
          options: [ALLOW, REFUSE],
          questions: [],
        });
        return { action: given?.option === "yes" ? "accept" : given ? "decline" : "cancel", content: given?.option === "yes" ? {} : null, _meta: null };
      }
      throw new RpcError(`Not supported: ${method}`, -32601);
    },
  });

  try {
    await peer.call("initialize", { clientInfo: { name: "crowd_controll", title: "Crowd Controll", version: "2.0.0" }, capabilities: null }, 30_000);
    peer.tell("initialized");
    if (!model) {
      // The person's own default may be a model their plan no longer has.
      const { config } = await peer.call<{ config: { model?: string | null } }>("config/read", { cwd: setup.folder }, 10_000).catch(() => ({ config: {} as { model?: string } }));
      const { data } = await peer.call<{ data: CodexModel[] }>("model/list", {}, 20_000).catch(() => ({ data: [] as CodexModel[] }));
      if (data.length > 0 && !data.some((item) => item.id === config.model)) model = data.find((item) => item.isDefault)?.id ?? data[0]!.id;
    }
    const common = {
      cwd: setup.folder,
      model,
      approvalPolicy: policy(leash),
      sandbox: leash === "off" ? "danger-full-access" : "workspace-write",
      developerInstructions: setup.instructions,
      config: { "mcp_servers.crowd": { ...setup.board, startup_timeout_sec: 30, default_tools_approval_mode: "approve" } },
    };
    const opened = setup.session
      ? await peer.call<{ thread: { id: string } }>("thread/resume", { threadId: setup.session, ...common }, 60_000).catch(() => null)
      : null;
    thread = (opened ?? (await peer.call<{ thread: { id: string } }>("thread/start", common, 60_000))).thread.id;
    fresh = !opened;
    if (thread !== setup.session) events.session(thread);
  } catch (error) {
    peer.end();
    throw error;
  }

  return {
    send(text, earlier, files) {
      return new Promise<Outcome>((resolve) => {
        running = { done: resolve, stopping: false, problem: null };
        const message = fresh ? reminded(text, earlier) : text;
        fresh = false;
        peer
          .call("turn/start", {
            threadId: thread,
            input: [...files.flatMap(({ path, picture }) => (picture ? [{ type: "localImage", path }] : [])), { type: "text", text: message, text_elements: [] }],
            approvalPolicy: policy(leash),
            sandboxPolicy:
              leash === "off"
                ? { type: "dangerFullAccess" }
                : { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
          })
          .catch((error: Error) => finish({ outcome: "failed", error: readable(error.message) ?? error.message }));
      });
    },
    interrupt() {
      if (!running) return;
      running.stopping = true;
      if (turnId) void peer.call("turn/interrupt", { threadId: thread, turnId }, 5000).catch(() => finish({ outcome: "stopped" }));
      else finish({ outcome: "stopped" });
    },
    leash(next) {
      leash = next;
    },
    close() {
      if (running) running.stopping = true;
      peer.end();
    },
    gone: () => peer.over,
  };
}

/** Codex passes on raw JSON from the API. People want the sentence in it. */
function readable(message: string | undefined): string | null {
  if (!message) return null;
  try {
    const parsed = JSON.parse(message) as { error?: { message?: string }; message?: string };
    return parsed.error?.message ?? parsed.message ?? message;
  } catch {
    return message;
  }
}
