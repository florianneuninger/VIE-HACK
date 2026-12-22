/** Starts a project from an agent's copy, so that people can see for themselves what it does now. */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { connect, createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { addressIn } from "../shared/address.ts";
import type { Trial } from "../shared/types.ts";
import { agentEnv } from "./env.ts";

const NODE_SCRIPTS = ["dev", "start", "serve", "preview"];

/** How a project like this is usually started, the best guess first. Programs find a free port in $PORT. */
export async function waysToStart(folder: string): Promise<string[]> {
  const has = (name: string) => existsSync(join(folder, name));
  const read = (name: string) => readFile(join(folder, name), "utf8").catch(() => "");
  const ways: string[] = [];
  if (has("package.json")) {
    let about: { scripts?: Record<string, string>; main?: string; dependencies?: object; devDependencies?: object } = {};
    try {
      about = JSON.parse(await read("package.json")) as typeof about;
    } catch {
      // Half written, perhaps. The rest may still say something.
    }
    const manager = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm";
    const missing = !has("node_modules") && Object.keys({ ...about.dependencies, ...about.devDependencies }).length > 0;
    // A lock file made on the side would look like the agent's work and be merged with it.
    const install = manager === "npm" && !has("package-lock.json") && !has("npm-shrinkwrap.json") ? "npm install --no-package-lock" : `${manager} install`;
    for (const name of NODE_SCRIPTS) if (about.scripts?.[name]) ways.push(`${missing ? `${install} && ` : ""}${manager} run ${name}`);
    if (ways.length === 0 && typeof about.main === "string" && has(about.main)) ways.push(`node ${about.main}`);
  }
  if (has("manage.py")) ways.push("python3 manage.py runserver $PORT");
  if (has("bin/rails")) ways.push("bin/rails server");
  if (has("Cargo.toml")) ways.push("cargo run");
  if (has("go.mod")) ways.push("go run .");
  const targets = has("Makefile") ? await read("Makefile") : "";
  for (const name of ["dev", "run", "start", "serve"]) if (new RegExp(`^${name}:`, "m").test(targets)) ways.push(`make ${name}`);
  if (ways.length === 0 && has("index.html")) ways.push("python3 -m http.server $PORT");
  return ways.slice(0, 4);
}

const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer().on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => done(port));
    });
  });

const answers = (port: number, host: string) =>
  new Promise<boolean>((done) => {
    const socket = connect({ port, host, timeout: 400 });
    const end = (there: boolean) => (socket.destroy(), done(there));
    socket.on("connect", () => end(true)).on("error", () => end(false)).on("timeout", () => end(false));
  });

interface Started {
  child: ChildProcess;
  folder: string;
  trial: Trial;
  over: Promise<void>;
  stopped: boolean;
}

/** The end of what it says is enough: errors come last. */
const KEEP = 4000;

export class Trials {
  private readonly started = new Map<string, Started>();
  private readonly turns = new Map<string, number>();
  private readonly tell: (agentId: string, trial: Trial | null) => void;

  constructor(tell: (agentId: string, trial: Trial | null) => void) {
    this.tell = tell;
  }

  ids(): string[] {
    return [...this.started.keys()];
  }

  /** The server may have forgotten: once more, everything that runs. */
  repeat(): void {
    for (const [id, { trial }] of this.started) this.tell(id, trial);
  }

  async start(agentId: string, folder: string, command: string): Promise<void> {
    const turn = (this.turns.get(agentId) ?? 0) + 1;
    this.turns.set(agentId, turn);
    await this.end(agentId);
    const port = await freePort();
    // Pressed again, or stopped, while the last one was still on its way out.
    if (this.turns.get(agentId) !== turn) return;
    const child = spawn("sh", ["-c", command], {
      cwd: folder,
      // BROWSER: some open a window by themselves, and that would be on the wrong screen.
      env: agentEnv({ PORT: String(port), BROWSER: "none", PYTHONUNBUFFERED: "1" }),
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let printed: string | null = null;
    let output = "";
    let timer: NodeJS.Timeout | null = null;
    let last = 0;
    const flush = () => {
      timer = null;
      last = Date.now();
      printed ??= addressIn(output);
      one.trial = { ...one.trial, output, url: printed ?? one.trial.url };
      if (this.started.get(agentId) === one && !one.stopped) this.tell(agentId, one.trial);
    };
    // Some never stop talking. People see it soon at first, then once a second.
    const soon = () => (timer ??= setTimeout(flush, Math.max(250, last + 1000 - Date.now())));
    const collect = (chunk: string) => {
      output = stripVTControlCharacters(output + chunk).replace(/\r(?!\n)/g, "\n").slice(-KEEP);
      soon();
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);
    // Not every program says where it is.
    const look = setInterval(async () => {
      if (one.trial.url) return clearInterval(look);
      if (!((await answers(port, "127.0.0.1")) || (await answers(port, "::1")))) return;
      clearInterval(look);
      one.trial = { ...one.trial, url: printed ?? `http://localhost:${port}` };
      soon();
    }, 400);
    const over = new Promise<void>((done) => {
      const end = (code: number | null) => {
        clearInterval(look);
        if (timer) clearTimeout(timer);
        if (this.started.get(agentId) === one) {
          this.started.delete(agentId);
          this.tell(agentId, one.stopped ? null : { state: "ended", url: null, output, code: code ?? 1 });
        }
        done();
      };
      child.on("error", (error) => (collect(error.message), end(1)));
      child.on("close", end);
    });
    const one: Started = { child, folder, trial: { state: "running", url: null, output: "" }, over, stopped: false };
    this.started.set(agentId, one);
    this.tell(agentId, one.trial);
  }

  stop(agentId: string): Promise<void> {
    this.turns.set(agentId, (this.turns.get(agentId) ?? 0) + 1);
    return this.end(agentId);
  }

  private async end(agentId: string): Promise<void> {
    const one = this.started.get(agentId);
    if (!one) return;
    one.stopped = true;
    // The whole group, also when the first program has left the others behind.
    const signal = (name: NodeJS.Signals) => {
      try {
        process.kill(-one.child.pid!, name);
      } catch {
        // Already gone.
      }
    };
    signal("SIGTERM");
    const hard = setTimeout(() => signal("SIGKILL"), 3000);
    await one.over;
    clearTimeout(hard);
  }

  /** Before a folder is cleared away, nothing may write to it any more. */
  async leave(folder: string): Promise<void> {
    await Promise.all([...this.started].filter(([, one]) => one.folder === folder).map(([id]) => this.stop(id)));
  }

  closeAll(): void {
    for (const id of this.ids()) void this.stop(id);
  }
}
