import { randomBytes, timingSafeEqual } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ControlPlaneError } from "./errors";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** These start a process for an agent. They are MCP-only. */
export const HTTP_BLOCKED_OPS = new Set([
  "register_agent",
  "delegate_task",
  "task_cancel",
  "task_complete",
]);

export function hostnameOf(hostHeader: string | null): string | null {
  if (!hostHeader) return null;
  if (hostHeader.startsWith("[")) {
    const end = hostHeader.indexOf("]");
    return end === -1 ? null : hostHeader.slice(0, end + 1).toLowerCase();
  }
  return (hostHeader.split(":")[0] ?? "").toLowerCase() || null;
}

export function assertLocalRequest(host: string | null, origin: string | null): void {
  const name = hostnameOf(host);
  if (!name || !LOCAL_HOSTS.has(name)) {
    throw new ControlPlaneError("forbidden", "The control plane accepts localhost only.");
  }
  if (!origin) return;
  let originHost = "";
  try {
    originHost = new URL(origin).hostname.toLowerCase();
  } catch {
    throw new ControlPlaneError("forbidden", "The origin is not local.");
  }
  if (originHost === "::1") originHost = "[::1]";
  if (!LOCAL_HOSTS.has(originHost)) {
    throw new ControlPlaneError("forbidden", "The origin is not local.");
  }
}

async function readTokenFile(file: string): Promise<string | null> {
  try {
    const existing = (await readFile(file, "utf8")).trim();
    return existing.length > 0 ? existing : null;
  } catch {
    return null;
  }
}

/** One token file, even when two requests create it at the same time. */
export async function readOrCreateToken(file: string): Promise<string> {
  const existing = await readTokenFile(file);
  if (existing) return existing;
  const token = randomBytes(32).toString("hex");
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(temporary, `${token}\n`, { mode: 0o600 });
  try {
    await link(temporary, file);
    return token;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EEXIST") throw error;
    const winner = await readTokenFile(file);
    if (winner) return winner;
    throw error;
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

function tokensMatch(expected: string, presented: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(presented);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export function assertHttpWrite(input: {
  host: string | null;
  origin: string | null;
  contentType: string | null;
  op: string;
  presentedToken: string | null;
  expectedToken: string;
}): void {
  assertHttpRequest(input);
  assertHttpOp(input.op);
}

/** Localhost, JSON, and the token. Checked once, before the body is parsed. */
export function assertHttpRequest(input: {
  host: string | null;
  origin: string | null;
  contentType: string | null;
  presentedToken: string | null;
  expectedToken: string;
}): void {
  assertLocalRequest(input.host, input.origin);
  const type = input.contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type !== "application/json") {
    throw new ControlPlaneError("unsupported_type", "Send application/json.");
  }
  if (!input.presentedToken || !tokensMatch(input.expectedToken, input.presentedToken)) {
    throw new ControlPlaneError("unauthorized", "This change needs the local token.");
  }
}

export function httpBlockedMessage(op: string): string {
  if (op === "register_agent" || op === "attach_checkout") return `${op} is not available over HTTP.`;
  return `${op} is only available to an agent over MCP.`;
}

/** Setup ops and attaching a checkout work from this machine only, never on a hosted copy. */
export const LOCAL_ONLY_OPS = new Set([
  "attach_checkout",
  "setup_status",
  "check_harnesses",
  "save_profile",
  "add_harness",
  "remove_harness",
  "add_project",
  "remove_project",
  "start_agent",
  "stop_agent",
  "chat_send",
  "chat_read",
]);

export function assertHttpOp(op: string, options: { hosted?: boolean } = {}): void {
  if (HTTP_BLOCKED_OPS.has(op)) throw new ControlPlaneError("forbidden", httpBlockedMessage(op));
  if (options.hosted && LOCAL_ONLY_OPS.has(op)) {
    throw new ControlPlaneError("forbidden", `${op} is only available in the desktop app.`);
  }
}
