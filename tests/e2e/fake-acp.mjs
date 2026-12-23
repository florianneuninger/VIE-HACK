/**
 * Stands in for Antigravity, Grok, Gemini and every other agent that speaks the Agent Client Protocol.
 * It is built on the protocol's official library, which refuses messages that do not follow the specification.
 * Does what its message says, one word at a time: board, ask-person, write, missing, escape, run, slow.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { agent, methods, ndJsonStream, RequestError } from "@agentclientprotocol/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

if (process.argv.includes("--broken")) readFileSync("/nowhere");
/** Some agents cannot tell an old conversation again, only carry on with it. */
const resumes = process.argv.includes("--resumes");
/** Signed in only while this file is there. */
const [, door] = process.argv.join("\n").match(/--door\n(.+)/) ?? [];
const { session, fs } = methods.client;

let folder = "";
let servers = [];
let cancelled = false;
let model = "small";
let how = "new";

const models = () => [{ id: "model", name: "Model", category: "model", type: "select", currentValue: model, options: [{ value: "small", name: "Small" }, { value: "big", name: "Big" }] }];
const open = (word) => ({ params }) => {
  if (door && !existsSync(door)) throw RequestError.authRequired();
  folder = params.cwd;
  servers = params.mcpServers;
  how = word;
  return { configOptions: models() };
};

async function withBoard(work) {
  const [server] = servers;
  const client = new Client({ name: "fake", version: "1" });
  await client.connect(new StdioClientTransport({ command: server.command, args: server.args, env: { PATH: process.env.PATH, ...Object.fromEntries(server.env.map((item) => [item.name, item.value])) } }));
  try {
    return await work(client);
  } finally {
    await client.close();
  }
}

async function prompt({ params: { sessionId, prompt }, client }) {
  cancelled = false;
  const update = (body) => client.notify(session.update, { sessionId, update: body });
  const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
  const full = prompt.at(-1).text;
  const text = full.split("\n---\n").at(-1);
  await update({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "web", description: "Searches the web", input: { hint: "query" } }] });
  await update({ sessionUpdate: "plan", entries: [{ content: "Do it", priority: "medium", status: "in_progress" }] });
  if (text.includes("everything")) await say(full.slice(full.indexOf("\n---\n")));
  if (text.includes("board")) {
    await say(
      await withBoard(async (board) => {
        const { tools } = await board.listTools();
        const state = JSON.parse((await board.callTool({ name: "read_board", arguments: {} })).content[0].text);
        await board.callTool({ name: "add_tasks", arguments: { tasks: [{ title: "Found on the way" }] } });
        return `${tools.length} tools on ${state.project.name}`;
      }),
    );
  }
  if (text.includes("ask-person")) {
    await withBoard((board) => board.callTool({ name: "ask_person", arguments: { question: "Tabs or spaces?", options: ["Tabs", "Spaces"] } }));
    return { stopReason: "end_turn" };
  }
  if (text.includes("missing")) {
    const refused = await client.request(fs.readTextFile, { sessionId, path: join(folder, "not-there.txt") }).then(() => null, (error) => error);
    await say(`missing: ${refused?.code}`);
  }
  if (text.includes("write")) {
    const path = join(folder, "hello.txt");
    const content = text.includes("bye") ? "bye\n" : "hello\n";
    await update({ sessionUpdate: "tool_call", toolCallId: "w1", title: "Write hello.txt", kind: "edit", status: "pending", locations: [{ path }] });
    const failed = await client.request(fs.writeTextFile, { sessionId, path, content }).then(() => null, (error) => error.message);
    await update({ sessionUpdate: "tool_call_update", toolCallId: "w1", status: failed ? "failed" : "completed", content: failed ? [{ type: "content", content: { type: "text", text: failed } }] : [{ type: "diff", path, oldText: null, newText: content }] });
  }
  if (text.includes("escape")) {
    const failed = await client.request(fs.writeTextFile, { sessionId, path: join(folder, "..", "outside.txt"), content: "x" }).then(() => null, (error) => error.message);
    await say(`refused: ${failed}`);
  }
  if (text.includes("run")) {
    const toolCall = { toolCallId: "r1", title: "`npm test`", kind: "execute", status: "pending", rawInput: { command: "npm test" } };
    await update({ sessionUpdate: "tool_call", ...toolCall });
    const { outcome } = await client.request(session.requestPermission, {
      sessionId,
      toolCall,
      options: [{ optionId: "a", name: "Allow once", kind: "allow_once" }, { optionId: "b", name: "Always allow npm", kind: "allow_always" }, { optionId: "c", name: "Reject", kind: "reject_once" }],
    });
    await update({ sessionUpdate: "tool_call_update", toolCallId: "r1", status: outcome.optionId === "a" ? "completed" : "failed", content: [{ type: "content", content: { type: "text", text: "all green" } }] });
  }
  if (text.includes("slow")) while (!cancelled) await new Promise((done) => setTimeout(done, 30));
  if (cancelled) return { stopReason: "cancelled" };
  await say(`model ${model}, ${full !== text ? "with" : "without"} instructions, ${how}. `);
  await say(`You said: ${text.trim()}`);
  // Crashes a moment later, when nobody is looking.
  if (text.includes("Attached:")) await say(`Pictures: ${prompt.filter((part) => part.type === "image").map((part) => `${part.mimeType} ${Buffer.from(part.data, "base64").length}`).join(", ") || "none"}.`);
  if (text.includes("fall over")) setTimeout(() => process.exit(3), 200);
  return { stopReason: "end_turn" };
}

const app = agent({ name: "fake" })
  .onRequest(methods.agent.initialize, () => ({
    protocolVersion: process.argv.includes("--newer") ? 2 : 1,
    agentCapabilities: resumes ? { sessionCapabilities: { resume: {} } } : { loadSession: true, promptCapabilities: { image: true } },
  }))
  .onRequest(methods.agent.session.new, (context) => ({ sessionId: "s1", ...open("new")(context) }))
  .onRequest(methods.agent.session.setConfigOption, ({ params }) => ((model = params.value), { configOptions: models() }))
  .onRequest(methods.agent.session.prompt, prompt)
  .onNotification(methods.agent.session.cancel, () => void (cancelled = true));
if (resumes) app.onRequest(methods.agent.session.resume, open("resumed"));
else {
  app.onRequest(methods.agent.session.load, async (context) => {
    await context.client.notify(session.update, { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "This is old and must not show up twice." } } });
    return open("loaded")(context);
  });
}
app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
