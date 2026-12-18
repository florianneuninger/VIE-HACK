import type { NextRequest } from "next/server";
import { ControlPlaneError } from "@/src/control-plane/errors";
import { contextFromEnv, perform } from "@/src/control-plane/perform";

function failed(error: unknown): Response {
  if (error instanceof ControlPlaneError) {
    const status = error.code === "unknown_op" ? 404 : 400;
    return Response.json({ error: error.message, code: error.code }, { status });
  }
  console.error(error);
  return Response.json({ error: "The control plane failed.", code: "internal" }, { status: 500 });
}

export async function GET(request: NextRequest): Promise<Response> {
  const projectId = request.nextUrl.searchParams.get("projectId") ?? undefined;
  try {
    const result = await perform(contextFromEnv(), { op: "snapshot", projectId });
    return Response.json(result);
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const body: unknown = await request.json();
    const result = await perform(contextFromEnv(), body);
    return Response.json(result);
  } catch (error) {
    return failed(error);
  }
}
