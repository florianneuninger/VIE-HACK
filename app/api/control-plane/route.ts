import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { allowControlPlane, assertOwnsAgent, employeeForViewer, hostedApp } from "@/src/control-plane/audience";
import { ControlPlaneError } from "@/src/control-plane/errors";
import { assertHttpOp, assertHttpRequest, assertLocalRequest, readOrCreateToken } from "@/src/control-plane/http";
import { tokenPath } from "@/src/control-plane/paths";
import { contextFromEnv, perform } from "@/src/control-plane/perform";
import { viewerFromProfile } from "@/src/control-plane/setup";
import { readControlPlane, withBoardStage } from "@/src/control-plane/store";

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
    return json({ error: error.message, code: error.code }, status);
  }
  console.error(error);
  return json({ error: "The control plane failed.", code: "internal" }, 500);
}

async function expectedToken(): Promise<string> {
  if (process.env.VIE_TOKEN && process.env.VIE_TOKEN.length > 0) return process.env.VIE_TOKEN;
  return readOrCreateToken(tokenPath());
}

function presentedToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (header && header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  const named = request.headers.get("x-vie-token");
  if (named) return named;
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("vie_token="));
  return cookie ? decodeURIComponent(cookie.slice("vie_token=".length)) : null;
}

/** The person at this machine is on every project list, so they can start their first agent there. */
function withViewer(result: object, viewer: { id: string; name: string; handle: string } | undefined): object {
  if (!viewer || !("projects" in result) || !Array.isArray(result.projects)) return result;
  return {
    ...result,
    projects: result.projects.map((project: { people?: Array<{ id: string }> }) =>
      Array.isArray(project.people) && !project.people.some((person) => person.id === viewer.id)
        ? { ...project, people: [...project.people, { id: viewer.id, name: viewer.name, handle: viewer.handle, agentCount: 0 }] }
        : project,
    ),
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const identity = await allowControlPlane(request);
    if (identity instanceof Response) return identity;
    const hosted = hostedApp();
    if (!hosted) assertLocalRequest(request.headers.get("host"), request.headers.get("origin"));
    const load = async () => {
      const ctx = contextFromEnv();
      const projectId = request.nextUrl.searchParams.get("projectId") ?? undefined;
      const result = await perform(ctx, { op: "snapshot", projectId });
      if (!hosted) {
        if (result === null || typeof result !== "object") return json(result);
        const local = await readControlPlane(ctx.dataPath, ctx.now);
        const viewer = await viewerFromProfile(ctx.dataPath, local.employees);
        if (!viewer) return json(result);
        return json({ ...withViewer(result, local.employees.find((employee) => employee.id === viewer)), viewerEmployeeId: viewer });
      }
      if (identity.kind !== "person" || result === null || typeof result !== "object") return json(result);
      const state = await readControlPlane(ctx.dataPath, ctx.now);
      return json({ ...result, viewerEmployeeId: employeeForViewer(state.employees, identity) });
    };
    return await (hosted ? withBoardStage(identity.stage, load) : load());
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const identity = await allowControlPlane(request);
    if (identity instanceof Response) return identity;
    const hosted = hostedApp();
    const contentType = request.headers.get("content-type");
    if (!hosted) {
      assertHttpRequest({
        host: request.headers.get("host"),
        origin: request.headers.get("origin"),
        contentType,
        presentedToken: presentedToken(request),
        expectedToken: await expectedToken(),
      });
    } else {
      if ((contentType?.split(";")[0]?.trim().toLowerCase() ?? "") !== "application/json") {
        throw new ControlPlaneError("unsupported_type", "Send application/json.");
      }
      const site = request.headers.get("sec-fetch-site");
      if (site !== "same-origin" && site !== "none" && (site || !request.headers.get("origin") || request.headers.get("origin") === "null")) {
        throw new ControlPlaneError("forbidden", "This page cannot change the control plane.");
      }
    }
    const body: unknown = await request.json();
    const op = body !== null && typeof body === "object" && "op" in body ? String((body as { op: unknown }).op) : "";
    assertHttpOp(op, { hosted });
    const write = async () => {
      const ctx = contextFromEnv();
      const agentId =
        body !== null && typeof body === "object" && "agentId" in body && typeof (body as { agentId: unknown }).agentId === "string"
          ? (body as { agentId: string }).agentId
          : undefined;
      if (hosted) await assertOwnsAgent(identity, agentId, ctx.dataPath, ctx.now, identity.stage);
      const result = await perform(ctx, body);
      return json(result);
    };
    return await (hosted ? withBoardStage(identity.stage, write) : write());
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
}
