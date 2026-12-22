/** Runs agents on the server itself, in a separate process that is restarted when it stops. */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sweepFiles } from "./attachments.ts";
import { agentsHere, sweep } from "./auth.ts";
import { serverComputer } from "./computers.ts";
import { CANNOT_OPEN, crowdHome, run } from "./db.ts";
import { syncPullRequests } from "./projects.ts";

const holder = globalThis as unknown as { crowdRunner?: { child: ChildProcess | null; stopped: boolean } };

/** How this computer reaches a server that listens on `host`. */
function nearby(host: string): string {
  if (host === "" || host === "0.0.0.0") return "127.0.0.1";
  if (host === "::") return "[::1]";
  return host.includes(":") ? `[${host}]` : host;
}

export function startBackground(): void {
  if (holder.crowdRunner) return;
  try {
    begin();
  } catch (error) {
    // Next.js would carry on with half a server, which answers nothing.
    const { name, message, stack } = error as Error;
    console.error(name === CANNOT_OPEN ? message : (stack ?? message));
    process.exit(1);
  }
}

function begin(): void {
  const state: { child: ChildProcess | null; stopped: boolean } = { child: null, stopped: false };
  holder.crowdRunner = state;
  setInterval(() => void syncPullRequests().catch((error: Error) => console.error("pull requests:", error.message)), Number(process.env.CROWD_PULLS_EVERY) || 60_000).unref();

  // Whoever waited for these copies went away with the last server.
  run("update checkouts set state = 'failed', detail = 'The server was restarted in the meantime.' where state = 'preparing'");

  const clean = () => {
    sweep();
    sweepFiles();
  };
  clean();
  setInterval(clean, 24 * 60 * 60 * 1000).unref();

  const end = () => {
    state.stopped = true;
    state.child?.kill("SIGTERM");
  };
  process.once("exit", end);
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      end();
      // Next.js waits for open connections, and every open browser holds one for good.
      setTimeout(() => process.exit(0), 1500).unref();
    });
  }

  if (agentsHere() === "off") {
    run("update computers set harnesses = '[]' where is_server = 1");
    return;
  }
  if (agentsHere() === "apart") {
    // It keeps its token, so agents carry on while this server restarts.
    const file = process.env.CROWD_RUNNER_TOKEN_FILE;
    if (!file) return console.error("CROWD_AGENTS_ON_SERVER=apart needs CROWD_RUNNER_TOKEN_FILE, a file both sides can read.");
    const kept = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
    const { token } = serverComputer(kept || undefined);
    if (token !== kept) writeFileSync(file, token, { mode: 0o600 });
    return;
  }
  const script = join(/* turbopackIgnore: true */ process.cwd(), "public", "crowd.mjs");
  if (!existsSync(/* turbopackIgnore: true */ script)) {
    console.error(`${script} is missing. Run: npm run build`);
    return;
  }
  const { token } = serverComputer();
  let pause = 1000;
  const launch = () => {
    if (state.stopped) return;
    const started = Date.now();
    const child = spawn(process.execPath, [script, "serve"], {
      env: {
        ...process.env,
        CROWD_HOME: crowdHome(),
        CROWD_RUNNER_URL: `http://${nearby(process.env.HOSTNAME ?? "")}:${process.env.PORT || 3000}`,
        CROWD_RUNNER_TOKEN: token,
        ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
      },
      // Its stdin closes when this process ends, however it ends. That is its sign to stop too.
      stdio: ["pipe", "inherit", "inherit"],
    });
    state.child = child;
    child.stdin!.on("error", () => {});
    child.on("error", (error) => console.error("agents on this server:", error.message));
    child.on("exit", (code) => {
      state.child = null;
      if (state.stopped) return;
      pause = Date.now() - started > 60_000 ? 1000 : Math.min(pause * 2, 60_000);
      console.error(`The process that runs agents stopped (code ${code}). Starting it again.`);
      setTimeout(launch, pause).unref();
    });
  };
  launch();
}
