import assert from "node:assert/strict";
import { test } from "node:test";
import { limit } from "../src/server/auth.ts";

const closed = (key: string, max: number) => {
  try {
    limit(key, max);
    return false;
  } catch {
    return true;
  }
};

test("a key that is being tried stays closed, however many others come by", () => {
  for (let at = 0; at < 10; at += 1) assert.equal(closed("ada", 10), false);
  assert.equal(closed("ada", 10), true);
  for (let at = 0; at < 200_000; at += 1) {
    limit(`other-${at}`, 1);
    if (at % 20_000 === 0) assert.equal(closed("ada", 10), true);
  }
  assert.equal(closed("ada", 10), true);
  const { crowdAttempts } = globalThis as unknown as { crowdAttempts: Map<string, number[]> };
  assert.ok(crowdAttempts.size <= 50_000, `${crowdAttempts.size} are kept`);
});

test("after ten minutes it opens again", (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: 1_000_000_000 });
  limit("bob", 1);
  assert.equal(closed("bob", 1), true);
  context.mock.timers.tick(10 * 60 * 1000 + 1);
  assert.equal(closed("bob", 1), false);
});
