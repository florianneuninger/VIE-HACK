import { timingSafeEqual } from "node:crypto";
import { ControlPlaneError } from "./errors";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** These start a process or attach a checkout. They are MCP-only. */
export const HTTP_BLOCKED_OPS = new Set([
  "attach_checkout",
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
  assertLocalRequest(input.host, input.origin);
  const type = input.contentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type !== "application/json") {
    throw new ControlPlaneError("unsupported_type", "Send application/json.");
  }
  if (!input.presentedToken || !tokensMatch(input.expectedToken, input.presentedToken)) {
    throw new ControlPlaneError("unauthorized", "This change needs the local token.");
  }
  if (HTTP_BLOCKED_OPS.has(input.op)) {
    throw new ControlPlaneError("forbidden", `${input.op} is only available to an agent over MCP.`);
  }
}
