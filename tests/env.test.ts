/** What agents find when the app was opened from the Dock, and what when it came from a terminal. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const base = mkdtempSync(join(tmpdir(), "crowd-env-"));
after(() => rmSync(base, { recursive: true, force: true }));

/** A login shell with a talkative profile. */
const shell = join(base, "shell");
writeFileSync(
  shell,
  `#!/bin/sh
echo "Welcome back!"
export PATH="/someone/python/bin:$PATH:/someone/tools"
export ANTHROPIC_API_KEY="from the profile"
export EDITOR="from the profile"
export NODE_ENV="from the profile"
export MOTTO="two
lines"
eval "$2"
echo "Saving session...completed."
`,
);
chmodSync(shell, 0o755);

function agentEnv(env: Record<string, string>): Record<string, string> {
  const script = `const { agentEnv } = await import(${JSON.stringify(new URL("../src/runner/env.ts", import.meta.url).href)}); console.log(JSON.stringify(agentEnv()));`;
  return JSON.parse(execFileSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], { encoding: "utf8", env: { HOME: base, SHELL: shell, ...env } as unknown as NodeJS.ProcessEnv })) as Record<string, string>;
}

test("from the Dock, agents get what the person's terminal has", () => {
  const env = agentEnv({ PATH: "/usr/bin:/bin:/usr/sbin:/sbin", EDITOR: "from the system" });
  const path = env.PATH!.split(":");
  assert.deepEqual(path.slice(0, 6), ["/someone/python/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", "/someone/tools"]);
  assert.ok(path.includes(join(base, ".local/bin")));
  assert.equal(new Set(path).size, path.length);
  assert.equal(env.ANTHROPIC_API_KEY, "from the profile");
  assert.equal(env.MOTTO, "two\nlines");
  assert.equal(env.EDITOR, "from the system");
  for (const name of ["CROWD_NODE", "NODE_ENV", "SHLVL", "PWD"]) assert.equal(env[name], undefined, name);
});

test("from a terminal, that terminal has the last word", () => {
  const env = agentEnv({ PATH: "/project/.venv/bin:/usr/bin:/bin" });
  assert.deepEqual(env.PATH!.split(":").slice(0, 3), ["/project/.venv/bin", "/usr/bin", "/bin"]);
  assert.ok(env.PATH!.includes("/someone/tools"));
  // Left out there on purpose, perhaps.
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
});

test("a shell that does not start properly is no reason to stop", () => {
  const env = agentEnv({ PATH: "/usr/bin:/bin", SHELL: "/bin/false" });
  assert.match(env.PATH!, /^\/usr\/bin:\/bin:/);
  assert.match(env.PATH!, /\/opt\/homebrew\/bin/);
});
