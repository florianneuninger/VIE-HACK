import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

function fileWithExtension(fileUrl) {
  const pathname = fileUrl.pathname;
  const candidates = [`${pathname}.ts`, `${pathname}.tsx`, `${pathname}.mts`, `${pathname}.js`];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const base = path.resolve(root, specifier.slice(2));
    const candidates = [`${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.js`, base];
    const found = candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
    if (!found) throw new Error(`Cannot resolve ${specifier}`);
    return nextResolve(pathToFileURL(found).href, context);
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
    const target = new URL(specifier, context.parentURL);
    const typed = fileWithExtension(target);
    if (typed) return nextResolve(pathToFileURL(typed).href, context);
  }
  return nextResolve(specifier, context);
}
