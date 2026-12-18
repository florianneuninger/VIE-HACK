import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { ControlPlaneError } from "@/src/control-plane/errors";

export function resolveInside(root: string, relativePath: string): string {
  const normalized = relativePath.replaceAll("\\", "/");
  if (path.isAbsolute(normalized) || path.posix.isAbsolute(normalized)) {
    throw new ControlPlaneError("invalid_path", "Use a path inside the checkout.");
  }
  const parts = normalized.split("/").filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => part === ".." || part === ".")) {
    throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
  }
  const rootResolved = path.resolve(root);
  const full = path.resolve(rootResolved, parts.join(path.sep));
  if (full !== rootResolved && !full.startsWith(`${rootResolved}${path.sep}`)) {
    throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
  }
  if (!full.endsWith(".md")) {
    throw new ControlPlaneError("not_markdown", "Only markdown files open in this workspace.");
  }
  return full;
}

export async function readMarkdown(root: string, relativePath: string): Promise<string> {
  return readFile(resolveInside(root, relativePath), "utf8");
}

export async function writeMarkdown(root: string, relativePath: string, body: string): Promise<void> {
  const full = resolveInside(root, relativePath);
  await mkdir(path.dirname(full), { recursive: true });
  const rootReal = await realpath(root);
  const parentReal = await realpath(path.dirname(full));
  if (parentReal !== rootReal && !parentReal.startsWith(`${rootReal}${path.sep}`)) {
    throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
  }
  try {
    const info = await lstat(full);
    if (info.isSymbolicLink()) {
      throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
    }
  } catch (error) {
    if (error instanceof ControlPlaneError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
  }
  await writeFile(full, body, "utf8");
}
