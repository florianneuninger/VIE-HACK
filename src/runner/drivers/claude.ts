/** Claude Code, through the same stream its SDK uses. */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Command, Gauge, Leash, StepKind } from "../../shared/types.ts";
import { agentEnv, endTree } from "../env.ts";
import { lines } from "../peer.ts";
import { ALLOW, ALWAYS, REFUSE, clip, firstLine, heldBy, isInside, planAsk, reminded, revise, short, type Driver, type Events, type LocalFile, type Manner, type Outcome, type Setup } from "./driver.ts";

type Json = Record<string, unknown>;
interface Block {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Json;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

const EDITS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const QUIET = new Set(["TodoWrite", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "AskUserQuestion", "ToolSearch", "ExitPlanMode", "EnterPlanMode"]);
/** While it plans, it keeps the plan in a file of its own. That is no change to the project. */
const PLAN_FILE = /[\\/]\.claude[\\/]plans[\\/][^\\/]+\.md$/;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (text(value) ? text(value).replace(/\n$/, "").split("\n").length : 0);

function describe(folder: string, name: string, input: Json): { step: StepKind; label: string; doing: string; added?: number; removed?: number } {
  const path = short(folder, text(input.file_path) || text(input.notebook_path) || text(input.path));
  switch (name) {
    case "Edit":
      return { step: "edit", label: path, doing: `Editing ${path}`, added: count(input.new_string), removed: count(input.old_string) };
    case "Write":
      return { step: "edit", label: path, doing: `Writing ${path}`, added: count(input.content) };
    case "MultiEdit":
    case "NotebookEdit":
      return { step: "edit", label: path, doing: `Editing ${path}` };
    case "Bash":
      return { step: "run", label: text(input.command), doing: firstLine(text(input.description) || `Running ${text(input.command)}`, 80) };
    case "Read":
      return { step: "read", label: path, doing: `Reading ${path}` };
    case "Grep":
    case "Glob":
      return { step: "search", label: text(input.pattern), doing: `Searching for ${firstLine(text(input.pattern), 50)}` };
    case "WebSearch":
      return { step: "web", label: text(input.query), doing: `Searching the web for ${firstLine(text(input.query), 50)}` };
    case "WebFetch":
      return { step: "web", label: text(input.url), doing: "Reading a web page" };
    case "Agent":
    case "Task":
      return { step: "other", label: text(input.description) || "Looking into something", doing: text(input.description) || "Looking into something" };
  }
  if (name.startsWith("mcp__crowd__")) {
    const tool = name.slice(12).replaceAll("_", " ");
    return { step: "board", label: tool, doing: "Updating the board" };
  }
  const label = name.replace(/^mcp__/, "").replaceAll("__", " · ").replaceAll("_", " ");
  return { step: "other", label, doing: `Using ${label}` };
}

const thousands = (tokens: number) => (tokens < 1000 ? String(tokens) : `${Math.round(tokens / 1000)}k`);

function output(content: unknown): string {
  if (typeof content === "string") return clip(content);
  if (!Array.isArray(content)) return "";
  return clip((content as Block[]).map((part) => part.text ?? "").filter(Boolean).join("\n"));
}

/** As its first answer lists them. */
export const claudeCommands = (list: { name: string; description?: string; argumentHint?: string }[] | undefined): Command[] =>
  (list ?? []).map(({ name, description, argumentHint }) => ({ name, about: firstLine(description ?? "", 160), ...(argumentHint?.trim() && { hint: argumentHint.trim() }) }));

const SERVER_STATES: Record<string, Gauge["servers"][number]["state"]> = { connected: "on", pending: "off", disabled: "off", "needs-auth": "login", failed: "failed" };
const LIMITS: Record<string, string> = { five_hour: "This session, 5 hours", seven_day: "This week", seven_day_opus: "This week, Opus", seven_day_sonnet: "This week, Sonnet" };

export async function openClaude(setup: Setup, events: Events): Promise<Driver> {
  // In a file only this user can read, because the process list is public.
  const config = join(setup.scratch, "mcp.json");
  await writeFile(config, JSON.stringify({ mcpServers: { crowd: { type: "stdio", ...setup.board } } }), { mode: 0o600 });

  let leash: Leash = setup.leash;
  let session = setup.session;
  let child: ChildProcess | null = null;
  let turn: { done(outcome: Outcome): void; stopping: boolean; text: string; earlier: string; files: LocalFile[] } | null = null;
  let manner: Manner = setup;
  /** What the running program was last set to. */
  let current = { model: "default", effort: null as string | null, planning: false };
  let commands: Command[] = [];
  /** Everything it said, by the ids it gives its messages. */
  const told = new Set<string>();
  const calls = new Map<string, { done(result: Json): void; fail(error: Error): void }>();
  let errors = "";
  let closed = false;
  /** What still runs in the background: commands, and helpers of its own. */
  let left: { task_type?: string }[] = [];
  /** Its last word is said, but its helpers are still at work. Their result starts it once more. */
  let waiting = false;
  /** Stopped by a person. It must not start again by itself. */
  let halted = false;
  const helpers = () => left.filter((task) => task.task_type !== "local_bash").length;

  /** Asks the program itself something, apart from the conversation. */
  const control = (request: Json) =>
    new Promise<Json>((done, fail) => {
      const id = randomUUID();
      calls.set(id, { done, fail });
      write({ type: "control_request", request_id: id, request });
    });
  const write = (message: Json) => child?.stdin?.write(`${JSON.stringify(message)}\n`);
  const finish = (outcome: Outcome) => {
    const current = turn;
    turn = null;
    waiting = false;
    halted = outcome.outcome === "stopped";
    current?.done(outcome);
  };
  /** Ends the program, and with it everything it left running. Its conversation can be picked up again. */
  const halt = () => {
    const mine = child;
    child = null;
    left = [];
    hangUp("Claude Code was stopped.");
    if (mine) endTree(mine);
  };
  /** Nobody is there to answer any more. */
  const hangUp = (reason: string) => {
    for (const call of calls.values()) call.fail(new Error(reason));
    calls.clear();
  };

  function start(): void {
    errors = "";
    left = [];
    const steps = new Map<string, ReturnType<typeof describe>>();
    let message = "";
    let writing: string[] = [];
    let part: string | null = null;
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
    args.push("--permission-prompt-tool", "stdio", "--permission-mode", manner.planning ? "plan" : "default", "--allowedTools", "mcp__crowd");
    args.push("--mcp-config", config, "--append-system-prompt", setup.instructions);
    current = { model: manner.model ?? "default", effort: manner.effort, planning: manner.planning };
    if (current.model !== "default") args.push("--model", current.model);
    if (current.effort) args.push("--effort", current.effort);
    const resumed = session !== null;
    if (session) args.push("--resume", session);
    const mine = spawn("claude", args, { cwd: setup.folder, env: agentEnv(), stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32" });
    child = mine;
    mine.stdin!.on("error", () => {});
    mine.stderr!.setEncoding("utf8").on("data", (chunk: string) => (errors = (errors + chunk).slice(-4000)));
    // Claude Code cleans up old conversations. Then a new one begins, with what was said in the old one.
    const forgotten = (reason: string): boolean => {
      if (!resumed || !turn || turn.stopping || !/No conversation found/i.test(reason)) return false;
      child = null;
      endTree(mine);
      session = null;
      say();
      return true;
    };
    const gone = (reason: string) => {
      if (child !== mine || forgotten(reason)) return;
      child = null;
      hangUp(reason);
      finish(turn?.stopping ? { outcome: "stopped" } : { outcome: "failed", error: reason });
    };
    mine.on("error", (error: NodeJS.ErrnoException) => gone(error.code === "ENOENT" ? "Claude Code is not installed on this computer." : error.message));
    mine.on("close", (code) => gone(errors.trim().split("\n").slice(-5).join("\n") || `Claude Code stopped (code ${code}).`));

    control({ subtype: "initialize", hooks: { PreToolUse: [{ matcher: "Edit|Write|MultiEdit|NotebookEdit", hookCallbackIds: ["locks"] }] } }).then(
      (result) => (commands = claudeCommands(result.commands as Parameters<typeof claudeCommands>[0])),
      () => {},
    );

    lines(mine.stdout!, (line) => {
      // The last words of a program that was ended are not about the turn that runs now.
      if (child !== mine) return;
      let event: Json;
      try {
        event = JSON.parse(line) as Json;
      } catch {
        return;
      }
      if (event.type === "control_response") {
        const { request_id, subtype, response, error } = event.response as { request_id: string; subtype: string; response?: Json; error?: string };
        const call = calls.get(request_id);
        calls.delete(request_id);
        return subtype === "success" ? call?.done(response ?? {}) : call?.fail(new Error(error || "Claude Code could not do that."));
      }
      if (event.type === "control_request") return void answer(event).catch((error: Error) => console.error("claude:", error.message));
      // What a helper inside Claude Code says stays inside.
      const nested = typeof event.parent_tool_use_id === "string";
      if (event.type === "system" && event.subtype === "init") {
        const id = text(event.session_id);
        if (id && id !== session) events.session((session = id));
        waiting = false;
        // Every turn begins like this, also those nobody asked for: something in the background is done.
        if (turn || closed) return;
        const done = halted ? null : events.again();
        if (done) turn = { done, stopping: false, text: "", earlier: "", files: [] };
        else halt();
      } else if (event.type === "system" && event.subtype === "status") {
        const planning = event.permissionMode === "plan";
        if (event.status === "compacting") events.doing("Summing up the conversation");
        // It can begin to plan by itself, and stops when someone said yes.
        if (typeof event.permissionMode === "string" && planning !== current.planning) events.planning((current.planning = planning));
      } else if (event.type === "system" && event.subtype === "compact_boundary") {
        const { pre_tokens: before, post_tokens: after } = (event.compact_metadata ?? {}) as { pre_tokens?: number; post_tokens?: number };
        events.item({ id: randomUUID(), kind: "note", text: `Summed up the conversation so far${before && after ? `, from ${thousands(before)} to ${thousands(after)} tokens` : ""}.` });
      } else if (event.type === "system" && event.subtype === "background_tasks_changed") {
        left = (event.tasks as typeof left | undefined) ?? [];
        // It should go on now. If it does not, this was all.
        if (waiting && helpers() === 0) {
          setTimeout(() => {
            if (waiting && helpers() === 0) finish({ outcome: "ready" });
          }, 10_000).unref();
        }
      } else if (event.type === "system" && event.subtype === "task_progress") {
        if (waiting && text(event.description)) events.doing(firstLine(text(event.description), 80));
      } else if (event.type === "stream_event" && !nested) {
        const news = event.event as { type: string; index?: number; message?: { id?: string }; content_block?: Block; delta?: { type: string; text?: string } };
        if (news.type === "message_start") {
          message = news.message?.id ?? randomUUID();
          writing = [];
          part = null;
        } else if (news.type === "content_block_start") {
          part = news.content_block?.type === "text" ? `${message}-${news.index}` : null;
          if (part) {
            writing.push(part);
            events.doing("Writing");
          } else if (news.content_block?.type === "thinking") events.doing(current.planning ? "Planning" : "Thinking");
        } else if (news.type === "content_block_delta" && news.delta?.type === "text_delta" && part) events.delta(part, news.delta.text ?? "");
      } else if (event.type === "assistant" && !nested) {
        // Once it has summed up the conversation, it repeats what it kept of it.
        const uuid = text(event.uuid);
        if (uuid && told.has(uuid)) return;
        told.add(uuid);
        for (const block of (event.message as { content: Block[] }).content) {
          if (block.type === "text") {
            // An empty one takes its id along, or the next text would show up twice.
            const id = (writing.shift() ?? uuid) || randomUUID();
            if (block.text?.trim()) events.item({ id, kind: "agent", text: block.text });
          }
          if (block.type !== "tool_use" || !block.id || !block.name) continue;
          if (block.name === "TodoWrite") {
            const todos = (block.input?.todos ?? []) as { content: string; status: string }[];
            events.item({
              id: `plan-${session}`,
              kind: "plan",
              plan: todos.map((todo) => ({ text: todo.content, status: todo.status === "completed" ? "done" : todo.status === "in_progress" ? "doing" : "todo" })),
            });
          }
          if (QUIET.has(block.name)) continue;
          if (EDITS.has(block.name) && PLAN_FILE.test(text(block.input?.file_path))) {
            events.doing("Writing the plan");
            continue;
          }
          const step = describe(setup.folder, block.name, block.input ?? {});
          steps.set(block.id, step);
          events.doing(step.doing);
          events.item({ id: block.id, kind: "step", status: "running", step: step.step, label: step.label, added: step.added, removed: step.removed });
        }
      } else if (event.type === "user" && !nested) {
        const content = (event.message as { content: Block[] | string }).content;
        for (const block of Array.isArray(content) ? content : []) {
          const step = block.type === "tool_result" && block.tool_use_id ? steps.get(block.tool_use_id) : undefined;
          if (!step) continue;
          steps.delete(block.tool_use_id!);
          const quiet = step.step === "read" || step.step === "edit" || step.step === "board";
          events.item({
            id: block.tool_use_id!,
            kind: "step",
            status: block.is_error ? "failed" : "ok",
            step: step.step,
            label: step.label,
            added: step.added,
            removed: step.removed,
            output: quiet && !block.is_error ? undefined : output(block.content) || undefined,
          });
          if (step.step === "edit" || step.step === "run" || step.step === "other") events.touched();
        }
      } else if (event.type === "result") {
        const problem = text(event.result) || ((event.errors as string[] | undefined) ?? []).join("\n") || "Claude Code could not finish.";
        if (turn?.stopping) {
          if (helpers() > 0) halt();
          finish({ outcome: "stopped" });
        } else if (!event.is_error && helpers() > 0) {
          waiting = true;
          events.doing(helpers() === 1 ? "Waiting for its helper" : `Waiting for ${helpers()} helpers`);
        } else if (!event.is_error) finish({ outcome: "ready" });
        else if (!forgotten(problem)) finish({ outcome: "failed", error: problem });
      }
    });

    async function answer(event: Json): Promise<void> {
      const request = event.request as { subtype: string; callback_id?: string; input?: Json; tool_name?: string; permission_suggestions?: Json[]; tool_use_id?: string };
      const reply = (response: Json) => {
        if (child === mine) write({ type: "control_response", response: { subtype: "success", request_id: event.request_id, response } });
      };
      if (request.subtype === "hook_callback") {
        const input = (request.input?.tool_input ?? {}) as Json;
        const path = short(setup.folder, text(input.file_path) || text(input.notebook_path));
        const holder = path ? events.holder(path) : null;
        if (!holder) return reply({});
        return reply({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: heldBy(path, holder) } });
      }
      if (request.subtype !== "can_use_tool") return reply({});
      const name = request.tool_name ?? "";
      const input = request.input ?? {};
      if (name === "AskUserQuestion") {
        const questions = (input.questions ?? []) as { question: string; header?: string; multiSelect?: boolean; options?: { label: string; description?: string }[] }[];
        const given = await events.ask({
          kind: "question",
          title: questions[0]?.question ?? "A question",
          detail: null,
          options: [],
          questions: questions.map((item) => ({
            id: item.question,
            question: item.question,
            header: item.header,
            multi: item.multiSelect,
            options: (item.options ?? []).map((option) => ({ id: option.label, label: option.label, help: option.description })),
          })),
        });
        if (!given) return reply({ behavior: "deny", message: "Nobody answered.", interrupt: true });
        return reply({ behavior: "allow", updatedInput: { ...input, answers: Object.fromEntries(Object.entries(given.answers ?? {}).map(([id, list]) => [id, list.join(", ")])) } });
      }
      if (name === "EnterPlanMode") return reply({ behavior: "allow", updatedInput: input });
      if (name === "ExitPlanMode") {
        // Nobody asked for this plan, and nobody wants to be asked.
        if (!manner.planning && leash === "off") return reply({ behavior: "allow", updatedInput: input });
        const plan = text(input.plan) || (await readFile(text(input.planFilePath), "utf8").catch(() => ""));
        const given = await events.ask(planAsk(plan || "It did not write its plan down. Look at what it says in the conversation."));
        if (!given) return reply({ behavior: "deny", message: "Nobody answered.", interrupt: true });
        if (given.option !== "yes") return reply({ behavior: "deny", message: revise(given.note) });
        manner = { ...manner, planning: false };
        return reply({ behavior: "allow", updatedInput: { ...input, plan: given.plan?.trim() || plan } });
      }
      const path = text(input.file_path) || text(input.notebook_path);
      if (current.planning && EDITS.has(name)) return reply({ behavior: "deny", message: "You are planning. Do not change files before the person has approved your plan." });
      const free = (leash === "off" && !current.planning) || (leash === "normal" && EDITS.has(name) && isInside(setup.folder, path));
      if (free) return reply({ behavior: "allow", updatedInput: input });
      const step = describe(setup.folder, name, input);
      const suggestions = (request.permission_suggestions ?? []).filter((item) => item.type !== "setMode");
      const given = await events.ask({
        kind: "permission",
        title: step.step === "edit" ? (isInside(setup.folder, path) ? "Edit a file" : "Edit a file outside its copy") : step.step === "run" ? "Run a command" : step.step === "web" ? "Open the web" : `Use ${step.label}`,
        detail: name === "Edit" ? `${step.label}\n\n- ${text(input.old_string).split("\n").join("\n- ")}\n+ ${text(input.new_string).split("\n").join("\n+ ")}` : step.label || JSON.stringify(input, null, 2),
        options: [ALLOW, ...(suggestions.length > 0 ? [ALWAYS] : []), REFUSE],
        questions: [],
      });
      if (!given) return reply({ behavior: "deny", message: "Nobody answered.", interrupt: true });
      if (given.option === "no") return reply({ behavior: "deny", message: given.note ? `The person said no: ${given.note}` : "The person said no. Find another way, or stop and explain what you need." });
      reply({
        behavior: "allow",
        updatedInput: input,
        ...(given.option === "always" ? { updatedPermissions: suggestions.map((item) => ({ ...item, destination: "session" })) } : {}),
      });
    }
  }

  /** Brings a program that is already running to how someone wants it now. */
  async function adjust(): Promise<void> {
    const model = manner.model ?? "default";
    if (model !== current.model) {
      await control({ subtype: "set_model", model });
      current.model = model;
    }
    if (manner.effort !== current.effort) {
      await control({ subtype: "apply_flag_settings", settings: { effortLevel: manner.effort } });
      current.effort = manner.effort;
    }
    if (manner.planning !== current.planning) {
      // Before it answers: its own news of this should not look like its own idea.
      current.planning = manner.planning;
      await control({ subtype: "set_permission_mode", mode: manner.planning ? "plan" : "default" });
    }
  }

  function say(): void {
    if (!turn) return;
    const message = session ? turn.text : reminded(turn.text, turn.earlier);
    if (!child) start();
    const pictures = turn.files.flatMap(({ picture }) => (picture ? [{ type: "image", source: { type: "base64", media_type: picture.type, data: picture.data } }] : []));
    write({ type: "user", message: { role: "user", content: [...pictures, { type: "text", text: message }] }, parent_tool_use_id: null, session_id: "" });
  }

  return {
    send(message, earlier, files, wanted) {
      return new Promise<Outcome>((resolve) => {
        if (closed) return resolve({ outcome: "stopped" });
        turn = { done: resolve, stopping: false, text: message, earlier, files };
        halted = false;
        manner = wanted;
        const mine = turn;
        if (!child) return say();
        // One that cannot be adjusted is started again, and picks up the conversation.
        adjust().catch(halt).then(() => {
          if (turn !== mine) return;
          if (mine.stopping) finish({ outcome: "stopped" });
          else say();
        });
      });
    },
    interrupt() {
      if (!turn) return;
      turn.stopping = true;
      if (waiting) {
        halt();
        return finish({ outcome: "stopped" });
      }
      const mine = child;
      write({ type: "control_request", request_id: randomUUID(), request: { subtype: "interrupt" } });
      setTimeout(() => {
        if (turn?.stopping && mine && child === mine) endTree(mine);
      }, 6000).unref();
    },
    leash(next) {
      leash = next;
    },
    close() {
      closed = true;
      if (turn) turn.stopping = true;
      if (child) endTree(child);
    },
    leftover: () => left.length > 0,
    commands: () => commands,
    async aside(question) {
      if (!child) start();
      const { response } = await control({ subtype: "side_question", question });
      return text(response) || "Claude Code had no answer to that.";
    },
    async gauge() {
      if (!child) start();
      const [context, usage, servers] = await Promise.all([control({ subtype: "get_context_usage" }), control({ subtype: "get_usage" }).catch(() => ({}) as Json), control({ subtype: "mcp_status" }).catch(() => ({}) as Json)]);
      const parts = (context.categories ?? []) as { name: string; tokens: number; kind?: string }[];
      const limits = (usage.rate_limits ?? {}) as Record<string, { utilization?: number; resets_at?: string | null } | null>;
      return {
        context:
          typeof context.totalTokens === "number" && typeof context.maxTokens === "number"
            ? { used: context.totalTokens, max: context.maxTokens, parts: parts.filter((item) => item.kind === "used" && item.tokens > 0).map((item) => ({ label: item.name, tokens: item.tokens })) }
            : null,
        limits: Object.entries(LIMITS).flatMap(([id, label]) => (typeof limits[id]?.utilization === "number" ? [{ label, percent: limits[id].utilization, resets: limits[id].resets_at ?? null }] : [])),
        servers: ((servers.mcpServers ?? []) as { name: string; status: string }[]).map((item) => ({ name: item.name.replace(/^plugin:/, "").replaceAll(":", " · "), state: SERVER_STATES[item.status] ?? "off" })),
      };
    },
  };
}
