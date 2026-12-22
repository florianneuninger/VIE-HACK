import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { stayLinked } from "../src/runner/link.ts";
import type { Order, Report } from "../src/shared/protocol.ts";

process.env.CROWD_ONLY_PRACTICE = "1";
process.env.CROWD_PLAIN_PATH = "1";
// Looking for the program called "slow" takes a second.
const tools = mkdtempSync(join(tmpdir(), "crowd-link-"));
writeFileSync(join(tools, "sh"), '#!/bin/sh\n[ "$4" = slow ] && sleep 1\nexec /bin/sh "$@"\n', { mode: 0o755 });
process.env.PATH = `${tools}${delimiter}${process.env.PATH}`;

test("when agents are added quickly, the newest list wins, however long an older look takes", { timeout: 30_000 }, async () => {
  const reports: Report[] = [];
  const own = (id: string, program: string) => ({ id, label: id, command: [program] });
  const orders: Order[] = [
    { type: "hello", computerId: "c", custom: [own("old", "slow")], build: null, beat: 20_000 },
    { type: "hello", computerId: "c", custom: [own("old", "node"), own("new", "node")], build: null, beat: 20_000 },
  ];
  const server = createServer((request, response) => {
    if (request.url?.startsWith("/api/runner/stream")) {
      response.writeHead(200, { "content-type": "text/event-stream" });
      for (const order of orders) response.write(`data: ${JSON.stringify(order)}\n\n`);
      return;
    }
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      reports.push(...(JSON.parse(body) as { reports: Report[] }).reports);
      response.end("{}");
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const over = new AbortController();
  const linked = stayLinked({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: "t", signal: over.signal });
  const lists = () => reports.flatMap((report) => (report.type === "harnesses" ? [report.harnesses.map((item) => item.id)] : []));
  try {
    while (lists().length === 0) await new Promise((done) => setTimeout(done, 50));
    // Long enough for the slow one to arrive too, if it were still sent.
    await new Promise((done) => setTimeout(done, 2000));
    assert.ok(lists().at(-1)!.includes("new"), "the older look replaced the newer one");
  } finally {
    over.abort();
    server.closeAllConnections();
    server.close();
    await linked;
    rmSync(tools, { recursive: true, force: true });
  }
});
