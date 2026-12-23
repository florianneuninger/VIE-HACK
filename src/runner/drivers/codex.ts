/** Codex, through its app server. */
import { commandIn } from "../../shared/commands.ts";
import type { Command, Gauge, Leash, StepKind } from "../../shared/types.ts";
import { Peer, RpcError } from "../peer.ts";
import { ALLOW, ALWAYS, REFUSE, clip, firstLine, reminded, short, withPlan, type Driver, type Events, type Manner, type NewItem, type Outcome, type Setup } from "./driver.ts";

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
  supportedReasoningEfforts?: { reasoningEffort: string }[];
}

interface Skill {
  name: string;
  description: string;
  shortDescription?: string;
  path: string;
  enabled: boolean;
}

/** Its own terminal has these built in. Here they are a request each. */
const BUILT_IN: Command[] = [
  { name: "review", about: "Looks for mistakes in what was changed", hint: "<what to look at>" },
  { name: "init", about: "Writes an AGENTS.md with what agents should know about this project" },
];
const INIT = "Write a file called AGENTS.md for this repository: a short guide for agents and people who work on it. Look at the code first. Cover how the project is laid out, how to build, run and test it, the style of the code, and anything that is easy to get wrong. If there is one already, improve it.";
const SIDEWAYS = "This is a question on the side, while the work goes on elsewhere. Answer it briefly, from what you know of this conversation and the project. Do not carry on with the task, and change nothing.";

export const codexCommands = (skills: Skill[]): Command[] => [...BUILT_IN, ...skills.filter((skill) => skill.enabled && !BUILT_IN.some((item) => item.name === skill.name.toLowerCase())).map((skill) => ({ name: skill.name.toLowerCase(), about: firstLine(skill.shortDescription || skill.description, 160) }))];

/** What it can do in this folder, asked through a line that is open already. */
export const skillsIn = (peer: Peer, folder: string): Promise<Skill[]> =>
  peer.call<{ data: { skills: Skill[] }[] }>("skills/list", { cwds: [folder] }, 20_000).then(
    ({ data }) => data.flatMap((entry) => entry.skills),
    () => [],
  );

/** 300 minutes read better as 5 hours. */
const span = (minutes: number | null | undefined): string => (!minutes ? "Limit" : minutes >= 10_000 ? "This week" : minutes >= 1440 ? (minutes < 2880 ? "Today" : `${Math.round(minutes / 1440)} days`) : `${Math.round(minutes / 60)} hours`);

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
  let running: { done(outcome: Outcome): void; stopping: boolean; problem: string | null; plan: string | null } | null = null;
  let manner: Manner = setup;
  /** What the person set it to themselves, for when nobody says anything else here. */
  let usual = { model: null as string | null, effort: null as string | null };
  let skills: Skill[] = [];
  let used: { used: number; max: number } | null = null;
  /** Questions on the side. Each has a copy of the conversation to itself. */
  const sideways = new Map<string, { text: string; done(text: string): void; fail(error: Error): void }>();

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
    closed: (reason) => {
      for (const side of sideways.values()) side.fail(new Error(reason));
      sideways.clear();
      finish({ outcome: "failed", error: reason });
    },
    notice(method, params) {
      const side = sideways.get(params.threadId as string);
      if (side) {
        const said = params.item as CodexItem | undefined;
        if (method === "item/completed" && said?.type === "agentMessage" && said.text?.trim()) side.text = said.text;
        else if (method === "turn/completed") {
          sideways.delete(params.threadId as string);
          const { error } = params.turn as { error?: { message?: string } | null };
          if (side.text) side.done(side.text);
          else side.fail(new Error(readable(error?.message) ?? "Codex had no answer to that."));
        }
        return;
      }
      // Codex can have helpers of its own, in threads of their own. What they say stays inside.
      if (thread && typeof params.threadId === "string" && params.threadId !== thread) return;
      const item = params.item as CodexItem | undefined;
      if (method === "turn/started") turnId = (params.turn as { id: string }).id;
      else if (method === "item/agentMessage/delta") events.delta(params.itemId as string, params.delta as string);
      else if (method === "item/started" && item) {
        if (item.type === "agentMessage") events.doing("Writing");
        else if (item.type === "reasoning") events.doing(manner.planning ? "Planning" : "Thinking");
        else if (item.type === "plan") events.doing("Writing the plan");
        else if (item.type === "contextCompaction") events.doing("Summing up the conversation");
        else {
          if (item.type === "fileChange") patches.set(item.id, item);
          step(item, false);
        }
      } else if (method === "item/completed" && item) {
        if (item.type === "agentMessage" && item.text?.trim()) events.item({ id: item.id, kind: "agent", text: item.text });
        else if (item.type === "plan" && running) running.plan = item.text ?? null;
        else if (item.type === "contextCompaction") events.item({ id: item.id, kind: "note", text: "Summed up the conversation so far." });
        else step(item, true);
      } else if (method === "thread/tokenUsage/updated") {
        const { last, modelContextWindow } = params.tokenUsage as { last?: { totalTokens: number }; modelContextWindow?: number | null };
        if (last && modelContextWindow) used = { used: last.totalTokens, max: modelContextWindow };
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
    await peer.call("initialize", { clientInfo: { name: "crowd_controll", title: "Crowd Controll", version: "2.0.0" }, capabilities: { experimentalApi: true } }, 30_000);
    peer.tell("initialized");
    let { model } = setup;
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
    type Opened = { thread: { id: string }; model?: string; reasoningEffort?: string | null };
    const opened = setup.session ? await peer.call<Opened>("thread/resume", { threadId: setup.session, ...common }, 60_000).catch(() => null) : null;
    const now = opened ?? (await peer.call<Opened>("thread/start", common, 60_000));
    thread = now.thread.id;
    usual = { model: setup.model ? null : (now.model ?? model), effort: now.reasoningEffort ?? null };
    fresh = !opened;
    void skillsIn(peer, setup.folder).then((found) => (skills = found));
    if (thread !== setup.session) events.session(thread);
  } catch (error) {
    peer.end();
    throw error;
  }

  /** One turn, from whatever starts it until Codex says it is over. */
  const turn = (method: string, params: Record<string, unknown>) =>
    new Promise<{ outcome: Outcome; plan: string | null }>((resolve) => {
      const mine = { done: (outcome: Outcome) => resolve({ outcome, plan: mine.plan }), stopping: false, problem: null, plan: null as string | null };
      running = mine;
      peer.call(method, { threadId: thread, ...params }).catch((error: Error) => finish({ outcome: "failed", error: readable(error.message) ?? error.message }));
    });

  /** Model, effort, and whether it plans. Has to be said every time, or it stays the way it was. */
  const how = (planning: boolean) => {
    const model = manner.model ?? usual.model;
    const effort = manner.effort ?? usual.effort;
    return { ...(model && { model, collaborationMode: { mode: planning ? "plan" : "default", settings: { model, reasoning_effort: effort, developer_instructions: null } } }), ...(effort && { effort }) };
  };

  const talk = (input: unknown[], planning: boolean) =>
    turn("turn/start", {
      input,
      ...how(planning),
      // While it plans, nobody has said yes to anything yet.
      approvalPolicy: policy(planning && leash === "off" ? "normal" : leash),
      sandboxPolicy: planning
        ? { type: "readOnly" }
        : leash === "off"
          ? { type: "dangerFullAccess" }
          : { type: "workspaceWrite", writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
    });

  return {
    async send(text, earlier, files, wanted) {
      manner = wanted;
      const command = files.length === 0 ? commandIn(text) : null;
      if (command?.name === "compact") return (await turn("thread/compact/start", {})).outcome;
      if (command?.name === "review") return (await turn("review/start", { target: command.rest ? { type: "custom", instructions: command.rest } : { type: "uncommittedChanges" } })).outcome;
      const skill = command && skills.find((item) => item.enabled && item.name.toLowerCase() === command.name);
      const words = skill ? `$${skill.name} ${command.rest}`.trim() : command?.name === "init" ? `${INIT}${command.rest && `\n\n${command.rest}`}` : text;
      const message = fresh ? reminded(words, earlier) : words;
      fresh = false;
      const along: unknown[] = [...files.flatMap(({ path, picture }) => (picture ? [{ type: "localImage", path }] : [])), ...(skill ? [{ type: "skill", name: skill.name, path: skill.path }] : [])];
      const say = (said: string, planning: boolean) => talk([...along.splice(0), { type: "text", text: said, text_elements: [] }], planning);
      return wanted.planning
        ? withPlan(events, message, (said, planning) => {
            manner = { ...manner, planning };
            return say(said, planning);
          })
        : (await say(message, false)).outcome;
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
    commands: () => codexCommands(skills),
    async aside(question) {
      const model = manner.model ?? usual.model;
      const { thread: side } = await peer.call<{ thread: { id: string } }>("thread/fork", { threadId: thread, ephemeral: true, excludeTurns: true, model, approvalPolicy: "never", sandbox: "read-only" }, 30_000);
      return new Promise<string>((done, fail) => {
        sideways.set(side.id, { text: "", done, fail });
        peer.call("turn/start", { threadId: side.id, input: [{ type: "text", text: `${SIDEWAYS}\n\n${question}`, text_elements: [] }], ...how(false) }).catch((error: Error) => {
          sideways.delete(side.id);
          fail(new Error(readable(error.message) ?? error.message));
        });
      });
    },
    async gauge(): Promise<Gauge> {
      type Window = { usedPercent: number; windowDurationMins?: number | null; resetsAt?: number | null } | null;
      const [limits, servers] = await Promise.all([
        peer.call<{ rateLimits?: { primary?: Window; secondary?: Window } }>("account/rateLimits/read", {}, 20_000).catch(() => null),
        peer.call<{ data: { name: string; toolsError?: unknown; authStatus?: string }[] }>("mcpServerStatus/list", {}, 20_000).catch(() => null),
      ]);
      return {
        context: used && { ...used, parts: [] },
        limits: [limits?.rateLimits?.primary, limits?.rateLimits?.secondary].flatMap((item) => (item ? [{ label: span(item.windowDurationMins), percent: item.usedPercent, resets: item.resetsAt ? new Date(item.resetsAt * 1000).toISOString() : null }] : [])),
        servers: (servers?.data ?? []).map((item) => ({ name: item.name, state: item.authStatus === "notLoggedIn" ? "login" : item.toolsError ? "failed" : "on" })),
      };
    },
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
