/** Computers that run agents connect here. */
import { z } from "zod";
import { handleReports } from "@/src/server/agents";
import { fileForComputer } from "@/src/server/attachments";
import { computerForToken, redeemLinkCode } from "@/src/server/computers";
import { connectComputer } from "@/src/server/hub";
import { bearer, body, clientAddress, eventStream, failed, fileResponse, json, SIZE } from "@/src/server/http";
import { Oops } from "@/src/server/oops";
import type { Numbered, Reports } from "@/src/shared/protocol";

function computer(request: Request) {
  const row = computerForToken(bearer(request));
  if (!row) throw new Oops("unlinked", "This computer is no longer linked. Connect it again from Settings → Computers.", 401);
  return row;
}

export async function GET(request: Request, { params }: RouteContext<"/api/runner/[part]">): Promise<Response> {
  try {
    const { part } = await params;
    if (part !== "stream" && part !== "file") throw new Oops("not_found", "Nothing here.", 404);
    const row = computer(request);
    const query = new URL(request.url).searchParams;
    if (part === "file") return fileResponse(request, fileForComputer(row.id, query.get("id") ?? ""));
    const from = query.has("run") ? { run: query.get("run")!.slice(0, 100), got: Number(query.get("got")) || 0 } : null;
    return eventStream<Numbered>(request, (send, close) => connectComputer(row.id, send, close, from));
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request, { params }: RouteContext<"/api/runner/[part]">): Promise<Response> {
  try {
    const { part } = await params;
    if (part === "link") {
      const input = z.object({ code: z.string().max(40), name: z.string().max(200) }).parse(await body(request, SIZE.stranger));
      return json(redeemLinkCode(input.code, input.name, clientAddress(request)));
    }
    if (part !== "report") throw new Oops("not_found", "Nothing here.", 404);
    const row = computer(request);
    handleReports(row.id, (await body(request, SIZE.computer)) as Reports);
    return json({});
  } catch (error) {
    return failed(error);
  }
}
