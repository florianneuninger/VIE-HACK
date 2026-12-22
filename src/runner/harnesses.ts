/** Which coding agents this computer has, and how to start each one. */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import type { CustomHarness } from "../shared/protocol.ts";
import type { Harness, ModelChoice } from "../shared/types.ts";
import { agentEnv, endTree } from "./env.ts";
import { openAcp } from "./drivers/acp.ts";
import { openClaude } from "./drivers/claude.ts";
import { openCodex, type CodexModel } from "./drivers/codex.ts";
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

async function claudeModels(): Promise<ModelChoice[]> {
  const fallback = [
    { id: "default", label: "Default" },
    { id: "opus", label: "Opus" },
    { id: "sonnet", label: "Sonnet" },
    { id: "haiku", label: "Haiku" },
  ];
  return new Promise((done) => {
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--no-session-persistence"];
    const child = spawn("claude", args, { cwd: homedir(), env: agentEnv(), stdio: ["pipe", "pipe", "ignore"], detached: process.platform !== "win32" });
    const end = (models: ModelChoice[]) => (clearTimeout(timer), endTree(child), done(models));
    const timer = setTimeout(() => end(fallback), 15_000);
    child.on("error", () => end(fallback));
    child.on("close", () => end(fallback));
    child.stdin.on("error", () => {});
    lines(child.stdout, (line) => {
      try {
        const event = JSON.parse(line) as { type: string; response?: { response?: { models?: { value: string; displayName: string; overflow?: boolean }[] } } };
        const models = event.type === "control_response" ? event.response?.response?.models : undefined;
        if (models?.length) end(models.map((model) => ({ id: model.value, label: model.displayName.replace(" (recommended)", "") })));
      } catch {
        // Not for us.
      }
    });
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`);
  });
}

async function codexModels(): Promise<ModelChoice[]> {
  const peer = new Peer(["codex", "app-server"], homedir(), {}, { notice() {}, request: async () => ({}), closed() {} });
  try {
    await peer.call("initialize", { clientInfo: { name: "crowd_controll", title: "Crowd Controll", version: "2.0.0" }, capabilities: null }, 10_000);
    peer.tell("initialized");
    const { data } = await peer.call<{ data: CodexModel[] }>("model/list", {}, 15_000);
    return data.filter((model) => !model.hidden).map((model) => ({ id: model.id, label: model.displayName }));
  } catch {
    return [];
  } finally {
    peer.end();
  }
}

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
  },
];

export function openerFor(id: string, command: string[] | null): OpenDriver {
  if (id === "practice") return openPractice;
  if (command) return command[0] === "acp:" ? openAcp(command.slice(1), null) : openPlain(command);
  const known = KNOWN.find((item) => item.id === id);
  if (!known) throw new Error("This computer runs an older version of Crowd Controll that does not know this agent. Update it.");
  return known.open;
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
};
