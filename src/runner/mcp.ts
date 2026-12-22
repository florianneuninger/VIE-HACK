/** The board, as tools for an agent. Started by the agent's program; talks to the server over HTTP. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TOOLS } from "../shared/tools.ts";
import { VERSION } from "./env.ts";

export async function serveBoard(): Promise<void> {
  const url = process.env.CROWD_URL;
  const token = process.env.CROWD_AGENT_TOKEN;
  if (!url || !token) throw new Error("This is started by Crowd Controll, not by hand.");
  const server = new McpServer({ name: "crowd", version: VERSION });

  async function use(tool: string, input: unknown) {
    try {
      const response = await fetch(`${url}/api/tools/${tool}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(input ?? {}),
        signal: AbortSignal.timeout(30_000),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) return { isError: true, content: [{ type: "text" as const, text: result.error ?? "The board did not accept that." }] };
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 1) }] };
    } catch {
      return { isError: true, content: [{ type: "text" as const, text: "The board cannot be reached right now. Carry on without it." }] };
    }
  }
  for (const [name, { about, input }] of Object.entries(TOOLS)) {
    // Programs with a question of their own do not need a second way to ask.
    if (name === "ask_person" && process.env.CROWD_CAN_ASK === "1") continue;
    server.registerTool(name, { description: about, inputSchema: input.shape, annotations: { readOnlyHint: name === "read_board", destructiveHint: false, openWorldHint: false } }, ((given: unknown) => use(name, given)) as never);
  }
  await server.connect(new StdioServerTransport());
}
