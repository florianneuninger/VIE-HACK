/** Builds the runner, then the server, into .next/standalone: a folder that runs anywhere with Node alone. */
import { spawnSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "./bundle.mjs";
import { fingerprint } from "./source.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const from = fingerprint(root);
await bundle();
const { status } = spawnSync(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});
if (status !== 0) process.exit(status ?? 1);
const out = join(root, ".next/standalone");
for (const [source, to] of [["public", "public"], [".next/static", ".next/static"], ["scripts/start.mjs", "scripts/start.mjs"], ["scripts/backup.mjs", "scripts/backup.mjs"]]) {
  cpSync(join(root, source), join(out, to), { recursive: true });
}
writeFileSync(join(out, "source.hash"), from);
