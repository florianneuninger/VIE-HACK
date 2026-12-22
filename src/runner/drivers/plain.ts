/** Any other program: gets the message, prints an answer. For commands a team adds itself. */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { agentEnv, endTree } from "../env.ts";
import { clip, reminded, type Driver, type Events, type Outcome, type Setup } from "./driver.ts";

/** "{prompt}", "{model}" and "{instructions}" are replaced. Without "{prompt}" the message goes to stdin. */
export function openPlain(command: string[]) {
  return async (setup: Setup, events: Events): Promise<Driver> => {
    let child: ChildProcess | null = null;
    let stopping = false;
    return {
      send(text, earlier) {
        // It starts from nothing every time.
        const message = `${setup.instructions}\n\n---\n\n${reminded(text, earlier)}`;
        stopping = false;
        const inline = command.some((part) => part.includes("{prompt}"));
        const args = command.map((part) =>
          part.replace(/\{(prompt|model|instructions)\}/g, (_, name: string) => (name === "prompt" ? message : name === "model" ? (setup.model ?? "") : setup.instructions)),
        );
        return new Promise<Outcome>((resolve) => {
          const mine = spawn(args[0]!, args.slice(1), { cwd: setup.folder, env: agentEnv(setup.board.env), stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32" });
          child = mine;
          const id = randomUUID();
          let said = "";
          let errors = "";
          events.doing("Working");
          mine.stdin!.on("error", () => {});
          mine.stdin!.end(inline ? undefined : message);
          mine.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
            const clean = chunk.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
            said += clean;
            events.delta(id, clean);
            events.touched();
          });
          mine.stderr!.setEncoding("utf8").on("data", (chunk: string) => (errors = (errors + chunk).slice(-4000)));
          let over = false;
          const end = (outcome: Outcome) => {
            if (over) return;
            over = true;
            child = null;
            if (said.trim()) events.item({ id, kind: "agent", text: clip(said.trim(), 40_000) });
            events.touched();
            resolve(stopping ? { outcome: "stopped" } : outcome);
          };
          mine.on("error", (error: NodeJS.ErrnoException) => end({ outcome: "failed", error: error.code === "ENOENT" ? `${args[0]} is not installed on this computer.` : error.message }));
          mine.on("close", (code) => end(code === 0 ? { outcome: "ready" } : { outcome: "failed", error: errors.trim() || `It stopped with code ${code}.` }));
        });
      },
      interrupt() {
        stopping = true;
        if (child) endTree(child);
      },
      leash() {},
      close() {
        stopping = true;
        if (child) endTree(child);
      },
    };
  };
}
