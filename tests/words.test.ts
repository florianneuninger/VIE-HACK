import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waysToStart } from "../src/runner/trial.ts";
import { addressIn } from "../src/shared/address.ts";
import { commentsText, quote } from "../src/shared/comments.ts";
import { colourOf, NAMES, pickName, slugify, titleFrom } from "../src/shared/names.ts";
import type { Agent, Item, Task } from "../src/shared/types.ts";
import { ago, clashesOf, columnOf, headline, isYourTurn, listOf, moodOf, saying, waitsFor } from "../src/ui/look.ts";
import { layOut } from "../src/ui/layout.ts";
import { blocksOf, summary } from "../src/ui/story.ts";
import { matches, splitCommand } from "../src/ui/words.ts";

const agent = (more: Partial<Agent>): Agent =>
  ({ id: "a", name: "Wren", state: "working", doing: null, ask: null, pr: null, changes: { files: 0, added: 0, removed: 0 }, ...more }) as Agent;
const task = (id: string, needs: string[] = [], done = false): Task => ({ id, number: Number(id.slice(1)), title: id, needs, done, position: 0 }) as Task;
const step = (kind: Item["step"], label: string): Item => ({ id: label, kind: "step", step: kind, label }) as Item;

test("a comment says which lines it means, and what stands there", () => {
  const patch = [
    "diff --git a/tide.js b/tide.js",
    "--- a/tide.js",
    "+++ b/tide.js",
    "@@ -3,4 +3,5 @@ export",
    " one",
    "-two",
    "+zwei",
    "+drei",
    " four",
    " five",
    "@@ -20,2 +21,2 @@",
    "--- not a header",
    "+++ neither",
    " end",
    "\\ No newline at end of file",
    "",
  ].join("\n");
  assert.deepEqual(quote(patch, { start: 4, end: 4 }), { where: "line 4", code: "zwei" });
  assert.deepEqual(quote(patch, { start: 6, end: 4, side: "additions" }), { where: "lines 4 to 6", code: "zwei\ndrei\nfour" });
  assert.deepEqual(quote(patch, { start: 4, end: 4, side: "deletions" }), { where: "line 4 before the change", code: "- two" });
  assert.deepEqual(quote(patch, { start: 4, side: "deletions", end: 5, endSide: "additions" }), { where: "lines 4 to 5", code: "- two\n+ zwei\n+ drei" });
  // Unchanged, on the left of two columns: its number there says nothing to anyone.
  assert.deepEqual(quote(patch, { start: 5, end: 5, side: "deletions" }), { where: "line 6", code: "four" });
  assert.deepEqual(quote(patch, { start: 20, end: 20, side: "deletions" }), { where: "line 20 before the change", code: "- -- not a header" });
  assert.deepEqual(quote(patch, { start: 21, end: 22 }), { where: "lines 21 to 22", code: "++ neither\nend" });
  assert.deepEqual(quote(patch, { start: 900, end: 900 }), { where: "line 900", code: "" });
  assert.equal(quote(`@@ -0,0 +1,40 @@\n${"+x\n".repeat(40)}`, { start: 1, end: 40 }).code.split("\n").length, 12);
  assert.equal(
    commentsText([{ path: "tide.js", where: "lines 4 to 5", code: "zwei\ndrei", text: "In English, please" }, { path: "a.js", where: "", code: "", text: "Not needed" }]),
    "Comments on your changes:\n\ntide.js, lines 4 to 5:\n> zwei\n> drei\nIn English, please\n\na.js:\nNot needed",
  );
});

test("the address of a server is found in what it prints", () => {
  assert.equal(addressIn("  ▲ Next.js\n  - Local:    http://localhost:3000\n  - Network:  http://192.168.1.4:3000"), "http://localhost:3000");
  assert.equal(addressIn("  ➜  Local:   http://localhost:5173/\n"), "http://localhost:5173/");
  assert.equal(addressIn("Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ..."), "http://localhost:8000/");
  assert.equal(addressIn("Listening on http://[::]:4000."), "http://localhost:4000");
  assert.equal(addressIn("Open https://127.0.0.1:8443/app?x=1, then log in"), "https://127.0.0.1:8443/app?x=1");
  for (const none of ["Next high tide: 14:20", "see http://localhost/docs", "http://example.com:3000", "http://localhost.evil.com:3000", "javascript:alert(1)//http://x"]) assert.equal(addressIn(none), null, none);
});

test("a project says how it is started", async () => {
  const folder = mkdtempSync(join(tmpdir(), "crowd-ways-"));
  const ways = async (files: Record<string, string>) => {
    const place = mkdtempSync(join(folder, "one-"));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(place, name), text);
    return waysToStart(place);
  };
  try {
    const scripts = { start: "node .", dev: "next dev", test: "node --test" };
    assert.deepEqual(await ways({ "package.json": JSON.stringify({ scripts }) }), ["npm run dev", "npm run start"]);
    // A fresh copy has nothing installed yet.
    assert.deepEqual(await ways({ "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: "8" } }), "pnpm-lock.yaml": "" }), ["pnpm install && pnpm run dev"]);
    const locked = { "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite: "8" } }) };
    assert.deepEqual(await ways({ ...locked, "package-lock.json": "{}" }), ["npm install && npm run dev"]);
    assert.deepEqual(await ways(locked), ["npm install --no-package-lock && npm run dev"]);
    assert.deepEqual(await ways({ "package.json": JSON.stringify({ main: "clock.js" }), "clock.js": "" }), ["node clock.js"]);
    assert.deepEqual(await ways({ "package.json": "{ half", "Cargo.toml": "" }), ["cargo run"]);
    assert.deepEqual(await ways({ Makefile: "build:\n\tgo build\nrun: build\n\t./app\n", "go.mod": "" }), ["go run .", "make run"]);
    assert.deepEqual(await ways({ "index.html": "" }), ["python3 -m http.server $PORT"]);
    assert.deepEqual(await ways({ "notes.txt": "" }), []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("every name is used once, and new agents get a colour nobody has", () => {
  assert.equal(new Set(NAMES).size, NAMES.length);
  const taken = new Set<string>();
  for (let index = 0; index < 7; index += 1) taken.add(pickName(taken));
  assert.equal(new Set([...taken].map(colourOf)).size, 7);
  const all = new Set<string>(NAMES);
  assert.equal(pickName(all), "Wren 2");
  assert.equal(pickName(new Set([...all, "Wren 2"])), "Pixel 2");
});

test("slugs and titles stay short and whole", () => {
  assert.equal(slugify("Füge die Übersicht hinzu!"), "fuge-die-ubersicht-hinzu");
  assert.equal(slugify("a".repeat(60)).length, 40);
  assert.equal(slugify("one two three four", 12), "one-two");
  assert.equal(titleFrom("Fix the login. It breaks on Safari."), "Fix the login");
  assert.equal(titleFrom("\n\n# Add a dark mode\nPlease"), "Add a dark mode");
  assert.equal(titleFrom("   "), "Untitled");
  assert.ok(titleFrom("word ".repeat(40)).endsWith("…"));
});

test("orange means a person has to act", () => {
  assert.equal(isYourTurn(agent({ state: "working" })), false);
  assert.equal(isYourTurn(agent({ state: "asking" })), true);
  assert.equal(isYourTurn(agent({ state: "ready" })), true);
  const pr = { number: 1, url: "", state: "open" as const, checks: "pending" as const };
  assert.equal(isYourTurn(agent({ state: "ready", pr })), false);
  assert.equal(isYourTurn(agent({ state: "ready", pr: { ...pr, checks: "failing" } })), true);
  assert.equal(saying(agent({ state: "ready", pr })), "Checks running, #1");
  // New work that is not on GitHub yet, or that no longer fits, waits for a person.
  assert.equal(isYourTurn(agent({ state: "ready", pr: { ...pr, behind: true } })), true);
  assert.equal(isYourTurn(agent({ state: "ready", pr: { ...pr, clash: true } })), true);
  assert.equal(saying(agent({ state: "ready", pr: { ...pr, clash: true } })), "Has conflicts, #1");
  assert.equal(saying(agent({ state: "ready", pr: { ...pr, checks: null } })), "Pull request #1");
});

test("an agent whose computer is gone is not shown as working", () => {
  assert.equal(moodOf(agent({ doing: "Writing" })), "working");
  assert.equal(moodOf(agent({ doing: "Writing", away: true })), "sleeping");
  assert.equal(saying(agent({ doing: "Writing", away: true })), "Its computer is offline");
  assert.equal(moodOf(agent({ state: "ready", away: true })), "ready");
});

test("the headline says the most urgent thing", () => {
  const overlap = (path: string) => ({ projectId: "p", path, agentIds: ["a", "b"] });
  const clashes = clashesOf([overlap("x"), overlap("y"), { projectId: "p", path: "z", agentIds: ["b", "c"] }]);
  assert.deepEqual(clashes.map((clash) => clash.paths), [["x", "y"], ["z"]]);
  assert.equal(headline([agent({ state: "asking" })], clashes), "Wren has a question.");
  assert.equal(headline([], clashesOf([overlap("x")])), "Two agents want the same file.");
  assert.equal(headline([agent({}), agent({ name: "Fig" })], []), "Wren and Fig are on it.");
  assert.equal(headline([], []), "What should get done?");
});

test("a task sits in the column its agent puts it in", () => {
  assert.equal(columnOf(task("t1"), undefined), "todo");
  assert.equal(columnOf(task("t1"), agent({ state: "starting" })), "working");
  assert.equal(columnOf(task("t1"), agent({ state: "failed" })), "human");
  assert.equal(columnOf(task("t1", [], true), agent({ state: "done" })), "done");
  const tasks = { t1: task("t1", [], true), t2: task("t2"), t3: task("t3", ["t1", "t2", "gone"]) };
  assert.deepEqual(waitsFor(tasks.t3, tasks).map((item) => item.id), ["t2"]);
});

test("the map puts a task to the right of what it waits for", () => {
  const { places } = layOut([task("t1"), task("t2", ["t1"]), task("t3", ["t2", "t1"]), task("t4")]);
  const x = (id: string) => places.get(id)!.x;
  assert.ok(x("t1") < x("t2") && x("t2") < x("t3"));
  assert.equal(x("t4"), x("t1"));
  assert.ok(places.get("t1")!.y < places.get("t4")!.y, "tasks others wait for come first");
  // A circle must not hang the page.
  assert.equal(layOut([task("t1", ["t2"]), task("t2", ["t1"])]).places.size, 2);
  const boxes = [...places.values()];
  assert.equal(new Set(boxes.map((box) => `${box.x}:${box.y}`)).size, boxes.length);
});

test("a run of steps reads like a sentence", () => {
  const items = [step("read", "a.ts"), step("read", "b.ts"), step("read", "a.ts"), step("edit", "a.ts"), step("run", "npm test"), { id: "m", kind: "agent", text: "Done" } as Item, step("search", "x")];
  assert.deepEqual(blocksOf(items).map((block) => block.type), ["steps", "item", "steps"]);
  assert.equal(summary(items.slice(0, 5)), "Read 2 files, changed a file and ran a command");
  assert.equal(listOf(["a", "b", "c"]), "a, b and c");
});

test("commands split like in a shell", () => {
  assert.deepEqual(splitCommand(`aider --message "{prompt}" 'two words' a"b c"d`), ["aider", "--message", "{prompt}", "two words", "ab cd"]);
  assert.deepEqual(splitCommand("  "), []);
});

test("search finds words in any order", () => {
  assert.equal(matches("dark mode", "Switch to dark mode"), 1);
  assert.equal(matches("mode dark", "Dark mode"), 1);
  assert.equal(matches("dar", "Dark mode"), 2);
  assert.equal(matches("light", "Dark mode"), 0);
});

test("times read naturally", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  assert.equal(ago("2026-01-10T11:59:50Z", now), "just now");
  assert.equal(ago("2026-01-10T11:15:00Z", now), "45 min ago");
  assert.equal(ago("2026-01-10T07:00:00Z", now), "5 h ago");
  assert.equal(ago("2026-01-09T10:00:00Z", now), "yesterday");
});
