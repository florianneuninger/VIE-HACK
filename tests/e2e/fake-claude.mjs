/**
 * Stands in for Claude Code, which needs a login. Speaks as much of its language as one simple turn takes,
 * and forgets every conversation as soon as it ends, the way the real one does after some weeks.
 * "background command" and "background helper" play back what version 2.1.356 does when it leaves something running.
 */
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
const speak = (text) => write({ type: "assistant", session_id: session, parent_tool_use_id: null, message: { id: `m-${Date.now()}`, content: [{ type: "text", text }] } });
const result = () => write({ type: "result", subtype: "success", is_error: false, session_id: session, result: "" });
const running = (...types) => write({ type: "system", subtype: "background_tasks_changed", session_id: session, tasks: types.map((task_type, index) => ({ task_id: `t${index}`, task_type })) });
const asks = (id, command) => write({ type: "control_request", request_id: id, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command } } });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const answers = new Map();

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
  if (/take your time/i.test(text)) await wait(2000);
  speak(`I heard: ${text}`);
  result();
}

for await (const line of createInterface({ input: process.stdin })) {
  const event = JSON.parse(line);
  if (event.type === "control_request" && event.request.subtype === "interrupt") result();
  else if (event.type === "control_request") {
    write({ type: "control_response", response: { subtype: "success", request_id: event.request_id, response: { models: [{ value: "default", displayName: "Default" }] } } });
  } else if (event.type === "user" && old) {
    write({ type: "result", subtype: "error_during_execution", is_error: true, session_id: "made-up", errors: [`No conversation found with session ID: ${old}`] });
    process.exit(1);
  } else if (event.type === "control_response") {
    answers.get(event.response.request_id)?.(event.response.response);
  } else if (event.type === "user") void act(event.message.content);
}
