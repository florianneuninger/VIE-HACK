/** Agents use the board through here. See src/runner/mcp.ts. */
import { bearer, body, failed, json, SIZE } from "@/src/server/http";
import { Oops } from "@/src/server/oops";
import { agentForToken, useTool as callTool } from "@/src/server/tools";

export async function POST(request: Request, { params }: RouteContext<"/api/tools/[tool]">): Promise<Response> {
  try {
    const agent = agentForToken(bearer(request));
    if (!agent) throw new Oops("finished", "This agent is finished. The board does not take changes from it any more.", 401);
    return json(callTool(agent, (await params).tool, await body(request, SIZE.person)));
  } catch (error) {
    return failed(error);
  }
}
