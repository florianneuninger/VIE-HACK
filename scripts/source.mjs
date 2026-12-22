/** A fingerprint of everything a build is made from. It tells whether the build is still the current one. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const MADE_FROM = ["app", "src", "public", "scripts", "instrumentation.ts", "next.config.ts", "proxy.ts", "tsconfig.json", "package.json", "package-lock.json"];

export function fingerprint(root) {
  const hash = createHash("sha256");
  const add = (path) => {
    if (statSync(path).isDirectory()) return readdirSync(path).sort().forEach((name) => add(join(path, name)));
    const name = relative(root, path);
    // The build itself writes this one, and Finder writes the other.
    if (name === join("public", "crowd.mjs") || name.endsWith(".DS_Store")) return;
    hash.update(`${name}\0`).update(readFileSync(path)).update("\0");
  };
  for (const name of MADE_FROM) if (existsSync(join(root, name))) add(join(root, name));
  return hash.digest("hex");
}
