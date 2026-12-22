/**
 * Crowd Controll on a computer that runs agents.
 *
 *   node crowd.mjs connect https://crowd.example.com AB12-CD34   link this computer
 *   node crowd.mjs connect                                       start again later
 *   node crowd.mjs mcp                                           board tools, started by agents
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { home, VERSION } from "./env.ts";
import { computerName, stayLinked, Unlinked } from "./link.ts";

interface Saved {
  url: string;
  token: string;
}

const file = () => join(home(), "link.json");

async function link(url: string, code: string): Promise<Saved> {
  const response = await fetch(`${url}/api/runner/link`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, name: computerName() }),
  }).catch(() => {
    throw new Error(`${url} does not answer. Check the address.`);
  });
  const result = (await response.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!response.ok || !result.token) throw new Error(result.error ?? `${url} is not a Crowd Controll server.`);
  await mkdir(home(), { recursive: true, mode: 0o700 });
  await writeFile(file(), JSON.stringify({ url, token: result.token }), { mode: 0o600 });
  return { url, token: result.token };
}

async function connect(args: string[]): Promise<void> {
  if (process.platform === "win32") throw new Error("On Windows this runs inside WSL. Open a WSL terminal (type wsl) and paste the same command there. WSL needs its own Node.js, git and coding agents.");
  const [address, code] = args;
  let saved: Saved;
  if (address && code) {
    const url = new URL(/^https?:\/\//.test(address) ? address : `https://${address}`);
    const near = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "http:" && !near && !process.env.CROWD_ALLOW_HTTP) {
      throw new Error("That address is not encrypted. Use https://, or set CROWD_ALLOW_HTTP=1 if your network is private.");
    }
    saved = await link(url.origin, code);
    console.log(`Linked to ${url.host}.`);
  } else {
    const raw = await readFile(file(), "utf8").catch(() => null);
    if (!raw) throw new Error("This computer is not linked yet. Copy the command from Settings → Computers in Crowd Controll.");
    saved = JSON.parse(raw) as Saved;
  }
  const over = new AbortController();
  let hits = 0;
  for (const name of ["SIGINT", "SIGTERM"] as const) {
    process.on(name, () => {
      if (++hits > 1) process.exit(1);
      over.abort();
      setTimeout(() => process.exit(0), 3500).unref();
    });
  }
  let last = "";
  let told = false;
  try {
    await stayLinked({
      ...saved,
      signal: over.signal,
      onState(state, detail) {
        if (state === "outdated") {
          if (!told) console.log(`The server has another version of this program. To update, stop this one with Ctrl+C and run:\n  curl -fsSL ${saved.url}/crowd.mjs -o crowd.mjs && node crowd.mjs connect`);
          told = true;
          return;
        }
        if (state === last) return;
        last = state;
        console.log(state === "connected" ? "Connected. Agents can run here while this window stays open." : `Lost the server (${detail}). Trying again…`);
      },
    });
  } catch (error) {
    if (error instanceof Unlinked) await rm(file(), { force: true });
    throw error;
  }
}

/** Runs agents for the server: started by it and ending with it, or in a container of its own with the token in a file. */
async function serve(): Promise<void> {
  const url = process.env.CROWD_RUNNER_URL;
  const token = process.env.CROWD_RUNNER_TOKEN;
  const tokenFile = process.env.CROWD_RUNNER_TOKEN_FILE;
  if (!url || (!token && !tokenFile)) throw new Error("This is started by the server, not by hand.");
  delete process.env.CROWD_RUNNER_TOKEN;
  const over = new AbortController();
  const end = () => {
    over.abort();
    setTimeout(() => process.exit(0), 3500).unref();
  };
  process.on("SIGTERM", end);
  process.on("SIGINT", end);
  if (token) {
    process.stdin.resume().on("end", end).on("error", end);
    return stayLinked({ url, token, signal: over.signal });
  }
  while (!over.signal.aborted) {
    const found = (await readFile(tokenFile!, "utf8").catch(() => "")).trim();
    if (found) {
      console.log("Ready to run agents.");
      await stayLinked({ url, token: found, signal: over.signal }).catch((error) => {
        if (!(error instanceof Unlinked)) throw error;
      });
    }
    // The server has not written it yet, or replaced it.
    await new Promise((done) => setTimeout(done, 2000));
  }
}

const [command, ...rest] = process.argv.slice(2);
const run =
  command === "connect"
    ? connect(rest)
    : command === "serve"
      ? serve()
      : command === "mcp"
        ? import("./mcp.ts").then((mcp) => mcp.serveBoard())
        : command === "--version"
          ? Promise.resolve(console.log(VERSION))
          : Promise.reject(new Error("Usage: node crowd.mjs connect https://your-server CODE"));

run.then(
  () => {
    if (command !== "mcp") process.exit(0);
  },
  (error: Error) => {
    console.error(error.message);
    process.exit(1);
  },
);
