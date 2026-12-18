import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { allowControlPlane, hostedApp } from "@/src/control-plane/audience";
import { ControlPlaneError } from "@/src/control-plane/errors";
import { assertLocalRequest, readOrCreateToken } from "@/src/control-plane/http";
import { tokenPath } from "@/src/control-plane/paths";

function failed(error: unknown): Response {
  if (error instanceof ControlPlaneError) {
    const status = error.code === "forbidden" ? 403 : 400;
    return Response.json({ error: error.message, code: error.code }, { status, headers: { "cache-control": "private, no-store" } });
  }
  console.error(error);
  return Response.json({ error: "The control plane failed.", code: "internal" }, { status: 500 });
}

/** Confirms the viewer. The write token is never included in the body. */
export async function GET(request: NextRequest): Promise<Response> {
  try {
    const identity = await allowControlPlane(request);
    if (identity instanceof Response) return identity;
    const headers = new Headers({ "content-type": "application/json", "cache-control": "private, no-store" });
    if (!hostedApp()) {
      assertLocalRequest(request.headers.get("host"), request.headers.get("origin"));
      const token =
        process.env.VIE_TOKEN && process.env.VIE_TOKEN.length > 0
          ? process.env.VIE_TOKEN
          : await readOrCreateToken(tokenPath());
      headers.set(
        "set-cookie",
        `vie_token=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`,
      );
    }
    return new Response(JSON.stringify({ authenticated: true }), { headers });
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
}
