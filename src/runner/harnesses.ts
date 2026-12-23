/** Which coding agents this computer has, and how to start each one. */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import type { CustomHarness } from "../shared/protocol.ts";
import type { Ability, Command, Harness, ModelChoice } from "../shared/types.ts";
import { agentEnv, endTree } from "./env.ts";
import { openAcp } from "./drivers/acp.ts";
import { claudeCommands, openClaude } from "./drivers/claude.ts";
import { codexCommands, openCodex, skillsIn, type CodexModel } from "./drivers/codex.ts";
import type { OpenDriver } from "./drivers/driver.ts";
import { openPlain } from "./drivers/plain.ts";
import { openPractice } from "./drivers/practice.ts";
import { lines, Peer } from "./peer.ts";

interface Known {
  id: string;
  label: string;
  program: string;
  install: string;
  login: string;
  open: OpenDriver;
  /** null: cannot tell without starting it. */
  signedIn(): Promise<boolean | null>;
  models(): Promise<ModelChoice[]>;
  can: Ability[];
  /** What can be typed after a slash in this folder. Missing: only a running one knows. */
  commands?(folder: string): Promise<Command[]>;
}

function capture(command: string[], timeout = 12_000): Promise<{ code: number | null; out: string; missing: boolean }> {
  return new Promise((done) => {
    const child = spawn(command[0]!, command.slice(1), { cwd: homedir(), env: agentEnv(), stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    let out = "";
    const timer = setTimeout(() => endTree(child), timeout);
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("error", (error: NodeJS.ErrnoException) => (clearTimeout(timer), done({ code: null, out: "", missing: error.code === "ENOENT" })));
    child.on("close", (code) => (clearTimeout(timer), done({ code, out, missing: false })));
  });
}

const unknown = async () => null;
const none = async () => [];

interface ClaudeHello {
  models?: { value: string; displayName: string; supportedEffortLevels?: string[] | null }[];
  commands?: Parameters<typeof claudeCommands>[0];
}

/** How Claude Code introduces itself in this folder. Costs nothing, because no model is asked. */
function helloClaude(folder: string): Promise<ClaudeHello> {
  return new Promise((done) => {
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--no-session-persistence"];
    const child = spawn("claude", args, { cwd: folder, env: agentEnv(), stdio: ["pipe", "pipe", "ignore"], detached: process.platform !== "win32" });
    const end = (hello: ClaudeHello) => (clearTimeout(timer), endTree(child), done(hello));
    const timer = setTimeout(() => end({}), 15_000);
    child.on("error", () => end({}));
    child.on("close", () => end({}));
    child.stdin.on("error", () => {});
    lines(child.stdout, (line) => {
      try {
        const event = JSON.parse(line) as { type: string; response?: { response?: ClaudeHello } };
        if (event.type === "control_response" && event.response?.response) end(event.response.response);
      } catch {
        // Not for us.
      }
    });
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`);
  });
}

async function claudeModels(): Promise<ModelChoice[]> {
  const { models } = await helloClaude(homedir());
  if (!models?.length) return ["Default", "Opus", "Sonnet", "Haiku"].map((label) => ({ id: label.toLowerCase(), label }));
  return models.map((model) => ({ id: model.value, label: model.displayName.replace(" (recommended)", ""), ...(model.supportedEffortLevels?.length && { efforts: model.supportedEffortLevels }) }));
}

/** Asks Codex something without starting a conversation. */
async function withCodex<T>(folder: string, otherwise: T, look: (peer: Peer) => Promise<T>): Promise<T> {
  const peer = new Peer(["codex", "app-server"], folder, {}, { notice() {}, request: async () => ({}), closed() {} });
  try {
    await peer.call("initialize", { clientInfo: { name: "crowd_controll", title: "Crowd Controll", version: "2.0.0" }, capabilities: null }, 10_000);
    peer.tell("initialized");
    return await look(peer);
  } catch {
    return otherwise;
  } finally {
    peer.end();
  }
}

const codexModels = () =>
  withCodex<ModelChoice[]>(homedir(), [], async (peer) => {
    const { data } = await peer.call<{ data: CodexModel[] }>("model/list", {}, 15_000);
    return data
      .filter((model) => !model.hidden)
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((model) => ({ id: model.id, label: model.displayName, ...(model.supportedReasoningEfforts?.length && { efforts: model.supportedReasoningEfforts.map((item) => item.reasoningEffort) }) }));
  });

/** For programs that print one model per line. */
async function listed(command: string[]): Promise<ModelChoice[]> {
  const { code, out } = await capture(command, 15_000);
  if (code !== 0) return [];
  return out
    .split("\n")
    .map((line) => line.replace(/^[\s*•-]+/, "").split(/\s{2,}|\t/)[0]!.trim())
    .filter((line) => /^[\w./:@-]+$/.test(line))
    .slice(0, 200)
    .map((id) => ({ id, label: id }));
}

const KNOWN: Known[] = [
  {
    id: "claude",
    label: "Claude Code",
    program: "claude",
    install: "curl -fsSL https://claude.ai/install.sh | bash",
    login: "claude auth login",
    open: openClaude,
    async signedIn() {
      const { code, out } = await capture(["claude", "auth", "status"]);
      return code === 0 ? !/"loggedIn":\s*false/.test(out) : code === null ? null : false;
    },
    models: claudeModels,
    can: ["plan", "aside", "gauge", "compact"],
    commands: async (folder) => claudeCommands((await helloClaude(folder)).commands),
  },
  {
    id: "codex",
    label: "Codex",
    program: "codex",
    install: "npm install -g @openai/codex",
    login: "codex login",
    open: openCodex,
    signedIn: async () => (await capture(["codex", "login", "status"])).code === 0,
    models: codexModels,
    can: ["plan", "aside", "gauge", "compact"],
    commands: (folder) => withCodex(folder, codexCommands([]), async (peer) => codexCommands(await skillsIn(peer, folder))),
  },
  {
    id: "antigravity",
    label: "Antigravity",
    program: "agy",
    install: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
    login: "agy login",
    open: openAcp(["agy", "acp"], "agy login"),
    signedIn: async () => (await capture(["agy", "login", "--status"])).code === 0,
    models: () => listed(["agy", "models"]),
    can: ["plan"],
  },
  {
    id: "grok",
    label: "Grok Build",
    program: "grok",
    install: "npm install -g @xai-official/grok",
    login: "grok login",
    open: openAcp(["grok", "agent", "stdio"], "grok login"),
    signedIn: unknown,
    models: none,
    can: ["plan"],
  },
  {
    id: "opencode",
    label: "OpenCode",
    program: "opencode",
    install: "curl -fsSL https://opencode.ai/install | bash",
    login: "opencode auth login",
    open: openAcp(["opencode", "acp"], "opencode auth login"),
    signedIn: unknown,
    models: () => listed(["opencode", "models"]),
    can: ["plan"],
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    program: "gemini",
    install: "npm install -g @google/gemini-cli",
    login: "gemini",
    open: openAcp(["gemini", "--acp"], "gemini"),
    signedIn: unknown,
    models: none,
    can: ["plan"],
  },
  {
    id: "cursor",
    label: "Cursor",
    program: "cursor-agent",
    install: "curl https://cursor.com/install -fsS | bash",
    login: "cursor-agent login",
    open: openAcp(["cursor-agent", "acp"], "cursor-agent login"),
    signedIn: unknown,
    models: none,
    can: ["plan"],
  },
  {
    id: "copilot",
    label: "GitHub Copilot",
    program: "copilot",
    install: "npm install -g @github/copilot",
    login: "copilot login",
    open: openAcp(["copilot", "--acp"], "copilot login"),
    signedIn: unknown,
    models: none,
    can: ["plan"],
  },
];

export function openerFor(id: string, command: string[] | null): OpenDriver {
  if (id === "practice") return openPractice;
  if (command) return command[0] === "acp:" ? openAcp(command.slice(1), null) : openPlain(command);
  const known = KNOWN.find((item) => item.id === id);
  if (!known) throw new Error("This computer runs an older version of Crowd Controll that does not know this agent. Update it.");
  return known.open;
}

/** A menu that opens again a moment later should not start a program each time. */
const FRESH = 60_000;
const asked = new Map<string, { at: number; list: Promise<Command[]> }>();
export function commandsOf(harness: string, folder: string): Promise<Command[]> {
  const known = KNOWN.find((item) => item.id === harness);
  if (!known?.commands) return Promise.resolve([]);
  const key = `${harness}:${folder}`;
  const before = asked.get(key);
  if (before && Date.now() - before.at < FRESH) return before.list;
  const list = known.commands(folder);
  asked.set(key, { at: Date.now(), list });
  return list;
}

export async function probe(custom: CustomHarness[]): Promise<Harness[]> {
  const found = await Promise.all(
    KNOWN.map(async (known): Promise<Harness> => {
      if (process.env.CROWD_ONLY_PRACTICE === "1") return missing(known);
      const { out, missing: absent, code } = await capture([known.program, "--version"]);
      if (absent || code === null) return missing(known);
      const [signedIn, models] = await Promise.all([known.signedIn(), known.models()]);
      return {
        id: known.id,
        label: known.label,
        available: true,
        version: /\d+\.\d+[\w.-]*/.exec(out)?.[0] ?? null,
        signedIn,
        hint: signedIn === false ? known.login : null,
        models,
        can: known.can,
      };
    }),
  );
  const added = await Promise.all(
    custom.map(async (item): Promise<Harness> => {
      const program = item.command[0] === "acp:" ? item.command[1] : item.command[0];
      const { code } = await capture(["sh", "-c", 'command -v -- "$1"', "sh", program ?? ""]);
      return {
        id: item.id,
        label: item.label,
        available: code === 0,
        version: null,
        signedIn: null,
        hint: code === 0 ? null : `There is no program called ${program} on this computer.`,
        models: [],
        can: item.command[0] === "acp:" ? ["plan"] : [],
        custom: true,
      };
    }),
  );
  return [...found, ...added, practice];
}

const missing = (known: Known): Harness => ({ id: known.id, label: known.label, available: false, version: null, signedIn: null, hint: known.install, models: [] });

const practice: Harness = {
  id: "practice",
  label: "Practice agent",
  available: true,
  version: null,
  signedIn: true,
  hint: "No AI and no login. Follows a small script, to show how things work.",
  models: [],
  can: ["plan", "aside"],
};
