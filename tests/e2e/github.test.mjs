/** The whole way through GitHub: find a repository, bring in issues, open a pull request, see it merged. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { client, launchBrowser, makeRepo, misfits, startServer, until } from "./helpers.mjs";

const hub = mkdtempSync(join(tmpdir(), "crowd-hub-"));
const bare = join(hub, "acme", "shop.git");
const pull = { number: 7, html_url: "https://github.com/acme/shop/pull/7", state: "open", merged_at: null, mergeable: null, head: { sha: "none" } };
/** Like the real one, this GitHub notices a push late, then takes a moment to see whether it can be merged. */
const pushed = () => execFileSync("git", ["rev-parse", opened.head], { cwd: bare, encoding: "utf8" }).trim();
let slow = false;
function catchUp() {
  if (slow) return;
  if (pull.head.sha !== pushed()) Object.assign(pull, { head: { sha: pushed() }, mergeable: null });
  else pull.mergeable = fits;
}
let fits = true;
let late = 0;
let statuses = [];
let unchanged = 0;
const seen = [];
let checks = [];
/** Runs of GitHub's own service, the way the real one lists them. */
const job = (id, name, conclusion) => ({ id, name, status: conclusion ? "completed" : "in_progress", conclusion, html_url: `https://github.com/acme/shop/actions/runs/1/job/${id}`, app: { slug: "github-actions" }, output: { title: null, summary: null, text: null } });
const stamp = "2026-01-01T00:00:00.0000000Z";
const LOG = [`\uFEFF${stamp} ##[group]Run npm test`, `${stamp} \u001b[36;1mnpm test\u001b[0m`, `${stamp} ##[endgroup]`, `${stamp} not ok 41 - the price has two decimals`, `${stamp} # fail 1`, `${stamp} ##[error]Process completed with exit code 1.`, `${stamp} Post job cleanup.`, ""].join("\n");
let logAskedWith = null;
let opened = null;
let server;
let me;
let api;

before(async () => {
  const repo = makeRepo();
  execFileSync("git", ["clone", "-q", "--bare", repo.folder, bare]);
  repo.remove();
  // Git goes to the folder above instead of github.com.
  const config = join(hub, "gitconfig");
  writeFileSync(config, `[url "file://${hub}/"]\n\tinsteadOf = https://github.com/\n[user]\n\tname = Ada\n\temail = ada@example.com\n`);
  api = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const path = request.url.split("?")[0];
    seen.push(`${request.method} ${path}`);
    const send = (status, value) => {
      const text = JSON.stringify(value);
      const etag = `"${createHash("sha1").update(text).digest("hex")}"`;
      if (request.headers["if-none-match"] === etag) return (unchanged += 1), response.writeHead(304).end();
      response.writeHead(status, { "content-type": "application/json", etag }).end(text);
    };
    // Logs are kept somewhere else, and that place must not get to see the login.
    if (path === "/elsewhere/log") return (logAskedWith = request.headers.authorization ?? "nothing"), response.writeHead(200).end(LOG);
    if (request.headers.authorization !== "Bearer good-token") return send(401, { message: "Bad credentials" });
    const raw = { full_name: "acme/shop", name: "shop", private: true, description: "The shop", default_branch: "main", pushed_at: "2026-01-01T00:00:00Z", clone_url: "https://github.com/acme/shop.git", archived: false };
    if (path === "/user") return send(200, { login: "ada-codes" });
    if (path === "/user/repos") return send(200, request.url.includes("page=1&") ? [raw] : []);
    if (path === "/repos/acme/shop") return send(200, raw);
    if (path === "/repos/acme/shop/actions/jobs/71") return send(200, { id: 71, steps: [{ name: "Set up job", conclusion: "success" }, { name: "Run npm test", conclusion: "failure" }] });
    if (path === "/repos/acme/shop/actions/jobs/71/logs") return response.writeHead(302, { location: "/elsewhere/log" }).end();
    // One issue has moved to the second page meanwhile, and nothing but pull requests may fill the first.
    if (path === "/repos/acme/shop/issues" && !/[&?]page=1$/.test(request.url)) return send(200, /page=2$/.test(request.url) ? [{ number: 3, title: "Write a readme", body: "Please", html_url: "https://github.com/acme/shop/issues/3", labels: [] }] : []);
    if (path === "/repos/acme/shop/issues") return send(200, [{ number: 3, title: "Write a readme", body: "Please", html_url: "https://github.com/acme/shop/issues/3", labels: [] }, { number: 4, title: "A pull request", body: "", html_url: "x", labels: [], pull_request: {} }]);
    if (path === "/repos/acme/shop/pulls" && request.method === "GET") return send(200, opened ? [pull] : []);
    if (path === "/repos/acme/shop/pulls") return (opened = JSON.parse(body)), send(201, pull);
    if (path === "/repos/acme/shop/pulls/7") {
      const now = { ...pull };
      catchUp();
      return send(200, now);
    }
    if (path === "/repos/acme/shop/pulls/7/merge") {
      const wish = JSON.parse(body);
      if (wish.sha !== pushed()) return send(409, { message: "Head branch was modified. Review and try the merge again." });
      if (!pull.mergeable || pull.head.sha !== wish.sha) return send(405, { message: "Pull Request is not mergeable" });
      if (late++ === 0) return send(405, { message: "Base branch was modified. Review and try the merge again." });
      if (wish.merge_method === "merge") return send(405, { message: "Merge commits are not allowed on this repository." });
      pull.merged_at = "2026-01-02T00:00:00Z";
      return send(200, { sha: wish.sha, merged: true, message: "Pull Request successfully merged" });
    }
    if (/^\/repos\/acme\/shop\/commits\/\w+\/check-runs$/.test(path)) return send(200, { total_count: checks.length, check_runs: checks });
    if (/^\/repos\/acme\/shop\/commits\/\w+\/status$/.test(path)) return send(200, { state: statuses[0] ?? "pending", total_count: statuses.length, statuses: statuses.map((state) => ({ state, context: "ci/old", description: "It broke", target_url: null })) });
    return send(404, { message: "Not Found" });
  });
  await new Promise((done) => api.listen(0, "127.0.0.1", done));
  server = await startServer({ env: { CROWD_GITHUB_API: `http://127.0.0.1:${api.address().port}`, GIT_CONFIG_GLOBAL: config, CROWD_PULLS_EVERY: "300" } });
  me = client(server.url);
  await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
});
after(async () => {
  await server?.stop();
  api?.close();
  rmSync(hub, { recursive: true, force: true });
});

function folderOf(agentId) {
  const db = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
  try {
    return db.prepare("select folder from agents where id = ?").get(agentId).folder;
  } finally {
    db.close();
  }
}

test("from an issue to a merged pull request", async () => {
  await assert.rejects(me.do("connectGithub", { token: "bad-token" }), { code: "github_signed_out" });
  assert.equal((await me.do("connectGithub", { token: "good-token" })).login, "ada-codes");
  const { repos } = await me.do("repos");
  assert.deepEqual(repos.map((repo) => repo.fullName), ["acme/shop"]);

  const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
  const { id: projectId } = await me.do("addRepo", { computerId: computer.id, github: "acme/shop" });
  await until(async () => (await me.state()).projects[0].checkouts[0]?.state === "ready");

  const { issues } = await me.do("issues", { projectId });
  assert.deepEqual(issues.map((issue) => issue.number), [3]);
  // Two people at once bring it in only once.
  await Promise.all([1, 2, 3].map(() => me.do("importIssues", { projectId, numbers: [3] })));
  const { tasks: [task, ...more] } = await me.state();
  assert.deepEqual(more, []);
  assert.equal(task.issue.number, 3);

  const { agentId } = await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", taskId: task.id, text: task.title });
  const agent = async () => (await me.state()).agents.find((item) => item.id === agentId);
  await until(async () => (await agent()).state === "ready");
  const twice = await Promise.allSettled([1, 2].map(() => me.do("publish", { agentId, title: "A readme", body: "It says what this is." })));
  assert.deepEqual(twice.map((one) => one.status).sort(), ["fulfilled", "rejected"]);
  assert.match(twice.find((one) => one.reason).reason.message, /Someone is merging, publishing/);
  assert.equal((await me.do("conversation", { agentId })).items.filter((item) => /^Opened pull request/.test(item.text ?? "")).length, 1);
  assert.equal(opened.title, "A readme");
  assert.match(opened.body, /Closes #3$/);
  assert.equal(opened.base, "main");
  const branches = execFileSync("git", ["branch", "--list"], { cwd: bare, encoding: "utf8" });
  assert.match(branches, new RegExp(opened.head));

  checks = [job(71, "test", "failure"), job(72, "lint", "success"), job(73, "types", null)];
  await until(async () => (await agent()).pr.checks === "failing");
  assert.deepEqual((await agent()).pr.failed, ["test"]);
  // What is only for the board stays there.
  assert.deepEqual(Object.keys((await agent()).pr).sort(), ["behind", "checks", "clash", "failed", "number", "state", "url"]);

  // The page says the same, and what to do about it. On a phone, where there is little room.
  const [name, value] = me.cookie().split("=");
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    await context.addCookies([{ name, value, url: server.url }]);
    const page = await context.newPage();
    await page.goto(`${server.url}/a/${agentId}`);
    await page.getByText("A check on GitHub failed.").waitFor();
    await page.getByRole("button", { name: /^Let .+ fix it$/ }).waitFor();
    await page.getByRole("button", { name: "Merge anyway" }).waitFor();
    assert.deepEqual(await misfits(page), []);
    await page.goto(`${server.url}/p/${(await me.state()).projects[0].slug}`);
    await page.getByRole("button", { name: "Add tasks" }).first().click();
    await page.getByRole("menuitem", { name: /issue/i }).click();
    await page.getByRole("checkbox", { name: /Write a readme/ }).waitFor();
    assert.equal(await page.getByRole("checkbox", { name: /Write a readme/ }).isDisabled(), true);
    assert.deepEqual(await misfits(page), []);
    // A project that cannot be copied says why, and trying again is within reach.
    const { id: nowhere } = await me.do("addRepo", { computerId: computer.id, url: "https://github.com/acme/nothing-here.git" });
    await until(async () => (await me.state()).projects.find((item) => item.id === nowhere).checkouts[0]?.state === "failed");
    await page.goto(`${server.url}/p/${(await me.state()).projects.find((item) => item.id === nowhere).slug}`);
    await page.getByText("The project could not be copied. There is no Git repository at that address.").waitFor();
    assert.ok(((box) => box.x >= 0 && box.x + box.width <= 390)(await page.getByRole("button", { name: "Try again" }).boundingBox()));
    assert.deepEqual(await misfits(page), []);
    await me.do("removeProject", { id: nowhere });
  } finally {
    await browser.close();
  }

  // The agent gets to see what went wrong, without times, colours and what ran after it.
  const requests = await Promise.allSettled([1, 2].map(() => me.do("fixChecks", { agentId })));
  assert.deepEqual(requests.map((one) => one.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(logAskedWith, "nothing");
  const told = (await me.do("conversation", { agentId })).items.findLast((item) => item.kind === "person");
  assert.equal(told.text, "The check “test” failed on pull request #7. Find out why, fix it, and make sure it works here before you stop.");
  assert.equal(told.output, "test\nhttps://github.com/acme/shop/actions/runs/1/job/71\nFailed step: Run npm test\nnpm test\nnot ok 41 - the price has two decimals\n# fail 1\nError: Process completed with exit code 1.");
  await until(async () => (await agent()).state === "ready");
  // It has done more than GitHub knows. Once that is pushed, what GitHub said before no longer counts.
  await until(async () => (await agent()).pr.behind);
  const before = pull.head.sha;
  slow = true;
  await me.do("publish", { agentId });
  assert.notEqual(pushed(), before);
  let now = (await agent()).pr;
  assert.deepEqual([now.behind, now.checks, now.failed], [false, null, []]);
  await new Promise((done) => setTimeout(done, 1000));
  assert.equal((await agent()).pr.checks, null);
  slow = false;
  await until(async () => (await agent()).pr.checks === "failing");
  // Undoing a file: the board knows right away.
  assert.equal((await agent()).changes.files, 2);
  const [{ path: changed }] = (await me.do("changes", { agentId })).files;
  const text = readFileSync(join(folderOf(agentId), changed), "utf8");
  await me.do("revertFile", { agentId, path: changed });
  now = await agent();
  assert.deepEqual([now.changes.files, now.pr.behind], [1, true]);
  writeFileSync(join(folderOf(agentId), changed), text);

  checks = [job(71, "test", "success")];
  await assert.rejects(me.do("fixChecks", { agentId }), { code: "settled" });
  await until(async () => (await agent()).pr.checks === "passing");
  statuses = ["failure"];
  await until(async () => (await agent()).pr.checks === "failing");
  assert.deepEqual((await agent()).pr.failed, ["ci/old"]);
  statuses = ["success"];
  await until(async () => (await agent()).pr.checks === "passing");
  await until(() => unchanged > 3);

  fits = false;
  pull.mergeable = false;
  await assert.rejects(me.do("merge", { agentId }), { code: "conflict" });
  // Nobody has to try in order to find out.
  await until(async () => (await agent()).pr.clash);
  fits = true;
  await until(async () => !(await agent()).pr.clash);
  // One more change right before the merge. It has to be part of what is merged.
  await me.do("say", { agentId, text: "Tidy up the notes" });
  await until(async () => (await agent()).state === "ready");
  writeFileSync(join(folderOf(agentId), "last.txt"), "the last word\n");
  await me.do("merge", { agentId });
  assert.equal(execFileSync("git", ["show", `${opened.head}:last.txt`], { cwd: bare, encoding: "utf8" }), "the last word\n");
  await until(async () => (await agent()).state === "done");
  assert.ok(seen.includes("PUT /repos/acme/shop/pulls/7/merge"));
  assert.equal((await me.state()).tasks[0].done, true);
  await me.do("disconnectGithub");
  await assert.rejects(me.do("repos"), { code: "no_github" });
});
