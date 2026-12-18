import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { processStartMark, sameProcessStart, stopAgentProcess } from "./processes";

test("a missing start mark does not signal the pid", () => {
  const mark = processStartMark(process.pid);
  assert.equal(stopAgentProcess(process.pid, null), false);
  assert.equal(stopAgentProcess(process.pid, ""), false);
  assert.equal(processStartMark(process.pid), mark);
});

test("a different start mark is not the process we started", () => {
  const mark = processStartMark(process.pid);
  assert.equal(stopAgentProcess(process.pid, "not-this-process"), true);
  assert.equal(processStartMark(process.pid), mark);
  // Linux marks are tick counts, macOS marks are `ps -o lstart=` dates, so compare as given.
  assert.equal(sameProcessStart(mark, mark), mark !== null);
  if (mark !== null && Number.isFinite(Number(mark))) assert.equal(sameProcessStart(mark, Number(mark)), true);
});

test("a gone pid counts as stopped", () => {
  assert.equal(stopAgentProcess(null, null), true);
  assert.equal(stopAgentProcess(null, "1"), true);
});

test("the recorded start mark stops that process", async () => {
  const child = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
  const pid = child.pid;
  assert.ok(pid);
  const mark = processStartMark(pid);
  assert.ok(mark);
  assert.equal(stopAgentProcess(pid, mark), true);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(processStartMark(pid), null);
  child.unref();
});
