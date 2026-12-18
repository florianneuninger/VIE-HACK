import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { ControlPlaneError } from "@/src/control-plane/errors";
import { assertHttpWrite, assertLocalRequest, HTTP_BLOCKED_OPS } from "@/src/control-plane/http";
import { tokenPath } from "@/src/control-plane/paths";
import { contextFromEnv, perform } from "@/src/control-plane/perform";

function failed(error: unknown): Response {
  if (error instanceof ControlPlaneError) {
    const status =
      error.code === "unauthorized"
        ? 401
        : error.code === "forbidden"
          ? 403
          : error.code === "unsupported_type"
            ? 415
            : error.code === "unknown_op"
              ? 404
              : 400;
    return Response.json({ error: error.message, code: error.code }, { status });
  }
  console.error(error);
  return Response.json({ error: "The control plane failed.", code: "internal" }, { status: 500 });
}

async function expectedToken(): Promise<string> {
  if (process.env.VIE_TOKEN && process.env.VIE_TOKEN.length > 0) return process.env.VIE_TOKEN;
  const file = tokenPath();
  try {
    const existing = (await readFile(file, "utf8")).trim();
    if (existing.length > 0) return existing;
  } catch {
    // Create the token below.
  }
  const token = randomBytes(32).toString("hex");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${token}\n`, { mode: 0o600 });
  return token;
}

function presentedToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (header && header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return request.headers.get("x-vie-token");
}

function tokensMatch(expected: string, presented: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(presented);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export async function GET(request: NextRequest): Promise<Response> {
  try {
    assertLocalRequest(request.headers.get("host"), request.headers.get("origin"));
    const projectId = request.nextUrl.searchParams.get("projectId") ?? undefined;
    const result = await perform(contextFromEnv(), { op: "snapshot", projectId });
    return Response.json(result);
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    assertLocalRequest(request.headers.get("host"), request.headers.get("origin"));
    const contentType = request.headers.get("content-type");
    if ((contentType?.split(";")[0]?.trim().toLowerCase() ?? "") !== "application/json") {
      throw new ControlPlaneError("unsupported_type", "Send application/json.");
    }
    const presented = presentedToken(request);
    const expected = await expectedToken();
    if (!presented || !tokensMatch(expected, presented)) {
      throw new ControlPlaneError("unauthorized", "This change needs the local token.");
    }
    const body: unknown = await request.json();
    const op = body !== null && typeof body === "object" && "op" in body ? String((body as { op: unknown }).op) : "";
    if (HTTP_BLOCKED_OPS.has(op)) {
      throw new ControlPlaneError("forbidden", `${op} is only available to an agent over MCP.`);
    }
    assertHttpWrite({
      host: request.headers.get("host"),
      origin: request.headers.get("origin"),
      contentType,
      op,
      presentedToken: presented,
      expectedToken: expected,
    });
    const result = await perform(contextFromEnv(), body);
    return Response.json(result);
  } catch (error) {
    return failed(error);
  }
}
