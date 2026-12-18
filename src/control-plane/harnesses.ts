import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ControlPlaneError } from "./errors";
import type { HarnessInfo, HarnessKind } from "./setup-types";

/** What is stored for a harness the person added. Built-ins are not stored. */
export interface CustomHarness {
  id: string;
  label: string;
  command: string;
  args: string[];
}

interface BuiltIn {
  id: Exclude<HarnessKind, "custom">;
  label: string;
  commands: string[];
  installHint: string;
}

export const BUILT_IN_HARNESSES: readonly BuiltIn[] = [
  {
    id: "claude-code",
    label: "Claude Code",
    commands: ["claude"],
    installHint: "npm install -g @anthropic-ai/claude-code",
  },
  {
    id: "codex",
    label: "Codex",
    commands: ["codex"],
    installHint: "npm install -g @openai/codex",
  },
  {
    id: "grok-build",
    label: "Grok Build",
    commands: ["grok", "grok-build"],
    installHint: "Install the Grok Build CLI so `grok` is on your PATH, then check again.",
  },
];

export function harnessesFile(setupHome: string): string {
  return path.join(setupHome, "harnesses.json");
}

/** Finds an executable on PATH. An absolute or relative path is checked as given. */
export function resolveCommand(command: string, envPath = process.env.PATH ?? ""): string | null {
  const executable = (file: string) => {
    try {
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (command.includes("/")) {
    const full = path.resolve(command);
    return executable(full) ? full : null;
  }
  for (const dir of envPath.split(path.delimiter)) {
    if (dir.length === 0) continue;
    const full = path.join(dir, command);
    if (executable(full)) return full;
  }
  return null;
}

/** First line of `<bin> --version`, or null after 3 seconds or on failure. */
export function probeVersion(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(bin, ["--version"], { timeout: 3000, env: process.env }, (error, stdout, stderr) => {
      const text = `${stdout ?? ""}`.trim() || `${stderr ?? ""}`.trim();
      if (error && text.length === 0) {
        resolve(null);
        return;
      }
      const line = text.split("\n")[0]?.trim() ?? "";
      resolve(line.length > 0 ? line.slice(0, 120) : null);
    });
  });
}

export interface HarnessProbe {
  resolve(command: string): string | null;
  version(bin: string): Promise<string | null>;
}

export const defaultProbe: HarnessProbe = {
  resolve: (command) => resolveCommand(command),
  version: probeVersion,
};

export async function readCustomHarnesses(setupHome: string): Promise<CustomHarness[]> {
  try {
    const raw = JSON.parse(await readFile(harnessesFile(setupHome), "utf8")) as unknown;
    const list = raw && typeof raw === "object" && "harnesses" in raw ? (raw as { harnesses: unknown }).harnesses : raw;
    if (!Array.isArray(list)) return [];
    return list.flatMap((item): CustomHarness[] => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      if (typeof record.id !== "string" || typeof record.label !== "string" || typeof record.command !== "string") {
        return [];
      }
      const args = Array.isArray(record.args) ? record.args.filter((arg): arg is string => typeof arg === "string") : [];
      return [{ id: record.id, label: record.label, command: record.command, args }];
    });
  } catch {
    return [];
  }
}

async function writeCustomHarnesses(setupHome: string, harnesses: CustomHarness[]): Promise<void> {
  const file = harnessesFile(setupHome);
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ harnesses }, null, 2)}\n`, "utf8");
  await rename(temporary, file);
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export async function addCustomHarness(
  setupHome: string,
  input: { label: string; command: string; args: string[] },
): Promise<CustomHarness> {
  const label = input.label.trim();
  const command = input.command.trim();
  if (label.length === 0) throw new ControlPlaneError("invalid", "label is required.");
  if (command.length === 0) throw new ControlPlaneError("invalid", "command is required.");
  if (/[\n\r\0]/.test(command) || input.args.some((arg) => /[\n\r\0]/.test(arg))) {
    throw new ControlPlaneError("invalid", "The command and arguments must be one line each.");
  }
  const slug = slugify(label) || "harness";
  if (BUILT_IN_HARNESSES.some((item) => item.id === slug)) {
    throw new ControlPlaneError("duplicate_harness", `${label} is already built in.`);
  }
  const existing = await readCustomHarnesses(setupHome);
  const id = `custom-${slug}`;
  const harness: CustomHarness = { id, label, command, args: input.args };
  const next = existing.some((item) => item.id === id)
    ? existing.map((item) => (item.id === id ? harness : item))
    : [...existing, harness];
  await writeCustomHarnesses(setupHome, next);
  return harness;
}

export async function removeCustomHarness(setupHome: string, harnessId: string): Promise<void> {
  if (BUILT_IN_HARNESSES.some((item) => item.id === harnessId)) {
    throw new ControlPlaneError("forbidden", "A built-in harness cannot be removed.");
  }
  const existing = await readCustomHarnesses(setupHome);
  if (!existing.some((item) => item.id === harnessId)) {
    throw new ControlPlaneError("unknown_harness", `Unknown harness ${harnessId}.`);
  }
  await writeCustomHarnesses(
    setupHome,
    existing.filter((item) => item.id !== harnessId),
  );
}

async function builtInInfo(item: BuiltIn, probe: HarnessProbe): Promise<HarnessInfo> {
  let command = item.commands[0] ?? item.id;
  let resolvedPath: string | null = null;
  for (const candidate of item.commands) {
    const found = probe.resolve(candidate);
    if (found) {
      command = candidate;
      resolvedPath = found;
      break;
    }
  }
  const version = resolvedPath ? await probe.version(resolvedPath) : null;
  return {
    id: item.id,
    label: item.label,
    kind: item.id,
    builtIn: true,
    command,
    args: [],
    resolvedPath,
    version,
    available: resolvedPath !== null,
    installHint: resolvedPath ? null : item.installHint,
  };
}

async function customInfo(item: CustomHarness, probe: HarnessProbe): Promise<HarnessInfo> {
  const resolvedPath = probe.resolve(item.command);
  const version = resolvedPath ? await probe.version(resolvedPath) : null;
  return {
    id: item.id,
    label: item.label,
    kind: "custom",
    builtIn: false,
    command: item.command,
    args: item.args,
    resolvedPath,
    version,
    available: resolvedPath !== null,
    installHint: resolvedPath ? null : `${item.command} was not found on your PATH. Use the full path to the executable.`,
  };
}

export async function listHarnesses(setupHome: string, probe: HarnessProbe = defaultProbe): Promise<HarnessInfo[]> {
  const custom = await readCustomHarnesses(setupHome);
  return Promise.all([
    ...BUILT_IN_HARNESSES.map((item) => builtInInfo(item, probe)),
    ...custom.map((item) => customInfo(item, probe)),
  ]);
}

export async function findHarness(
  setupHome: string,
  harnessId: string,
  probe: HarnessProbe = defaultProbe,
): Promise<HarnessInfo> {
  const builtIn = BUILT_IN_HARNESSES.find((item) => item.id === harnessId);
  if (builtIn) return builtInInfo(builtIn, probe);
  const custom = (await readCustomHarnesses(setupHome)).find((item) => item.id === harnessId);
  if (custom) return customInfo(custom, probe);
  throw new ControlPlaneError("unknown_harness", `Unknown harness ${harnessId}.`);
}

/** POSIX single-quote. Safe for any byte except NUL. */
export function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export interface SessionInput {
  agentId: string;
  projectId: string;
  projectName: string;
  branch: string;
  defaultBranch: string;
  worktree: string;
  dataPath: string;
  repoRoot: string;
  mcpConfigPath: string;
  mcpBundlePath: string;
  nodePath: string;
  task: string | null;
}

export function agentRules(input: SessionInput): string {
  return [
    `You are agent ${input.agentId} on project ${input.projectName} (${input.projectId}), working on branch ${input.branch} in ${input.worktree}.`,
    "The vie MCP server is the shared team board.",
    "Call announce_claim with the files you are about to edit before you edit them. If another agent holds a file, say so and use resolve_conflict only when the person agrees.",
    "Use read_plan to see the plan and update_plan to take a task when you start it and to finish it when you are done.",
    `Never edit or commit to ${input.defaultBranch}. Commit on ${input.branch} only.`,
  ].join(" ");
}

function codexOverrides(input: SessionInput): string[] {
  const pairs: Array<[string, string]> = [
    ["mcp_servers.vie.command", JSON.stringify(input.nodePath)],
    ["mcp_servers.vie.args", JSON.stringify([input.mcpBundlePath])],
    ["mcp_servers.vie.env.VIE_AGENT_ID", JSON.stringify(input.agentId)],
    ["mcp_servers.vie.env.VIE_PROJECT_ID", JSON.stringify(input.projectId)],
    ["mcp_servers.vie.env.VIE_DATA_PATH", JSON.stringify(input.dataPath)],
    ["mcp_servers.vie.env.VIE_REPO_ROOT", JSON.stringify(input.repoRoot)],
  ];
  return pairs.flatMap(([key, value]) => ["-c", `${key}=${value}`]);
}

/** argv for the interactive session, without the shell. */
export function sessionArgv(harness: HarnessInfo, input: SessionInput): string[] {
  const bin = harness.resolvedPath ?? harness.command;
  const task = input.task && input.task.trim().length > 0 ? [input.task.trim()] : [];
  if (harness.kind === "claude-code") {
    return [
      bin,
      ...harness.args,
      "--mcp-config",
      input.mcpConfigPath,
      "--allowedTools",
      "mcp__vie__*",
      "--append-system-prompt",
      agentRules(input),
      // `--` ends the flags, so the task is never read as another allowed tool.
      ...(task.length > 0 ? ["--", ...task] : []),
    ];
  }
  if (harness.kind === "codex") {
    return [bin, ...harness.args, ...codexOverrides(input), ...task];
  }
  return [bin, ...harness.args, ...task];
}

/** The whole `.command` script: cd, env, banner, exec. */
export function sessionScript(harness: HarnessInfo, input: SessionInput): string {
  const argv = sessionArgv(harness, input);
  const banner = `${harness.label} · ${input.projectName} · ${input.branch} · agent ${input.agentId}`;
  return [
    "#!/bin/zsh -l",
    `cd ${shellQuote(input.worktree)} || exit 1`,
    `export VIE_AGENT_ID=${shellQuote(input.agentId)}`,
    `export VIE_PROJECT_ID=${shellQuote(input.projectId)}`,
    `export VIE_DATA_PATH=${shellQuote(input.dataPath)}`,
    `export VIE_REPO_ROOT=${shellQuote(input.repoRoot)}`,
    `printf '%s\\n\\n' ${shellQuote(banner)}`,
    `exec ${argv.map(shellQuote).join(" ")}`,
    "",
  ].join("\n");
}

/** One line to paste into a terminal when no window opened. Same as the script. */
export function sessionCommandLine(harness: HarnessInfo, input: SessionInput): string {
  const env = [
    ["VIE_AGENT_ID", input.agentId],
    ["VIE_PROJECT_ID", input.projectId],
    ["VIE_DATA_PATH", input.dataPath],
    ["VIE_REPO_ROOT", input.repoRoot],
  ]
    .map(([key, value]) => `${key}=${shellQuote(value ?? "")}`)
    .join(" ");
  return `cd ${shellQuote(input.worktree)} && ${env} ${sessionArgv(harness, input).map(shellQuote).join(" ")}`;
}
