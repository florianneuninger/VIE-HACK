import type { NextRequest } from "next/server";
import { ControlPlaneError } from "@/src/control-plane/errors";
import { assertHttpOp, assertHttpRequest, assertLocalRequest, readOrCreateToken } from "@/src/control-plane/http";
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
  return readOrCreateToken(tokenPath());
}

function presentedToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (header && header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return request.headers.get("x-vie-token");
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
    const presented = presentedToken(request);
    const expected = await expectedToken();
    assertHttpRequest({
      host: request.headers.get("host"),
      origin: request.headers.get("origin"),
      contentType: request.headers.get("content-type"),
      presentedToken: presented,
      expectedToken: expected,
    });
    const body: unknown = await request.json();
    const op = body !== null && typeof body === "object" && "op" in body ? String((body as { op: unknown }).op) : "";
    assertHttpOp(op);
    const result = await perform(contextFromEnv(), body);
    return Response.json(result);
  } catch (error) {
    return failed(error);
  }
}
