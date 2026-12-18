import { open, lstat, mkdir, readFile, realpath } from "node:fs/promises";
import { constants } from "node:fs";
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

function isInside(rootReal: string, candidate: string): boolean {
  return candidate === rootReal || candidate.startsWith(`${rootReal}${path.sep}`);
}

async function rejectOutside(rootReal: string, candidate: string): Promise<void> {
  const resolved = await realpath(candidate);
  if (!isInside(rootReal, resolved)) {
    throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
  }
}

export async function readMarkdown(root: string, relativePath: string): Promise<string> {
  const full = resolveInside(root, relativePath);
  const rootReal = await realpath(root);
  await rejectOutside(rootReal, full);
  return readFile(await realpath(full), "utf8");
}

export async function writeMarkdown(root: string, relativePath: string, body: string): Promise<void> {
  const full = resolveInside(root, relativePath);
  const rootReal = await realpath(root);
  const parts = path.relative(path.resolve(root), full).split(path.sep).filter((part) => part.length > 0);
  let current = rootReal;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const next = path.join(current, parts[index] ?? "");
    try {
      const info = await lstat(next);
      if (info.isSymbolicLink()) {
        const target = await realpath(next);
        if (!isInside(rootReal, target)) {
          throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
        }
        current = target;
        continue;
      }
      if (!info.isDirectory()) {
        throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
      }
      current = next;
    } catch (error) {
      if (error instanceof ControlPlaneError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw error;
      await mkdir(next, { recursive: true });
      current = await realpath(next);
      if (!isInside(rootReal, current)) {
        throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
      }
    }
  }
  const dest = path.join(current, parts[parts.length - 1] ?? "");
  try {
    const info = await lstat(dest);
    if (info.isSymbolicLink()) {
      throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
    }
  } catch (error) {
    if (error instanceof ControlPlaneError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
  }
  let handle;
  try {
    handle = await open(dest, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o644);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ELOOP") throw new ControlPlaneError("invalid_path", "That path leaves the checkout.");
    throw error;
  }
  try {
    await handle.writeFile(body, "utf8");
  } finally {
    await handle.close();
  }
}
