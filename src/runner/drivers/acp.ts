/** Any agent that speaks the Agent Client Protocol: Antigravity, Grok Build, OpenCode, Gemini CLI, Cursor… */
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Command, StepKind } from "../../shared/types.ts";
import { Peer, RpcError } from "../peer.ts";
import { clip, firstLine, heldBy, isInside, reminded, short, withPlan, type Driver, type Events, type Outcome, type Setup } from "./driver.ts";

type Json = Record<string, unknown>;

interface ToolCall {
  toolCallId: string;
  title?: string | null;
  kind?: string | null;
  status?: string | null;
  content?: { type: string; content?: { type: string; text?: string }; path?: string; oldText?: string | null; newText?: string }[] | null;
  locations?: { path: string }[] | null;
  rawInput?: unknown;
}

interface ConfigOption {
  id: string;
  category?: string | null;
  type: string;
  currentValue?: string;
  options?: ({ value: string; name: string } | { options: { value: string; name: string }[] })[];
}

const KINDS: Record<string, StepKind> = { read: "read", edit: "edit", delete: "edit", move: "edit", search: "search", execute: "run", fetch: "web" };
const DOING: Record<StepKind, string> = { read: "Reading", edit: "Editing", search: "Searching", run: "Running", web: "Opening", board: "Updating the board", other: "Using" };

/** The protocol has no plans to approve. So it is asked for one, and held to it. */
const PLAN_FIRST = "Make a plan first. Look around as much as you need, but do not change any files, and run nothing that changes something. End with the whole plan as your last message, in Markdown. A person reads it and decides.";
const NOT_YET = "You are planning. Do not change files before the person has approved your plan.";

export function openAcp(command: string[], login: string | null) {
  return async (setup: Setup, events: Events): Promise<Driver> => {
    let leash = setup.leash;
    let session: string | null = null;
    let running: { done(outcome: Outcome): void; stopping: boolean } | null = null;
    /** Old messages come again while a conversation is loaded. */
    let replaying = false;
    let writing: { id: string; text: string } | null = null;
    let planning = false;
    /** The last thing it said in full. */
    let said = "";
    let commands: Command[] = [];
    let model = setup.model;
    const tools = new Map<string, ToolCall>();
    /** Files a person just allowed to change. */
    const granted = new Set<string>();

    const flush = () => {
      if (writing?.text.trim()) events.item({ id: writing.id, kind: "agent", text: (said = writing.text) });
      writing = null;
    };
    const finish = (outcome: Outcome) => {
      flush();
      const current = running;
      running = null;
      current?.done(current.stopping ? { outcome: "stopped" } : outcome);
    };

    const show = (call: ToolCall) => {
      const title = (call.title ?? "").replaceAll("`", "");
      const board = /crowd/i.test(title) && /read_board|add_tasks|update_task|claim_files|release_files|message_agent|start_helper|ask_person/.test(title);
      const kind = board ? "board" : (KINDS[call.kind ?? ""] ?? "other");
      const path = call.locations?.[0]?.path ?? call.content?.find((part) => part.type === "diff")?.path;
      const label = kind === "board" ? title.replace(/^.*?crowd\W*/i, "").replaceAll("_", " ") || "the board" : (kind === "edit" || kind === "read") && path ? short(setup.folder, path) : title || "a tool";
      let added: number | undefined;
      let removed: number | undefined;
      for (const part of call.content ?? []) {
        if (part.type !== "diff") continue;
        const before = (part.oldText ?? "").split("\n");
        const after = (part.newText ?? "").split("\n");
        const old = new Set(before);
        const fresh = new Set(after);
        added = (added ?? 0) + after.filter((row) => !old.has(row)).length;
        removed = (removed ?? 0) + (part.oldText ? before.filter((row) => !fresh.has(row)).length : 0);
      }
      const done = call.status === "completed" || call.status === "failed";
      const output = (call.content ?? []).map((part) => part.content?.text ?? "").filter(Boolean).join("\n");
      if (!done) events.doing(kind === "board" ? DOING.board : `${DOING[kind]} ${firstLine(label, 60)}`);
      events.item({
        id: call.toolCallId,
        kind: "step",
        step: kind,
        label,
        added,
        removed,
        status: call.status === "completed" ? "ok" : call.status === "failed" ? "failed" : "running",
        output: done && (kind === "run" || call.status === "failed") && output ? clip(output) : undefined,
      });
      if (done && kind !== "read" && kind !== "search") events.touched();
    };

    const peer = new Peer(command, setup.folder, {}, {
      closed: (reason) => finish({ outcome: "failed", error: reason }),
      notice(method, params) {
        if (method !== "session/update") return;
        const update = params.update as Json & { sessionUpdate: string };
        if (update.sessionUpdate === "available_commands_update") {
          commands = (update.availableCommands as { name: string; description?: string; input?: { hint?: string } | null }[]).map(({ name, description, input }) => ({ name: name.replace(/^\//, ""), about: firstLine(description ?? "", 160), ...(input?.hint && { hint: input.hint }) }));
          return;
        }
        if (replaying) return;
        const kind = update.sessionUpdate;
        if (kind === "agent_message_chunk") {
          const content = update.content as { type: string; text?: string };
          if (content.type !== "text" || !content.text) return;
          if (!writing) {
            writing = { id: randomUUID(), text: "" };
            events.doing("Writing");
          }
          writing.text += content.text;
          events.delta(writing.id, content.text);
          return;
        }
        if (kind === "agent_thought_chunk") return events.doing("Thinking");
        if (kind === "tool_call" || kind === "tool_call_update") {
          flush();
          const call = update as unknown as ToolCall;
          const before = tools.get(call.toolCallId);
          const merged = { ...before, ...Object.fromEntries(Object.entries(call).filter(([, value]) => value !== null && value !== undefined)) } as ToolCall;
          tools.set(call.toolCallId, merged);
          return show(merged);
        }
        if (kind === "plan") {
          const entries = update.entries as { content: string; status: string }[];
          events.item({
            id: `plan-${session}`,
            kind: "plan",
            plan: entries.map((entry) => ({ text: entry.content, status: entry.status === "completed" ? "done" : entry.status === "in_progress" ? "doing" : "todo" })),
          });
        }
      },
      async request(method, params) {
        if (method === "session/request_permission") {
          const call = { ...tools.get((params.toolCall as ToolCall).toolCallId), ...(params.toolCall as ToolCall) };
          const options = params.options as { optionId: string; name: string; kind: string }[];
          const pick = (kind: string) => options.find((option) => option.kind === kind);
          const select = (option: { optionId: string } | undefined) => ({ outcome: option ? { outcome: "selected", optionId: option.optionId } : { outcome: "cancelled" } });
          const paths = (call.locations ?? []).map((location) => location.path);
          const edits = KINDS[call.kind ?? ""] === "edit";
          if (edits && paths.some((path) => events.holder(short(setup.folder, path)))) return select(pick("reject_once") ?? pick("reject_always"));
          if (edits && planning) return select(pick("reject_once") ?? pick("reject_always"));
          const board = /crowd/i.test(call.title ?? "") && /_(board|tasks?|files|agent|helper|person)\b/.test(call.title ?? "");
          const inside = paths.length > 0 && paths.every((path) => isInside(setup.folder, path));
          if ((leash === "off" && !planning) || board || (leash === "normal" && edits && inside)) {
            const yes = pick("allow_once") ?? pick("allow_always");
            if (yes) return select(yes);
          }
          const raw = call.rawInput as { command?: string | string[] } | undefined;
          const shell = Array.isArray(raw?.command) ? raw.command.join(" ") : raw?.command;
          const diff = call.content?.find((part) => part.type === "diff");
          const given = await events.ask({
            kind: "permission",
            title: edits ? "Edit a file" : KINDS[call.kind ?? ""] === "run" ? "Run a command" : KINDS[call.kind ?? ""] === "web" ? "Open the web" : "Use a tool",
            detail: shell ?? (diff ? `${short(setup.folder, diff.path ?? "")}\n\n${clip((diff.newText ?? "").split("\n").map((row) => `+ ${row}`).join("\n"), 2000)}` : (call.title ?? null)),
            options: options.map((option) => ({
              id: option.optionId,
              label: option.kind === "allow_once" ? "Allow" : option.kind === "allow_always" ? "Always allow" : option.kind === "reject_once" ? "Don't" : option.name,
              help: option.kind === "allow_always" ? option.name : undefined,
              tone: option.kind === "allow_once" ? "yes" : option.kind.startsWith("reject") ? "no" : undefined,
            })),
            questions: [],
          });
          if (edits && options.find((option) => option.optionId === given?.option)?.kind.startsWith("allow")) for (const path of paths) granted.add(resolve(setup.folder, path));
          return given?.option ? { outcome: { outcome: "selected", optionId: given.option } } : { outcome: { outcome: "cancelled" } };
        }
        if (method === "fs/read_text_file") {
          const path = resolve(setup.folder, params.path as string);
          const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
            // Agents look at a file before they create it. They know this code, and take anything else for a real problem.
            throw error.code === "ENOENT" ? new RpcError(`Resource not found: ${params.path as string}`, -32002) : error;
          });
          if (typeof params.line !== "number" && typeof params.limit !== "number") return { content: text };
          const from = Math.max(0, ((params.line as number | undefined) ?? 1) - 1);
          return { content: text.split("\n").slice(from, typeof params.limit === "number" ? from + params.limit : undefined).join("\n") };
        }
        if (method === "fs/write_text_file") {
          const path = resolve(setup.folder, params.path as string);
          if (!isInside(setup.folder, path)) throw new RpcError("Stay inside the project folder.", -32000);
          if (planning) throw new RpcError(NOT_YET, -32000);
          const holder = events.holder(short(setup.folder, path));
          if (holder) throw new RpcError(heldBy(short(setup.folder, path), holder), -32000);
          // Not every agent asks before it writes. On a short leash, this is where it has to.
          if (leash === "short" && !granted.delete(path)) {
            const before = await readFile(path, "utf8").catch(() => "");
            const old = new Set(before.split("\n"));
            const added = (params.content as string).split("\n").filter((row) => !old.has(row));
            const given = await events.ask({
              kind: "permission",
              title: "Edit a file",
              detail: `${short(setup.folder, path)}\n\n${clip(added.map((row) => `+ ${row}`).join("\n"), 2000)}`,
              options: [
                { id: "yes", label: "Allow", tone: "yes" },
                { id: "no", label: "Don't", tone: "no" },
              ],
              questions: [],
            });
            if (given?.option !== "yes") throw new RpcError(`The person said no to this change.${given?.note ? ` They say: ${given.note}` : ""}`, -32000);
          }
          await writeFile(path, params.content as string);
          events.touched();
          return {};
        }
        throw new RpcError(`Not supported: ${method}`, -32601);
      },
    });

    /** It can take pictures along with a message. */
    let sees = false;
    const servers = [{ name: "crowd", command: setup.board.command, args: setup.board.args, env: Object.entries(setup.board.env).map(([name, value]) => ({ name, value })) }];
    let fresh = true;
    let pickModel: ((value: string) => Promise<void>) | null = null;
    try {
      const hello = await peer.call<{ protocolVersion?: number; agentCapabilities?: { loadSession?: boolean; promptCapabilities?: { image?: boolean } | null; sessionCapabilities?: { resume?: object | null } | null } }>(
        "initialize",
        {
          protocolVersion: 1,
          clientInfo: { name: "crowd-controll", title: "Crowd Controll", version: "2.0.0" },
          clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
        },
        60_000,
      );
      // An agent answers with the version it wants to speak. This is the only one known here.
      if (hello.protocolVersion !== undefined && hello.protocolVersion !== 1) throw new Error("This version of the agent speaks a newer protocol than Crowd Controll. Update Crowd Controll.");
      sees = hello.agentCapabilities?.promptCapabilities?.image === true;
      let options: ConfigOption[] | null | undefined;
      // "load" tells the whole conversation again, "resume" just carries on. Not every agent has both.
      const back = hello.agentCapabilities?.sessionCapabilities?.resume ? "session/resume" : hello.agentCapabilities?.loadSession ? "session/load" : null;
      if (setup.session && back) {
        replaying = true;
        const loaded = await peer
          .call<{ configOptions?: ConfigOption[] | null } | null>(back, { sessionId: setup.session, cwd: setup.folder, mcpServers: servers }, 60_000)
          .then((result) => result ?? {}, () => null);
        replaying = false;
        if (loaded) {
          session = setup.session;
          options = loaded.configOptions;
          fresh = false;
        }
      }
      if (!session) {
        const made = await peer.call<{ sessionId: string; configOptions?: ConfigOption[] | null }>("session/new", { cwd: setup.folder, mcpServers: servers }, 90_000);
        session = made.sessionId;
        options = made.configOptions;
        events.session(session);
      }
      const choice = options?.find((option) => option.category === "model" || option.id === "model");
      if (choice) pickModel = (value) => peer.call("session/set_config_option", { sessionId: session, configId: choice.id, value }, 20_000).then(() => {}, (error: Error) => events.item({ id: randomUUID(), kind: "note", text: `It stays on its model: ${error.message}` }));
      if (setup.model && choice?.currentValue !== setup.model) await pickModel?.(setup.model);
    } catch (error) {
      peer.end();
      // -32000 is how this protocol says "sign in first".
      if (error instanceof RpcError && error.code === -32000) throw new Error(`Sign in first${login ? `. Run \`${login}\` on this computer` : ""}. (${error.message})`);
      throw error;
    }

    const turn = (text: string, along: unknown[]) =>
      new Promise<{ outcome: Outcome; plan: string }>((resolve) => {
        said = "";
        running = { done: (outcome) => resolve({ outcome, plan: said }), stopping: false };
        const prompt = [...along, { type: "text", text }];
        peer.call<{ stopReason: string }>("session/prompt", { sessionId: session, prompt }).then(
          ({ stopReason }) => {
            if (stopReason === "cancelled") finish({ outcome: "stopped" });
            else if (stopReason === "refusal") finish({ outcome: "failed", error: "The model declined to work on this." });
            else if (stopReason === "end_turn") finish({ outcome: "ready" });
            else finish({ outcome: "failed", error: "It ran out of room for this turn. Send “continue” to carry on." });
          },
          (error: Error) => finish({ outcome: "failed", error: error.message }),
        );
      });

    return {
      async send(text, earlier, files, manner) {
        if (manner.model && manner.model !== model) await pickModel?.((model = manner.model));
        const message = fresh ? `${setup.instructions}\n\n---\n\n${reminded(text, earlier)}` : text;
        fresh = false;
        // Without this, the text still says where they are.
        const pictures = sees ? files.flatMap(({ picture }) => (picture ? [{ type: "image", mimeType: picture.type, data: picture.data }] : [])) : [];
        planning = manner.planning;
        if (!planning) return (await turn(message, pictures)).outcome;
        return withPlan(events, message, (words, still) => {
          planning = still;
          return turn(still ? `${PLAN_FIRST}\n\n---\n\n${words}` : words, pictures.splice(0));
        });
      },
      interrupt() {
        if (!running) return;
        running.stopping = true;
        peer.tell("session/cancel", { sessionId: session });
        const current = running;
        setTimeout(() => {
          if (running === current) finish({ outcome: "stopped" });
        }, 8000).unref();
      },
      leash(next) {
        leash = next;
      },
      close() {
        if (running) running.stopping = true;
        peer.end();
      },
      gone: () => peer.over,
      commands: () => commands,
    };
  };
}
