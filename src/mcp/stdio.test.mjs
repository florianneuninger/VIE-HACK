import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import test from "node:test";

test("the bundled MCP server answers initialize", async () => {
  const child = spawn(process.execPath, [path.join(process.cwd(), "dist", "mcp.mjs")], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const response = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`no initialize response\nstdout: ${stdout}\nstderr: ${stderr}`));
    }, 8000);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      const line = stdout.split("\n").find((item) => item.trim().startsWith("{"));
      if (!line) return;
      clearTimeout(timer);
      resolve(line);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`mcp exited ${code}\nstdout: ${stdout}\nstderr: ${stderr}`));
    });
  });
  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "vie-test", version: "0.0.0" },
      },
    })}\n`,
  );
  const line = await response;
  const parsed = JSON.parse(line);
  assert.equal(parsed.id, 1);
  assert.equal(parsed.result.serverInfo.name, "vie-hack");
  child.kill();
});
