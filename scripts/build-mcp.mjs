import { mkdir } from "node:fs/promises";
import * as esbuild from "esbuild";

await mkdir("dist", { recursive: true });
await esbuild.build({
  entryPoints: ["src/mcp/stdio.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: "dist/mcp.mjs",
  target: "node22",
  logLevel: "warning",
});
