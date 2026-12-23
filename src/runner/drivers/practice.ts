/**
 * The practice agent. No AI: it follows a small script, so people can learn the board
 * without a login, and tests can run a whole turn. It really edits files and runs the tests.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { agentEnv } from "../env.ts";
import { COMMENTS } from "../../shared/comments.ts";
import { ALLOW, ALWAYS, REFUSE, clip, heldBy, withPlan, type Driver, type Events, type LocalFile, type Outcome, type Setup } from "./driver.ts";

class Stopped extends Error {}

/** What it did not get to the end of in a working copy, and the format someone already chose there. Outlives a failure, which closes the agent. */
const unfinished = new Map<string, { wants: string; digits: boolean | null }>();

export async function openPractice(setup: Setup, events: Events): Promise<Driver> {
  let leash = setup.leash;
  let stop: (() => void) | null = null;
  let turns = setup.session ? Number(setup.session.split("-")[1]) || 1 : 0;
  let mayRun = false;
  const pace = Number(process.env.CROWD_PRACTICE_PACE ?? 1);

  const wait = (ms: number) =>
    new Promise<void>((done, fail) => {
      const timer = setTimeout(done, ms * pace);
      stop = () => (clearTimeout(timer), fail(new Stopped()));
    });

  async function say(text: string) {
    const id = randomUUID();
    events.doing("Writing");
    for (const word of text.split(/(?<=\s)/)) {
      events.delta(id, word);
      await wait(24);
    }
    events.item({ id, kind: "agent", text });
  }

  async function read(path: string) {
    const id = randomUUID();
    events.doing(`Reading ${path}`);
    events.item({ id, kind: "step", step: "read", label: path, status: "running" });
    await wait(450);
    events.item({ id, kind: "step", step: "read", label: path, status: "ok" });
  }

  async function edit(path: string, change: (before: string) => string) {
    const id = randomUUID();
    const full = join(setup.folder, path);
    const before = existsSync(full) ? await readFile(full, "utf8") : "";
    const after = change(before);
    if (after === before) return;
    const old = new Set(before.split("\n"));
    const fresh = new Set(after.split("\n"));
    const added = after.split("\n").filter((line) => line && !old.has(line)).length;
    const removed = before.split("\n").filter((line) => line && !fresh.has(line)).length;
    events.doing(`Editing ${path}`);
    const holder = events.holder(path);
    if (holder) {
      events.item({ id, kind: "step", step: "edit", label: path, status: "failed", output: heldBy(path, holder) });
      return;
    }
    if (leash === "short") {
      const given = await events.ask({ kind: "permission", title: "Edit a file", detail: path, options: [ALLOW, REFUSE], questions: [] });
      if (!given) throw new Stopped();
      if (given.option === "no") return;
    }
    events.item({ id, kind: "step", step: "edit", label: path, status: "running", added, removed });
    await wait(900);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, after);
    events.item({ id, kind: "step", step: "edit", label: path, status: "ok", added, removed });
    events.touched();
  }

  async function run(command: string[]): Promise<boolean> {
    const label = command.join(" ");
    if (leash !== "off" && !mayRun) {
      const given = await events.ask({ kind: "permission", title: "Run a command", detail: label, options: [ALLOW, ALWAYS, REFUSE], questions: [] });
      if (!given) throw new Stopped();
      if (given.option === "no") return false;
      mayRun = given.option === "always";
    }
    const id = randomUUID();
    events.doing(`Running ${label}`);
    events.item({ id, kind: "step", step: "run", label, status: "running" });
    const { code, output } = await new Promise<{ code: number | null; output: string }>((done) => {
      const child = spawn(command[0]!, command.slice(1), { cwd: setup.folder, env: agentEnv(), stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
      let text = "";
      child.stdout.on("data", (chunk) => (text += chunk));
      child.stderr.on("data", (chunk) => (text += chunk));
      child.on("error", (error) => done({ code: 1, output: error.message }));
      child.on("close", (status) => done({ code: status, output: text }));
    });
    events.item({ id, kind: "step", step: "run", label, status: code === 0 ? "ok" : "failed", output: clip(output.trim(), 3000) });
    events.touched();
    return code === 0;
  }

  const plan = (texts: string[], at: number) =>
    events.item({
      id: `plan-${setup.name}-${turns}`,
      kind: "plan",
      plan: texts.map((text, index) => ({ text, status: index < at ? "done" : index === at ? "doing" : "todo" })),
    });

  async function work(text: string, job: { digits: boolean | null }, files: LocalFile[]): Promise<void> {
    if (files.length > 0) await say(`I got ${files.map((file) => `\`${file.name}\``).join(" and ")}. An agent with AI would take a look at ${files.length === 1 ? "it" : "them"} now.`);
    const clock = existsSync(join(setup.folder, "tide.js"));
    // Comments quote the code they are about. Only what the person wrote says what to do.
    const said = text.split("\n").filter((line) => line.trim() && !line.startsWith("> "));
    const comments = said.indexOf(COMMENTS);
    const wants = said.join("\n").toLowerCase();
    const broken = /failed on pull request #\d+|ended with an error \(code/.test(wants);
    if (!broken && /\bfail\b/.test(wants)) throw new Error("You asked for a failure, so here is one.");
    if (!broken && clock && /(time left|high tide|how long|until)/.test(wants)) {
      const steps = ["Read how the next tide is worked out", "Print the time left", "Cover it with a test", "Run the tests"];
      plan(steps, 0);
      await say("I'll look at how the next high tide is worked out first.");
      await read("clock.js");
      await read("tide.js");
      if (job.digits === null) {
        const given = await events.ask({
          kind: "question",
          title: "How should the time left read?",
          detail: null,
          options: [],
          questions: [
            {
              id: "format",
              question: "How should the time left read?",
              header: "Format",
              options: [
                { id: "in 2 h 14 min", label: "in 2 h 14 min", help: "Short, reads well in a sentence" },
                { id: "02:14", label: "02:14", help: "Same shape as the time next to it" },
              ],
            },
          ],
        });
        if (!given) throw new Stopped();
        job.digits = given.answers?.format?.[0] === "02:14";
      }
      const { digits } = job;
      const body = digits
        ? '  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;'
        : "  return hours > 0 ? `in ${hours} h ${minutes % 60} min` : `in ${minutes} min`;";
      plan(steps, 1);
      await edit("tide.js", (before) =>
        before.includes("timeLeft") ? before : `${before.trimEnd()}\n\nexport function timeLeft(from, until) {\n  const minutes = Math.round((until - from) / 60_000);\n  const hours = Math.floor(minutes / 60);\n${body}\n}\n`,
      );
      await edit("clock.js", (before) =>
        before.replace("import { nextHighTide, formatTime }", "import { nextHighTide, formatTime, timeLeft }").replace("${formatTime(next)}`", "${formatTime(next)}, ${timeLeft(now, next)}`"),
      );
      plan(steps, 2);
      await edit("test/tide.test.js", (before) =>
        before.includes("timeLeft") ? before : `${before.replace("nextHighTide, parseTime }", "nextHighTide, parseTime, timeLeft }").trimEnd()}\n\ntest("the time left is easy to read", () => {\n  const from = new Date("2026-03-01T12:00:00Z");\n  assert.equal(timeLeft(from, new Date("2026-03-01T14:14:00Z")), "${digits ? "02:14" : "in 2 h 14 min"}");\n});\n`,
      );
      plan(steps, 3);
      const ok = await run(["node", "--test"]);
      plan(steps, 4);
      await say(`\`node clock.js\` now also prints how long it is until the next high tide.\n\n- \`timeLeft\` in \`tide.js\` does the counting\n- One new test covers it${ok ? ", and all tests pass" : ""}`);
      return;
    }
    if (!broken && clock && /(do not exist|don't exist|invalid|reject|25:70|parsetime)/.test(wants)) {
      const steps = ["Read parseTime", "Refuse impossible times", "Add a test", "Run the tests"];
      plan(steps, 0);
      await say("Let me see what `parseTime` accepts today.");
      await read("tide.js");
      plan(steps, 1);
      await edit("tide.js", (before) =>
        before.includes("RangeError") ? before : before.replace("  return hours * 60 + minutes;", "  if (!/^\\d{1,2}:\\d{2}$/.test(text) || hours > 23 || minutes > 59) {\n    throw new RangeError(`${text} is not a time of day`);\n  }\n  return hours * 60 + minutes;"),
      );
      plan(steps, 2);
      await edit("test/tide.test.js", (before) =>
        before.includes("25:70") ? before : `${before.trimEnd()}\n\ntest("times that do not exist are refused", () => {\n  for (const text of ["25:70", "12:60", "noon", ""]) assert.throws(() => parseTime(text), RangeError);\n});\n`,
      );
      plan(steps, 3);
      const ok = await run(["node", "--test"]);
      plan(steps, 4);
      await say(`\`parseTime\` now throws a \`RangeError\` for anything that is not a time of day, like \`25:70\` or \`noon\`.${ok ? " All tests pass." : ""}`);
      return;
    }
    if (!broken && /readme/.test(wants)) {
      const name = await readFile(join(setup.folder, "package.json"), "utf8").then((raw) => (JSON.parse(raw) as { name?: string }).name ?? "this project", () => "this project");
      await say("I'll check what is here, then write it down.");
      await read("package.json");
      await edit("README.md", () => `# ${name}\n\nShows when the next high tide is.\n\n## Run it\n\n\`\`\`sh\nnode clock.js\n\`\`\`\n\n## Test it\n\n\`\`\`sh\nnode --test\n\`\`\`\n`);
      await say("There is a README now: what it does, how to run it, how to test it.");
      return;
    }
    if (broken) {
      await say("I see what was printed. I'm only the practice agent, so I can't really fix it. I'll write down what failed.");
    } else if (comments >= 0) {
      await say("I read your comments. An agent with AI would work them in now. I'll write them down in my notes.");
    } else if (turns > 1) {
      await say("Noted. I'm the practice agent, so I only follow a small script. I'll write that down in my notes.");
    } else {
      await say("I'm the practice agent. I don't use AI, I only show how things work here. I'll leave a note in the project so you have something to look at.");
    }
    await edit(`notes/${setup.name.toLowerCase().replace(/\W+/g, "-")}.md`, (before) => `${before || `# Notes from ${setup.name}\n`}\n- ${(comments >= 0 ? said.filter((_, index) => index !== comments).join(" ") : (said[0] ?? "")).slice(0, 300)}\n`);
    await say("Done. Look through what I changed, then merge it or tell me what should be different. For real work, start an agent like Claude Code or Codex.");
  }

  /** What it would do, for someone to approve. A real agent looks at the code first, and so does this one. */
  async function drawUp(wants: string, changes: string[]): Promise<string> {
    const clock = existsSync(join(setup.folder, "tide.js"));
    events.doing("Planning");
    if (clock) {
      await read("clock.js");
      await read("tide.js");
    }
    await wait(400);
    const left = clock && /(time left|high tide|how long|until)/i.test(wants);
    const steps = left
      ? ["Add `timeLeft` to `tide.js`. It counts the minutes until the next high tide.", "Print it at the end of the line in `clock.js`.", "Cover it with a test in `test/tide.test.js`."]
      : [`Write down what you asked for in \`notes/${setup.name.toLowerCase().replace(/\W+/g, "-")}.md\`.`, "Change nothing else."];
    const asked = wants.trim().split("\n")[0]!.slice(0, 160);
    return [`## ${left ? "Show the time left" : "Leave a note"}`, `You asked for: *${asked}*`, "### Steps", [...steps, ...changes.map((change) => `Also: ${change}`)].map((step, index) => `${index + 1}. ${step}`).join("\n"), "### How I check it", left ? "All tests have to pass: `node --test`." : "You can read the note yourself."].join("\n\n");
  }

  events.session(`practice-${turns}`);
  const go = async (text: string, files: LocalFile[]): Promise<Outcome> => {
    turns += 1;
    events.session(`practice-${turns}`);
    try {
      await wait(300);
      // The words behind the buttons "Carry on" and "Try again".
      const before = /^please (carry on|try again)\.?$/i.test(text.trim()) ? unfinished.get(setup.folder) : undefined;
      const job = before ?? { wants: text, digits: null };
      unfinished.set(setup.folder, job);
      await work(job.wants, job, files);
      unfinished.delete(setup.folder);
      return { outcome: "ready" };
    } catch (error) {
      return error instanceof Stopped ? { outcome: "stopped" } : { outcome: "failed", error: (error as Error).message };
    } finally {
      stop = null;
    }
  };
  return {
    send(text, _earlier, files, { planning }) {
      if (!planning) return go(text, files);
      const changes: string[] = [];
      let first = true;
      return withPlan(events, text, async (words, still) => {
        if (!still) return { outcome: await go(text, files), plan: null };
        // What someone wrote about the last one, without the words around it and what they quoted.
        if (!first) changes.push(words.split("\n\n").slice(1, -1).join("\n").split("\n").filter((line) => !line.startsWith("> ")).join(" ").trim().slice(0, 300) || "look at it once more");
        first = false;
        try {
          return { outcome: { outcome: "ready" }, plan: await drawUp(text, changes) };
        } catch {
          return { outcome: { outcome: "stopped" }, plan: null };
        } finally {
          stop = null;
        }
      });
    },
    async aside(question) {
      return `I'm the practice agent, so I can't really answer “${question.trim().slice(0, 120)}”. An agent with AI tells you here what it knows, and its work goes on meanwhile.`;
    },
    interrupt: () => stop?.(),
    leash(next) {
      leash = next;
    },
    close: () => stop?.(),
  };
}
