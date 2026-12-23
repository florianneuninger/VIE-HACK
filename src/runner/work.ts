/** The agents on this computer: their working copies, their programs, their turns. */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { slugify } from "../shared/names.ts";
import type { Methods, Order, ProjectBrief, Report, Visit } from "../shared/protocol.ts";
import type { Answer, Attachment, Command, Gauge, Leash } from "../shared/types.ts";
import { instructions } from "./brief.ts";
import type { Driver, Events, LocalFile, Outcome } from "./drivers/driver.ts";
import { agentEnv, endTree, home } from "./env.ts";
import { addWorktree, clone, GitError, lostProject, madeHere, removeWorktree, touchedFiles } from "./git.ts";
import { commandsOf, openerFor } from "./harnesses.ts";
import { Trials } from "./trial.ts";

type Prompt = Extract<Order, { type: "prompt" }>;

interface Running {
  driver: Driver | null;
  /** Its program is just starting. */
  opening: Promise<Driver> | null;
  /** The conversation its program is in. */
  session: string | null;
  busy: boolean;
  stopped: boolean;
  /** It goes on by itself after its turn. Ends when that is over. */
  own: Promise<void> | null;
  /** A message is here that comes after that. */
  waits: boolean;
  leash: Leash;
  asks: Map<string, (answer: Answer | null) => void>;
  locks: Map<string, string>;
  folder: string;
  base: string;
  timer: NodeJS.Timeout | null;
  /** The last use, to end programs that sit idle. */
  used: number;
}

/** An idle program costs memory, and its conversation can be picked up again later. */
const IDLE_MS = 15 * 60_000;
/** What it left running would end with it: a long build, or the server for a preview. */
const LEFTOVER_MS = 3 * 60 * 60_000;

/** In the working copy, where every program may read. It tells Git to look away, itself included. */
const FILES = ".crowd-files";
/** Anthropic takes 5 MB as text, which is 3.75 MB of picture. Larger ones are only named, and the agent can open them. */
const PICTURE = 3_700_000;

export class Work {
  private readonly agents = new Map<string, Running>();
  private readonly projects = new Map<string, Promise<string>>();
  private readonly url: string;
  private readonly report: (report: Report) => void;
  private readonly fetchFile: (id: string) => Promise<Buffer>;
  readonly trials: Trials;

  constructor(url: string, report: (report: Report) => void, fetchFile: (id: string) => Promise<Buffer>) {
    this.url = url;
    this.report = report;
    this.fetchFile = fetchFile;
    this.trials = new Trials((agentId, trial) => report({ type: "trial", agentId, trial }));
    setInterval(() => {
      for (const agent of this.agents.values()) {
        if (agent.busy || !agent.driver || Date.now() - agent.used < (agent.driver.leftover?.() ? LEFTOVER_MS : IDLE_MS)) continue;
        agent.driver.close();
        agent.driver = null;
      }
    }, 60_000).unref();
  }

  busy(): string[] {
    return [...this.agents].filter(([, agent]) => agent.busy).map(([id]) => id);
  }

  waiting(): string[] {
    return [...this.agents.values()].flatMap((agent) => [...agent.asks.keys()]);
  }

  private get(id: string, leash: Leash): Running {
    let agent = this.agents.get(id);
    if (!agent) {
      agent = { driver: null, opening: null, session: null, busy: false, stopped: false, own: null, waits: false, leash, asks: new Map(), locks: new Map(), folder: "", base: "main", timer: null, used: Date.now() };
      this.agents.set(id, agent);
    }
    return agent;
  }

  async prompt(order: Prompt): Promise<void> {
    const { id } = order.agent;
    const agent = this.get(id, order.agent.leash);
    if (agent.waits) return;
    if (agent.own) {
      agent.waits = true;
      await agent.own;
      agent.waits = false;
      if (this.agents.get(id) !== agent) return;
      // Stopped meanwhile. That goes for the message, too.
      if (agent.stopped) return this.report({ type: "turn", agentId: id, outcome: "stopped" });
    }
    if (agent.busy) return;
    agent.busy = true;
    agent.stopped = false;
    agent.used = Date.now();
    this.leash(id, order.agent.leash);
    let result: Outcome;
    try {
      this.forget(agent, order.agent.session);
      const folder = await this.place(agent, order);
      const files = await this.files(folder, order.files ?? []);
      const driver = await this.driver(agent, order, folder);
      const text = files.length === 0 ? order.text : `${order.text}\n\nAttached:\n${files.map((file) => `- ${file.path}`).join("\n")}`.trim();
      result = agent.stopped ? { outcome: "stopped" } : await driver.send(text, order.earlier ?? "", files, order.agent);
    } catch (error) {
      result = agent.stopped ? { outcome: "stopped" } : { outcome: "failed", error: (error as Error).message };
    }
    await this.end(id, agent, result);
  }

  private async end(id: string, agent: Running, result: Outcome): Promise<void> {
    if (result.outcome === "failed") {
      // Start clean next time.
      agent.driver?.close();
      agent.driver = null;
    }
    this.dropAsks(id, agent);
    await this.count(id, agent);
    agent.busy = false;
    agent.used = Date.now();
    // Sent home while it was still getting ready.
    if (this.agents.get(id) !== agent) return agent.driver?.close();
    // The next one follows right away.
    if (agent.waits) return;
    this.report({ type: "turn", agentId: id, outcome: result.outcome, error: result.outcome === "failed" ? result.error : undefined });
  }

  /** Makes sure the agent has its own copy of the project. */
  private async place(agent: Running, order: Prompt): Promise<string> {
    const { project } = order;
    agent.base = project.defaultBranch;
    if (order.agent.folder && existsSync(order.agent.folder)) return (agent.folder = order.agent.folder);
    const doing = (text: string) => this.report({ type: "doing", agentId: order.agent.id, doing: text });
    const repo = await this.repo(project, order.cloneToken, doing);
    doing("Making its own copy of the project");
    const branch = order.agent.branch ?? `${slugify(order.agent.name)}/${slugify(order.agent.title, 48) || "work"}`;
    const made = await addWorktree(repo, { slug: project.slug, branch, base: project.defaultBranch, token: order.cloneToken });
    if (this.agents.get(order.agent.id) !== agent) {
      // A branch from before has work on it.
      await removeWorktree(repo, made.folder, made.branch, order.agent.branch !== null);
      throw new Error("Sent home before it began.");
    }
    agent.folder = made.folder;
    this.report({ type: "placed", agentId: order.agent.id, folder: made.folder, branch: made.branch, projectPath: repo, defaultBranch: project.defaultBranch });
    if (project.setup.trim()) await this.setup(agent, order.agent.id, project.setup.trim());
    // A conversation belongs to its old folder.
    if (order.agent.folder) order.agent.session = null;
    order.agent.branch = made.branch;
    return made.folder;
  }

  /** Brings what people sent along to where the agent can open it. */
  private async files(folder: string, wanted: Attachment[]): Promise<LocalFile[]> {
    if (wanted.length === 0) return [];
    const place = join(folder, FILES);
    await mkdir(place, { recursive: true });
    await writeFile(join(place, ".gitignore"), "*\n");
    return Promise.all(
      wanted.map(async ({ id, name, type }) => {
        const end = extname(name).replace(/[^.\w]/g, "").slice(0, 12);
        // Pasted pictures are all called the same.
        const path = join(place, `${slugify(name.slice(0, name.length - extname(name).length), 40) || "file"}-${id.slice(-4)}${end}`);
        if (!existsSync(path)) {
          const data = await this.fetchFile(id).catch((error: Error) => {
            throw new Error(`Could not get ${name} from the server. ${error.message}`);
          });
          await writeFile(`${path}.part`, data);
          await rename(`${path}.part`, path);
        }
        const data = type.startsWith("image/") ? await readFile(path) : null;
        return { name, path, picture: data && data.length <= PICTURE ? { type, data: data.toString("base64") } : null };
      }),
    );
  }

  private repo(project: ProjectBrief, token: string | null, doing: (text: string) => void): Promise<string> {
    if (project.path && existsSync(project.path)) return Promise.resolve(project.path);
    // A copy made here can be made again. Anything else is someone's own folder.
    if (project.path && !(project.remote && madeHere(project.path))) return Promise.reject(new GitError(lostProject(project.path)));
    if (!project.remote) return Promise.reject(new Error("This project is a folder on another computer."));
    const going = this.projects.get(project.id);
    if (going) return going;
    doing("Getting the project for the first time");
    const cloning = clone(project.slug, project.remote, token)
      .then((made) => made.path)
      .finally(() => this.projects.delete(project.id));
    this.projects.set(project.id, cloning);
    return cloning;
  }

  private setup(agent: Running, agentId: string, command: string): Promise<void> {
    this.report({ type: "doing", agentId, doing: "Setting up its copy" });
    const id = randomUUID();
    const step = (status: "running" | "ok" | "failed", output?: string) =>
      this.report({ type: "item", item: { id, agentId, at: new Date().toISOString(), kind: "step", step: "run", label: command, status, output } });
    step("running");
    return new Promise((done, fail) => {
      const child = spawn("sh", ["-c", command], { cwd: agent.folder, env: agentEnv(), stdio: ["ignore", "pipe", "pipe"], detached: true });
      let output = "";
      const collect = (chunk: Buffer) => (output = (output + chunk.toString()).slice(-6000));
      child.stdout.on("data", collect);
      child.stderr.on("data", collect);
      const timer = setTimeout(() => endTree(child), 15 * 60_000);
      const watch = setInterval(() => agent.stopped && endTree(child), 500);
      child.on("error", fail);
      child.on("close", (code) => {
        clearTimeout(timer);
        clearInterval(watch);
        step(code === 0 ? "ok" : "failed", output.trim() || undefined);
        // The agent can often repair a broken setup, so it starts anyway.
        done();
      });
    });
  }

  /** Someone wanted a fresh start, or its program has ended: then the one that is there is of no use. */
  private forget(agent: Running, session: string | null): void {
    if (agent.driver?.gone?.()) agent.driver = null;
    if (agent.session !== null && session === null) {
      agent.driver?.close();
      agent.driver = null;
    }
    agent.session = session;
  }

  /** Its program. Two who need it at the same time get the same one. */
  private driver(agent: Running, order: Visit, folder: string): Promise<Driver> {
    if (agent.driver) return Promise.resolve(agent.driver);
    return (agent.opening ??= this.open(agent, order, folder)
      .then((driver) => (agent.driver = driver))
      .finally(() => (agent.opening = null)));
  }

  /** For a question to the program itself. Wakes it up if need be, and does not count as a turn. */
  private async visit<T>({ agent: brief, project }: Visit, talk: (driver: Driver) => Promise<T>): Promise<T> {
    if (!brief.folder || !existsSync(brief.folder)) throw new Error("Its copy of the project is not there any more.");
    const agent = this.get(brief.id, brief.leash);
    if (!agent.busy) this.forget(agent, brief.session);
    agent.folder ||= brief.folder;
    agent.base = project.defaultBranch;
    const driver = await this.driver(agent, { agent: brief, project }, brief.folder);
    agent.used = Date.now();
    if (this.agents.get(brief.id) !== agent) {
      driver.close();
      throw new Error("It has gone home.");
    }
    return talk(driver);
  }

  aside({ question, ...visit }: Methods["aside"]["params"]): Promise<{ text: string }> {
    return this.visit(visit, async (driver) => {
      if (!driver.aside) throw new Error("This agent cannot answer on the side.");
      return { text: await driver.aside(question) };
    });
  }

  gauge(visit: Visit): Promise<Gauge> {
    return this.visit(visit, (driver) => driver.gauge?.() ?? Promise.resolve({ context: null, limits: [], servers: [] }));
  }

  async commands({ agentId, harness, folder }: Methods["commands"]["params"]): Promise<{ commands: Command[] }> {
    const running = (agentId && this.agents.get(agentId)?.driver?.commands?.()) || [];
    return { commands: running.length > 0 ? running : await commandsOf(harness, folder && existsSync(folder) ? folder : homedir()) };
  }

  private async open(agent: Running, order: Visit, folder: string): Promise<Driver> {
    const { agent: brief, project } = order;
    const id = brief.id;
    const scratch = join(home(), "run", id);
    await mkdir(scratch, { recursive: true, mode: 0o700 });
    const at = () => new Date().toISOString();
    const events: Events = {
      session: (session) => {
        agent.session = session;
        this.report({ type: "session", agentId: id, session });
      },
      planning: (on) => this.report({ type: "planning", agentId: id, on }),
      doing: (text) => this.report({ type: "doing", agentId: id, doing: text }),
      item: (item) => this.report({ type: "item", item: { ...item, agentId: id, at: at() } }),
      delta: (itemId, text) => this.report({ type: "delta", agentId: id, itemId, text }),
      ask: (ask) =>
        new Promise((resolve) => {
          if (agent.stopped) return resolve(null);
          const askId = randomUUID();
          agent.asks.set(askId, (answer) => {
            agent.asks.delete(askId);
            resolve(answer);
            this.nextAsk(id, agent);
          });
          pending.set(askId, { type: "ask", agentId: id, ask: { ...ask, id: askId, at: at() } });
          // One question at a time. The next one waits for the answer.
          if (agent.asks.size === 1) this.nextAsk(id, agent);
        }),
      touched: () => {
        if (agent.timer) return;
        agent.timer = setTimeout(() => {
          agent.timer = null;
          void this.count(id, agent);
        }, 700);
      },
      holder: (path) => agent.locks.get(path) ?? null,
      again: () => {
        if (agent.busy || this.agents.get(id) !== agent) return null;
        agent.busy = true;
        agent.stopped = false;
        this.report({ type: "again", agentId: id });
        let over = () => {};
        agent.own = new Promise((done) => (over = done));
        return (outcome) =>
          void this.end(id, agent, outcome).finally(() => {
            agent.own = null;
            over();
          });
      },
    };
    const electron: Record<string, string> = process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {};
    this.report({ type: "doing", agentId: id, doing: "Starting up" });
    return openerFor(brief.harness, brief.command)(
      {
        name: brief.name,
        folder,
        model: brief.model,
        effort: brief.effort,
        planning: brief.planning,
        leash: agent.leash,
        session: brief.session,
        instructions: instructions(brief, project, brief.branch ?? "your own branch"),
        board: {
          command: process.execPath,
          args: [process.argv[1]!, "mcp"],
          env: { CROWD_URL: this.url, CROWD_AGENT_TOKEN: brief.token, ...(brief.harness === "claude" ? { CROWD_CAN_ASK: "1" } : {}), ...electron },
        },
        scratch,
      },
      events,
    );
  }

  private nextAsk(id: string, agent: Running): void {
    const next = agent.asks.keys().next().value;
    if (!next) return;
    const order = pending.get(next);
    pending.delete(next);
    if (order && this.agents.get(id) === agent) this.report(order);
  }

  private dropAsks(id: string, agent: Running): void {
    const open = [...agent.asks];
    // Those nobody has seen yet stay unseen. Otherwise each would come up for a moment and ring a phone.
    const unseen = new Set(open.flatMap(([askId]) => (pending.delete(askId) ? [askId] : [])));
    for (const [askId, settle] of open) {
      if (!unseen.has(askId)) this.report({ type: "askGone", agentId: id, askId });
      settle(null);
    }
  }

  private async count(id: string, agent: Running): Promise<void> {
    if (!agent.folder || !existsSync(agent.folder)) return;
    try {
      const now = await touchedFiles(agent.folder, agent.base);
      if (this.agents.get(id) === agent) this.report({ type: "touched", agentId: id, ...now });
    } catch (error) {
      console.error(`count ${agent.folder}:`, (error as Error).message);
    }
  }

  answer(agentId: string, askId: string, answer: Answer): void {
    this.agents.get(agentId)?.asks.get(askId)?.(answer);
  }

  interrupt(agentId: string): void {
    const agent = this.agents.get(agentId);
    if (!agent?.busy) {
      this.report({ type: "turn", agentId, outcome: "stopped" });
      return;
    }
    agent.stopped = true;
    agent.driver?.interrupt();
    this.dropAsks(agentId, agent);
  }

  leash(agentId: string, leash: Leash): void {
    const agent = this.agents.get(agentId);
    if (!agent || agent.leash === leash) return;
    agent.leash = leash;
    agent.driver?.leash(leash);
  }

  locks(agentId: string, paths: { path: string; holder: string }[]): void {
    const agent = this.agents.get(agentId);
    if (agent) agent.locks = new Map(paths.map((item) => [item.path, item.holder]));
  }

  close(agentId: string): void {
    void this.trials.stop(agentId);
    const agent = this.agents.get(agentId);
    this.agents.delete(agentId);
    if (agent) {
      agent.stopped = true;
      for (const settle of [...agent.asks.values()]) settle(null);
      if (agent.timer) clearTimeout(agent.timer);
      agent.driver?.close();
    }
    void rm(join(home(), "run", agentId), { recursive: true, force: true });
  }

  closeAll(): void {
    this.trials.closeAll();
    for (const agent of this.agents.values()) agent.driver?.close();
  }
}

/** Questions that wait for their turn to be shown. */
const pending = new Map<string, Report>();
