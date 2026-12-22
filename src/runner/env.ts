import { spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";

export const VERSION = "2.0.0";

/** A fingerprint of this very file, to notice when the server hands out another one. Taken at the start, because an update replaces the file. */
export const BUILD = ((): string => {
  try {
    return createHash("sha256").update(readFileSync(process.argv[1]!)).digest("hex").slice(0, 12);
  } catch {
    return "unknown";
  }
})();

/** Where this computer keeps clones, working copies and its link to the server. */
export function home(): string {
  return resolve(process.env.CROWD_HOME?.trim() || join(homedir(), ".crowdcontroll"));
}

const folders = (path: string | undefined): string[] => (path ?? "").split(delimiter).filter(Boolean);

type Variables = Record<string, string | undefined>;
let found: { path: string; extra: Variables } | null = null;

/**
 * What programs find in this person's terminal. An app from the Dock or a service starts with the system's folders only,
 * and without anything from the shell's profile, be it another python or the key of a coding agent.
 */
function terminal(): { path: string; extra: Variables } {
  if (found) return found;
  let theirs: Variables = {};
  const shell = process.env.SHELL;
  if (shell && process.platform !== "win32" && process.env.CROWD_PLAIN_PATH !== "1") {
    const asked = spawnSync(shell, ["-ilc", 'printf "\\n__env__"; "$CROWD_NODE" -p "JSON.stringify(process.env)"'], {
      encoding: "utf8",
      timeout: 4000,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, CROWD_NODE: process.execPath },
    });
    try {
      // Profiles say things of their own, before and after.
      theirs = JSON.parse(asked.stdout.split("\n__env__")[1]!.split("\n")[0]!) as Variables;
    } catch {
      // A shell that does not start, or not in time. Then the usual places have to do.
    }
  }
  const given = folders(process.env.PATH);
  const bare = given.every((folder) => /^\/(usr\/(local\/)?)?s?bin$/.test(folder));
  const own = homedir();
  const usual = [
    ...[".local/bin", ".claude/local", ".bun/bin", ".cargo/bin", ".opencode/bin", ".grok/bin", ".antigravity/bin"].map((folder) => join(own, folder)),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];
  const path = [...new Set([...(bare ? [...folders(theirs.PATH), ...given] : [...given, ...folders(theirs.PATH)]), ...usual])].join(delimiter);
  const extra = bare ? Object.fromEntries(Object.entries(theirs).filter(([name]) => !/^(PATH|PWD|OLDPWD|SHLVL|_|TERM.*|SHELL_SESSION.*)$/.test(name))) : {};
  return (found = { path, extra });
}

/** The environment agents get: the person's own, without ours and without traces of an outer agent. */
export function agentEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = {} as NodeJS.ProcessEnv;
  const around = terminal();
  for (const [name, value] of Object.entries({ ...around.extra, ...process.env })) {
    if (/^(CROWD_|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_PID$|CLAUDE_EFFORT$|NEXT_|__NEXT|TURBOPACK|ELECTRON_|GIT_DIR$|GIT_WORK_TREE$|GIT_INDEX_FILE$|npm_|NODE_ENV$|NODE_OPTIONS$|PORT$)/.test(name)) {
      // These two are how people sign in to Claude Code on a server.
      if (name !== "CLAUDE_CODE_OAUTH_TOKEN" && !/^CLAUDE_CODE_USE_/.test(name)) continue;
    }
    env[name] = value;
  }
  return { ...env, PATH: around.path, ...extra };
}

/** Ends a process and everything it started. It must have been spawned with `detached: true`. */
export function endTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const signal = (name: NodeJS.Signals) => {
    try {
      if (process.platform === "win32") child.kill(name);
      else process.kill(-child.pid!, name);
    } catch {
      // Already gone.
    }
  };
  signal("SIGTERM");
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) signal("SIGKILL");
  }, 3000).unref();
}
