import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { ControlPlaneError } from "@/src/control-plane/errors";
import { assertLocalRequest, readOrCreateToken } from "@/src/control-plane/http";
import { tokenPath } from "@/src/control-plane/paths";

function failed(error: unknown): Response {
  if (error instanceof ControlPlaneError) {
    const status = error.code === "forbidden" ? 403 : 400;
    return Response.json({ error: error.message, code: error.code }, { status });
  }
  console.error(error);
  return Response.json({ error: "The control plane failed.", code: "internal" }, { status: 500 });
}

/** The local page needs the write token. Other origins cannot read this response. */
export async function GET(request: NextRequest): Promise<Response> {
  try {
    assertLocalRequest(request.headers.get("host"), request.headers.get("origin"));
    const token =
      process.env.VIE_TOKEN && process.env.VIE_TOKEN.length > 0
        ? process.env.VIE_TOKEN
        : await readOrCreateToken(tokenPath());
    return Response.json({ token });
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
}
