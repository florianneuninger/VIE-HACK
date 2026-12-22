/** JSON-RPC over a program's stdin and stdout. Codex and every ACP agent speak it. */
import { spawn, type ChildProcess } from "node:child_process";
import { agentEnv, endTree } from "./env.ts";

type Json = Record<string, unknown>;

export class RpcError extends Error {
  readonly code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

export interface PeerHandlers {
  notice(method: string, params: Json): void;
  /** Answers a request from the program. Throw to refuse. */
  request(method: string, params: Json): Promise<unknown>;
  closed(reason: string): void;
}

/** Splits a stream into lines without breaking characters that span two chunks. */
export function lines(stream: NodeJS.ReadableStream, each: (line: string) => void): void {
  let rest = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    rest += chunk;
    const parts = rest.split("\n");
    rest = parts.pop()!;
    for (const part of parts) if (part.trim()) each(part);
  });
  stream.on("end", () => {
    if (rest.trim()) each(rest);
  });
}

export class Peer {
  readonly child: ChildProcess;
  private next = 1;
  private readonly waiting = new Map<number, { done(value: unknown): void; fail(error: Error): void }>();
  private errors = "";
  private gone = false;

  constructor(command: string[], folder: string, env: Record<string, string>, handlers: PeerHandlers) {
    this.child = spawn(command[0]!, command.slice(1), { cwd: folder, env: agentEnv(env), stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32" });
    const close = (reason: string) => {
      if (this.gone) return;
      this.gone = true;
      for (const call of this.waiting.values()) call.fail(new Error(reason));
      this.waiting.clear();
      handlers.closed(reason);
    };
    this.child.on("error", (error: NodeJS.ErrnoException) => close(error.code === "ENOENT" ? `${command[0]} is not installed.` : error.message));
    this.child.on("close", (code) => close(this.errors.trim().split("\n").slice(-5).join("\n") || `${command[0]} stopped (code ${code}).`));
    this.child.stdin!.on("error", () => {});
    this.child.stderr!.setEncoding("utf8").on("data", (text: string) => (this.errors = (this.errors + text).slice(-4000)));
    lines(this.child.stdout!, (line) => {
      let message: { id?: number | string; method?: string; params?: Json; result?: unknown; error?: { message?: string; code?: number; data?: unknown } };
      try {
        message = JSON.parse(line) as typeof message;
      } catch {
        return; // Some programs print a greeting first.
      }
      if (message.method && message.id !== undefined) {
        const id = message.id;
        handlers.request(message.method, message.params ?? {}).then(
          (result) => this.write({ id, result }),
          (error: Error) => this.write({ id, error: { code: error instanceof RpcError ? error.code : -32603, message: error.message } }),
        );
      } else if (message.method) handlers.notice(message.method, message.params ?? {});
      else if (typeof message.id === "number") {
        const call = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        if (message.error) {
          const data = message.error.data as { details?: string; message?: string } | string | undefined;
          const detail = typeof data === "string" ? data : (data?.details ?? data?.message);
          call?.fail(new RpcError([message.error.message, detail].filter(Boolean).join(": ") || "Unknown error", message.error.code ?? 0));
        } else call?.done(message.result);
      }
    });
  }

  private write(message: Json): void {
    if (!this.gone) this.child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }

  call<T>(method: string, params: Json, timeout?: number): Promise<T> {
    if (this.gone) return Promise.reject(new Error("The agent's program is not running."));
    const id = this.next++;
    return new Promise<T>((done, fail) => {
      const timer = timeout
        ? setTimeout(() => {
            this.waiting.delete(id);
            fail(new Error(`The agent's program did not answer (${method}).`));
          }, timeout)
        : undefined;
      this.waiting.set(id, {
        done: (value) => (clearTimeout(timer), done(value as T)),
        fail: (error) => (clearTimeout(timer), fail(error)),
      });
      this.write({ id, method, params });
    });
  }

  tell(method: string, params: Json = {}): void {
    this.write({ method, params });
  }

  get over(): boolean {
    return this.gone;
  }

  end(): void {
    endTree(this.child);
  }
}
