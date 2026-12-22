import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "crowd-unit-"));
process.env.CROWD_HOME = home;
after(() => rmSync(home, { recursive: true, force: true }));

test("a GitHub login never travels to a teammate's computer", async () => {
  const { run } = await import("../src/server/db.ts");
  const { seal } = await import("../src/server/crypto.ts");
  const { tokenOn } = await import("../src/server/github.ts");
  run("insert into people (id, name, role, created_at) values ('ada', 'Ada', 'owner', '')");
  run("insert into github (person_id, login, token, connected_at) values ('ada', 'ada', ?, '')", seal("secret-token"));
  assert.equal(tokenOn("ada", { is_server: 0, owner_id: "ada" }), "secret-token");
  assert.equal(tokenOn("ada", { is_server: 1, owner_id: null }), "secret-token");
  assert.equal(tokenOn("ada", { is_server: 0, owner_id: "bob" }), null);
});

test("of a log only the end up to the failure is kept", async () => {
  const { readLog } = await import("../src/server/github.ts");
  const at = "2026-01-01T00:00:00.1234567Z ";
  assert.equal(readLog(`${at}one\r\n${at}  two\r\n${at}##[error]It broke\r\n${at}Cleaning up\r\n`), "one\n  two\nError: It broke");
  assert.equal(readLog("no times, and it just ends"), "no times, and it just ends");
  assert.equal(readLog(""), "");
  const long = readLog(Array.from({ length: 5000 }, (_, index) => `${at}line ${index}`).join("\n"));
  assert.ok(long.length < 6_100 && long.startsWith("…\nline ") && long.endsWith("line 4999"), long.slice(0, 40));
});
