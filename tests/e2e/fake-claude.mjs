/**
 * Stands in for Claude Code, which needs a login. Speaks as much of its language as one simple turn takes,
 * and forgets every conversation as soon as it ends, the way the real one does after some weeks.
 * "background command" and "background helper" play back what version 2.1.356 does when it leaves something running.
 * The same goes for planning, questions on the side, and for summing up, after which it repeats what it kept.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("2.1.0 (Claude Code)");
  process.exit(0);
}
if (args[0] === "auth") {
  console.log('{ "loggedIn": true }');
  process.exit(0);
}
const write = (event) => console.log(JSON.stringify(event));
const old = args.includes("--resume") ? args[args.indexOf("--resume") + 1] : null;
const session = `new-${process.pid}`;
const init = () => write({ type: "system", subtype: "init", session_id: session });
const speak = (text) => {
  last = { type: "assistant", uuid: randomUUID(), session_id: session, parent_tool_use_id: null, message: { id: `m-${Date.now()}`, content: [{ type: "text", text }] } };
  write(last);
};
const result = () => write({ type: "result", subtype: "success", is_error: false, session_id: session, result: "" });
const running = (...types) => write({ type: "system", subtype: "background_tasks_changed", session_id: session, tasks: types.map((task_type, index) => ({ task_id: `t${index}`, task_type })) });
const asks = (id, command) => write({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command } } });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const answers = new Map();
const after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
let model = after("--model") ?? "default";
let effort = after("--effort");
let mode = after("--permission-mode") ?? "default";
let last = null;
const MODELS = [
  { value: "default", displayName: "Default (recommended)", supportedEffortLevels: ["low", "high", "xhigh"] },
  { value: "big", displayName: "Big", supportedEffortLevels: ["low", "high", "xhigh"] },
  { value: "small", displayName: "Small", supportedEffortLevels: null },
];
const COMMANDS = [
  { name: "shipit", description: "Ships it\nIn two lines", argumentHint: "<where>" },
  { name: "compact", description: "Its own words for this", argumentHint: "" },
  { name: "__hidden", description: "Not for people", argumentHint: "" },
];
/** Asks before using a tool, and waits. */
let asked = 0;
const mayUse = (tool_name, input) => {
  const id = `use-${++asked}`;
  const answer = new Promise((done) => answers.set(id, done));
  write({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name, input } });
  return answer;
};
const into = (next) => write({ type: "system", subtype: "status", status: null, permissionMode: (mode = next), session_id: session });

async function planFirst(wish) {
  const write = await mayUse("Write", { file_path: "shed.txt", content: "x" });
  for (let plan = `# ${wish}\n\n1. ${wish}\n2. Look at it (writing: ${write.behavior})`; ; ) {
    const answer = await mayUse("ExitPlanMode", { plan, planFilePath: "/nowhere.md" });
    if (answer.behavior === "allow") {
      into("default");
      return speak(`I follow: ${answer.updatedInput.plan}`);
    }
    plan = `# Again\n\n1. ${answer.message}`;
  }
}

function control({ subtype, ...request }) {
  if (subtype === "initialize") return { models: MODELS, commands: COMMANDS };
  if (subtype === "set_model") model = request.model;
  if (subtype === "apply_flag_settings") effort = request.settings.effortLevel;
  if (subtype === "set_permission_mode") into(request.mode);
  if (subtype === "side_question") return { response: `On the side: ${request.question}`, synthetic: false };
  if (subtype === "get_context_usage") return { totalTokens: 1200, maxTokens: 200000, categories: [{ name: "Messages", tokens: 1000, kind: "used" }, { name: "Skills", tokens: 200, kind: "used" }, { name: "Free space", tokens: 198800, kind: "free" }] };
  if (subtype === "get_usage") return { rate_limits: { five_hour: { utilization: 12, resets_at: "2030-01-01T00:00:00Z" }, seven_day: null } };
  if (subtype === "mcp_status") return { mcpServers: [{ name: "plugin:tools:notes", status: "needs-auth" }] };
  return {};
}

async function act(content) {
  init();
  const { text } = content.at(-1);
  const pictures = content.filter((part) => part.type === "image");
  const [, attached] = text.split(/(?:^|\n\n)Attached:\n/);
  if (attached) {
    const files = attached.split("\n").map((line) => ({ path: line.slice(2), bytes: readFileSync(line.slice(2)) }));
    speak(JSON.stringify({ pictures: pictures.map(({ source }) => [source.media_type, Buffer.from(source.data, "base64").length]), files: files.map(({ path, bytes }) => [path, bytes.length]) }));
    return result();
  }
  if (/two at once/.test(text)) {
    asks("one", "npm test");
    asks("two", "npm run build");
    return;
  }
  if (/background command/.test(text)) {
    speak("It runs in the background.");
    running("local_bash");
    result();
    await wait(1500);
    running();
    init();
    const answer = new Promise((done) => answers.set("later", done));
    asks("later", "touch after.txt");
    speak(`You said ${(await answer).behavior}.`);
    return result();
  }
  if (/background helper/.test(text)) {
    speak("A helper looks into it.");
    running("local_agent");
    result();
    await wait(1500);
    running();
    init();
    speak("The helper is back.");
    return result();
  }
  if (text === "/compact") {
    write({ type: "system", subtype: "status", status: "compacting", session_id: session });
    write({ type: "system", subtype: "compact_boundary", session_id: session, compact_metadata: { pre_tokens: 41200, post_tokens: 900 } });
    if (last) write({ ...last, message: { ...last.message, id: "m-again" } });
    return result();
  }
  if (/think first/.test(text)) {
    await mayUse("EnterPlanMode", {});
    into("plan");
  }
  if (mode === "plan") {
    await planFirst(text);
    return result();
  }
  if (text === "how") {
    speak(`model ${model}, effort ${effort}, mode ${mode}`);
    return result();
  }
  if (/take your time/i.test(text)) await wait(2000);
  speak(`I heard: ${text}`);
  result();
}

for await (const line of createInterface({ input: process.stdin })) {
  const event = JSON.parse(line);
  if (event.type === "control_request" && event.request.subtype === "interrupt") result();
  else if (event.type === "control_request") {
    write({ type: "control_response", response: { subtype: "success", request_id: event.request_id, response: control(event.request) } });
  } else if (event.type === "user" && old) {
    write({ type: "result", subtype: "error_during_execution", is_error: true, session_id: "made-up", errors: [`No conversation found with session ID: ${old}`] });
    process.exit(1);
  } else if (event.type === "control_response") {
    answers.get(event.response.request_id)?.(event.response.response);
  } else if (event.type === "user") void act(event.message.content);
}
