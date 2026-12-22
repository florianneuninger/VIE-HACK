import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let own: string | null | undefined;

/** Which build of the program for computers this server hands out. Theirs should be the same one. */
export function runnerBuild(): string | null {
  if (own !== undefined) return own;
  try {
    const file = readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "public", "crowd.mjs"));
    return (own = createHash("sha256").update(file).digest("hex").slice(0, 12));
  } catch {
    return (own = null);
  }
}

/** Computers say "2.0.0+<build>", with ".app" at the end when it is the desktop app. */
export function updateFor(version: string | null): "command" | "app" | null {
  const current = runnerBuild();
  if (!version || !current) return null;
  const [build, app] = (version.split("+")[1] ?? "").split(".");
  return build === current ? null : app === "app" ? "app" : "command";
}
