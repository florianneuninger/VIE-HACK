/** Builds public/crowd.mjs: one file that turns any computer with Node into one that runs agents. */
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

/**
 * Comes before everything else, so that an old Node says what is wrong. Ubuntu 22.04 installs Node 12.
 * That is why the rest is required and not imported, and in words that Node 12 can at least read.
 */
const FIRST = `import { createRequire as __createRequire } from "module";
const require = __createRequire(import.meta.url);
const __node = process.versions.node.split(".").map(Number);
if (__node[0] < 22 || (__node[0] === 22 && __node[1] < 13)) {
  console.error("Crowd Controll needs Node.js 22.13 or newer. This is " + process.versions.node + ".\\nGet a new one from https://nodejs.org, then run the same command again.");
  process.exit(1);
}`;

const root = fileURLToPath(new URL("..", import.meta.url));

export async function bundle() {
  await build({
    absWorkingDir: root,
    entryPoints: ["src/runner/main.ts"],
    outfile: "public/crowd.mjs",
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node12.20",
    minifySyntax: true,
    legalComments: "none",
    logLevel: "warning",
    banner: { js: FIRST },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await bundle();
