import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

export const repoRoot = process.cwd();

async function git(cwd, args) {
  const { stdout } = await exec("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Vie E2E",
      GIT_AUTHOR_EMAIL: "e2e@example.com",
      GIT_COMMITTER_NAME: "Vie E2E",
      GIT_COMMITTER_EMAIL: "e2e@example.com",
    },
  });
  return stdout.trim();
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export async function createFixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "vie-e2e-"));
  const checkout = path.join(dir, "checkout");
  const worktrees = path.join(dir, "worktrees");
  const dataPath = path.join(dir, "control-plane.json");
  const launchLog = path.join(dir, "launches.log");
  const bin = path.join(dir, "bin");
  await mkdir(checkout, { recursive: true });
  await mkdir(worktrees, { recursive: true });
  await mkdir(bin, { recursive: true });
  const stub = path.join(bin, "claude");
  await writeFile(
    stub,
    `#!/bin/sh
printf '%s\\n' "$PWD" >> ${JSON.stringify(launchLog)}
cat > "$PWD/.e2e-agent"
exit 0
`,
    "utf8",
  );
  await chmod(stub, 0o755);
  await git(dir, ["init", "-b", "main", checkout]);
  await writeFile(path.join(checkout, "README.md"), "# E2E checkout\n");
  await writeFile(path.join(checkout, "SPEC.md"), "# Spec\n");
  await git(checkout, ["add", "README.md", "SPEC.md"]);
  await git(checkout, ["commit", "-m", "initial"]);
  const mainHead = await git(checkout, ["rev-parse", "HEAD"]);
  return { dir, checkout, worktrees, dataPath, launchLog, bin, mainHead, git: (args) => git(checkout, args) };
}

export async function startServer(fixture) {
  const port = await freePort();
  const env = {
    ...process.env,
    VIE_TOKEN: "e2e-token",
    VIE_DATA_PATH: fixture.dataPath,
    VIE_WORKTREES_ROOT: fixture.worktrees,
    VIE_REPO_ROOT: repoRoot,
    PORT: String(port),
  };
  const child = spawn(
    process.execPath,
    [path.join(repoRoot, "node_modules", "next", "dist", "bin", "next"), "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: repoRoot, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk;
  });
  child.stderr.on("data", (chunk) => {
    log += chunk;
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`next start exited ${child.exitCode}\n${log}`);
    try {
      const response = await fetch(`${baseUrl}/api/control-plane`);
      if (response.ok) break;
    } catch {
      // The server is still binding.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (child.exitCode !== null) throw new Error(`next start exited ${child.exitCode}\n${log}`);
  try {
    const ready = await fetch(`${baseUrl}/api/control-plane`);
    if (!ready.ok) throw new Error(`control plane not ready (${ready.status})\n${log}`);
  } catch (error) {
    child.kill();
    throw error;
  }
  return {
    baseUrl,
    token: env.VIE_TOKEN,
    stop() {
      child.kill();
    },
  };
}

export function mcpEnv(fixture, agentId) {
  return {
    ...process.env,
    VIE_DATA_PATH: fixture.dataPath,
    VIE_WORKTREES_ROOT: fixture.worktrees,
    VIE_REPO_ROOT: repoRoot,
    PATH: `${fixture.bin}${path.delimiter}${process.env.PATH ?? ""}`,
    ...(agentId ? { VIE_AGENT_ID: agentId, VIE_PROJECT_ID: "prj_vie" } : {}),
  };
}

export function openMcp(env) {
  const child = spawn(process.execPath, [path.join(repoRoot, "dist", "mcp.mjs")], {
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let buffer = "";
  let stderr = "";
  const waiters = new Map();
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!line.startsWith("{")) continue;
      const message = JSON.parse(line);
      const waiter = waiters.get(message.id);
      if (waiter) {
        waiters.delete(message.id);
        waiter(message);
      }
    }
  });
  let nextId = 1;
  function request(method, params) {
    const id = nextId;
    nextId += 1;
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(id);
        reject(new Error(`MCP ${method} timed out\n${stderr}`));
      }, 15_000);
      waiters.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return response;
  }
  return {
    async start() {
      const init = await request("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "vie-e2e", version: "0.0.0" },
      });
      if (init.error) throw new Error(JSON.stringify(init.error));
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      return init.result;
    },
    async call(name, args) {
      const message = await request("tools/call", { name, arguments: args });
      if (message.error) throw new Error(JSON.stringify(message.error));
      const text = message.result?.content?.[0]?.text ?? "";
      let body = text;
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      if (message.result?.isError) {
        throw new Error(typeof body === "string" ? body : JSON.stringify(body));
      }
      return body;
    },
    close() {
      child.kill();
    },
  };
}

export async function destroyFixture(fixture) {
  await rm(fixture.dir, { recursive: true, force: true });
}
