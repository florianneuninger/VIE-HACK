/** The project people can practise on. Small enough to read in a minute, real enough to change. */
export const SAMPLE_FILES: Record<string, string> = {
  "package.json": `{
  "name": "tide-clock",
  "version": "1.0.0",
  "type": "module",
  "private": true,
  "scripts": { "start": "node clock.js", "test": "node --test" }
}
`,
  "clock.js": `import { nextHighTide, formatTime } from "./tide.js";

const now = new Date();
const next = nextHighTide(now);

console.log(\`Next high tide: \${formatTime(next)}\`);
`,
  "tide.js": `/** High tide comes back every 12 hours and 25 minutes. */
const CYCLE_MINUTES = 12 * 60 + 25;

/** A high tide we know about. */
const KNOWN = Date.UTC(2026, 0, 1, 3, 10);

export function nextHighTide(from) {
  const cycle = CYCLE_MINUTES * 60_000;
  const passed = Math.floor((from.getTime() - KNOWN) / cycle);
  return new Date(KNOWN + (passed + 1) * cycle);
}

export function formatTime(date) {
  return date.toISOString().slice(11, 16);
}

export function parseTime(text) {
  const [hours, minutes] = text.split(":").map(Number);
  return hours * 60 + minutes;
}
`,
  "test/tide.test.js": `import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTime, nextHighTide, parseTime } from "../tide.js";

test("the next high tide is in the future", () => {
  const from = new Date("2026-03-01T12:00:00Z");
  assert.ok(nextHighTide(from) > from);
});

test("times read as hours and minutes", () => {
  assert.equal(formatTime(new Date("2026-03-01T09:05:00Z")), "09:05");
  assert.equal(parseTime("09:05"), 545);
});
`,
};
