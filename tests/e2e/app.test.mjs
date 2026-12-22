/** What people do, in a real browser. */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { client, launchBrowser, misfits, picture, root, startServer, until } from "./helpers.mjs";

let browser;
const problems = [];
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

async function open(options) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...options });
  context.setDefaultTimeout(12_000);
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  // Firefox also reports a font it stopped loading because the page was left. 2152398850 is its number for exactly that.
  page.on("console", (message) => message.type() === "error" && !/status of 40[139]|download failed .*status=2152398850 /.test(message.text()) && problems.push(message.text()));
  return page;
}
/** Browsers complain when the server goes away under them. That is not what is tested here. */
const leave = () => Promise.all(browser.contexts().map((context) => context.close()));
const see = (page, text) => page.getByText(text).first().waitFor();

test("from nothing to merged work, alone on a laptop", async () => {
  const server = await startServer();
  try {
    const page = await open();
    await page.goto(`${server.url}/enter?key=${server.key()}`);
    await page.getByLabel("What should we call you?").fill("Ada");
    await page.keyboard.press("Enter");
    await see(page, "Hi Ada. Where is your code?");
    await page.getByRole("button", { name: /Just looking/ }).click();
    await page.getByRole("heading", { name: "tide-clock" }).waitFor();

    // Start a task from the board, answer its question, allow a command.
    await page.getByRole("button", { name: "Start", exact: true }).nth(1).click();
    await page.getByRole("link", { name: "Show the time left until high tide" }).first().click();
    await page.getByRole("button", { name: /in 2 h 14 min/ }).click();
    await see(page, "node --test");
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await see(page, "Happy with it?");
    await page.getByRole("button", { name: "clock.js" }).waitFor();

    // Ask for more, then merge.
    await page.getByPlaceholder(/Tell .* what to change/).fill("Also write a readme");
    await page.keyboard.press("Enter");
    await see(page, "README.md");
    await page.getByRole("button", { name: "Merge into main" }).click();
    await see(page, /is done and has gone home/);
    // What it changed can still be read later, when its working copy is long gone.
    await page.reload();
    await page.getByRole("button", { name: "README.md" }).waitFor();
    await page.locator(".file", { hasText: "clock.js" }).locator(".file-diff").first().waitFor();
    assert.equal(await page.getByRole("button", { name: "Undo this file" }).count(), 0);
    await page.goto(server.url);
    await see(page, "What should get done?");

    // Write a task for later, find it, tick it off.
    await page.goto(`${server.url}/p/tide-clock`);
    await page.getByRole("button", { name: "Add tasks" }).click();
    await page.getByRole("menuitem", { name: "Write a task" }).click();
    await page.getByRole("dialog").getByRole("textbox").first().fill("Buy a boat");
    await page.getByRole("button", { name: "Add to the board" }).click();
    await page.getByRole("button", { name: "Buy a boat" }).waitFor();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("boat");
    await page.getByRole("option", { name: /Buy a boat/ }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Buy a boat" }).click();
    await page.getByRole("button", { name: "Mark done" }).click();
    await page.locator(".lane", { hasText: "Done" }).getByText("Buy a boat").waitFor();
  } finally {
    await leave();
    await server.stop();
  }
});

test("who failed or was stopped goes on with one press", { timeout: 60_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    const start = async (text) => (await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "short", text })).agentId;
    const page = await open();
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);

    await page.goto(`${server.url}/a/${await start("Please fail")}`);
    await see(page, "Is the problem out of the way?");
    assert.equal(await page.getByRole("button", { name: /Merge/ }).count(), 0);
    await page.getByRole("button", { name: "Try again" }).click();
    await until(async () => (await page.getByText("You asked for a failure").count()) === 2);

    await page.goto(`${server.url}/a/${await start("Show the time left until high tide")}`);
    await page.getByRole("button", { name: /02:14/ }).click();
    for (const file of ["tide.js", "clock.js"]) {
      await page.locator(".ask", { hasText: file }).waitFor();
      if (file === "tide.js") await page.getByRole("button", { name: "Allow", exact: true }).click();
    }
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await see(page, "Let it finish, or use what is there.");
    await page.getByRole("button", { name: "Merge into main" }).waitFor();
    await page.getByRole("button", { name: "Carry on" }).click();
    // It goes on where it was, and asks nothing twice.
    for (const wanted of ["clock.js", "tide.test.js", "node --test"]) {
      await page.locator(".ask", { hasText: wanted }).waitFor();
      await page.getByRole("button", { name: "Allow", exact: true }).click();
    }
    await see(page, "all tests pass");
    await see(page, "Happy with it?");
    assert.equal(await page.getByText("How should the time left read?").count(), 1);
    assert.equal(await page.getByRole("button", { name: "Carry on" }).count(), 0);
  } finally {
    await leave();
    await server.stop();
  }
});

test("a screenshot is pasted, dropped or picked, and goes along", async () => {
  const server = await startServer();
  try {
    const page = await open();
    await page.goto(`${server.url}/enter?key=${server.key()}`);
    await page.getByLabel("What should we call you?").fill("Ada");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /Just looking/ }).click();
    await page.getByRole("heading", { name: "tide-clock" }).waitFor();
    await page.goto(server.url);
    /** `how`: "paste" or "drop". Browsers let no test touch the real clipboard. */
    const give = (how, files) =>
      page.evaluate(
        ([how, files]) => {
          const data = new DataTransfer();
          for (const { name, type, bytes } of files) data.items.add(new File([Uint8Array.from(bytes)], name, { type }));
          const event = (kind) => (kind === "paste" ? new ClipboardEvent(kind, { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent(kind, { dataTransfer: data, bubbles: true, cancelable: true }));
          // Firefox gives a made up event an empty clipboard.
          const kinds = how === "paste" ? ["paste"] : ["dragover", "drop"];
          return kinds.map((kind) => {
            const made = event(kind);
            if (kind === "paste" && !made.clipboardData?.files.length) Object.defineProperty(made, "clipboardData", { value: data });
            document.body.dispatchEvent(made);
            return made.defaultPrevented;
          });
        },
        [how, files],
      );
    const shot = (name, width, height) => ({ name, type: "image/png", bytes: [...picture(width, height)] });
    const text = page.getByLabel("What should get done?");
    await text.fill("See the picture");
    assert.deepEqual(await give("paste", [shot("image.png", 3000, 600)]), [true]);
    // Large ones are made smaller before they travel.
    const first = page.locator(".composer .files-picture img");
    await first.waitFor();
    assert.deepEqual(await until(() => first.evaluate((image) => image.complete && image.naturalWidth && [image.naturalWidth, image.naturalHeight])), [2000, 400]);
    assert.deepEqual(await give("drop", [{ name: "log.txt", type: "text/plain", bytes: [104, 105] }, { name: "broken.png", type: "image/png", bytes: [1, 2, 3] }]), [true, true]);
    await page.locator(".composer .files-name").nth(1).waitFor();
    assert.deepEqual(await page.locator(".composer .files-name .cut").allInnerTexts(), ["log.txt", "broken.png"]);
    await page.getByRole("button", { name: "Take out broken.png" }).click();
    // Like the words, they are still there after a look at something else.
    await page.reload();
    await page.locator(".composer .files-name").waitFor();
    assert.equal(await page.locator(".composer .files li").count(), 2);
    await page.getByRole("button", { name: "Start", exact: true }).first().click();
    await see(page, "An agent with AI would take a look at them now");
    await page.locator(".said").getByRole("button", { name: "Look at image.png" }).click();
    await page.getByRole("dialog", { name: "image.png" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    // A picture says enough. Meanwhile the agent has drawn one itself.
    await see(page, "Happy with it?");
    const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
    writeFileSync(join(database.prepare("select folder from agents").get().folder, "logo.png"), picture(64, 48));
    database.close();
    const send = page.getByRole("button", { name: "Send" });
    assert.ok(await send.isDisabled());
    await page.locator('.reply input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: picture() });
    await page.locator(".reply .files-picture").waitFor();
    await send.click();
    await until(async () => (await page.locator(".said .files-picture").count()) === 2);
    assert.equal(await page.locator(".reply .files").count(), 0);
    const drawn = page.getByAltText("logo.png, now");
    await drawn.waitFor();
    assert.equal(await until(() => drawn.evaluate((image) => image.naturalWidth)), 64);

    // On the board it belongs to the task, and stays there when the window is closed.
    await page.goto(`${server.url}/p/tide-clock`);
    await page.getByRole("button", { name: "Write a short README" }).click();
    const task = page.getByRole("dialog");
    await task.waitFor();
    await give("paste", [shot("sketch.png", 40, 40)]);
    await task.locator(".files-picture").waitFor();
    assert.equal(await page.locator(".composer .files").count(), 0);
    await page.keyboard.press("Escape");
    const card = page.locator(".card", { hasText: "Write a short README" });
    await card.getByTitle("sketch.png").waitFor();
    await card.getByRole("button", { name: "Write a short README" }).click();
    await task.getByRole("button", { name: "Take out sketch.png" }).click();
    await task.locator(".files").waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    assert.deepEqual(await misfits(page), []);
    // Where nothing takes it, letting go must not make the browser leave for the file.
    await page.goto(`${server.url}/settings`);
    await page.locator(".settings").waitFor();
    assert.deepEqual(await give("drop", [shot("lost.png", 10, 10)]), [true, true]);
  } finally {
    await leave();
    await server.stop();
  }
});

test("comments on lines of code wait in the message, and go to the agent together", { timeout: 90_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length));
    const { id } = await me.do("addSample", { computerId: computer.id });
    const { agentId } = await me.do("start", { projectId: id, computerId: computer.id, harness: "practice", leash: "off", text: "Show the time left until high tide" });
    const row = async () => (await me.state()).agents.find((item) => item.id === agentId);
    const ask = await until(async () => (await row()).ask);
    await me.do("answer", { agentId, askId: ask.id, answer: { answers: { format: ["02:14"] } } });
    await until(async () => (await row()).state === "ready");
    const [name, value] = me.cookie().split("=");
    const enter = async (options) => {
      const page = await open(options);
      await page.context().addCookies([{ name, value, url: server.url }]);
      await page.goto(`${server.url}/a/${agentId}`);
      await see(page, "Happy with it?");
      return page;
    };

    const page = await enter();
    // The hint is there until someone has done it once.
    const hint = page.getByText("Press a line number to comment");
    await hint.waitFor();
    const box = page.getByLabel("Comment", { exact: true });
    const waiting = page.locator(".notes li");
    const clock = page.locator(".file", { has: page.getByRole("button", { name: "clock.js" }) });
    /** The numbers of the new lines. The old ones have the same. */
    const number = (line) => clock.locator(`[data-column-number="${line}"]:not([data-line-type="change-deletion"])`).first();
    await number(6).click();
    await box.fill("Shorter, please");
    await page.keyboard.press("Enter");
    await waiting.first().waitFor();
    assert.equal(await waiting.count(), 1);
    await hint.waitFor({ state: "detached" });
    // Merging would leave it behind, so that comes second now.
    await see(page, "Your comment is not sent yet.");
    assert.equal(await page.getByRole("button", { name: "Merge into main" }).count(), 0);
    await page.getByRole("button", { name: "Not now" }).click();
    await page.getByRole("button", { name: "Merge into main" }).waitFor();
    // Escape closes only the comment.
    await number(4).click();
    await box.press("Escape");
    await box.waitFor({ state: "detached" });
    assert.equal(await waiting.count(), 1);
    // Several lines: pull the plus along them.
    await number(3).hover();
    const from = await clock.locator("[data-gutter-utility-slot] button").boundingBox();
    const to = await number(4).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 5 });
    await page.mouse.up();
    await box.fill("One line is enough");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await clock.getByRole("button", { name: "Comment on this file" }).click();
    await box.fill("Take this back");
    await page.keyboard.press("Enter");
    await until(async () => (await waiting.count()) === 3);
    // They outlive a reload, each in its place.
    await page.reload();
    await until(async () => (await clock.locator(".note-card").count()) === 3);
    await clock.locator(".note-card", { hasText: "Take this back" }).getByRole("button", { name: "Take back this comment" }).click();
    assert.deepEqual(await page.locator(".notes-at").allInnerTexts(), ["clock.js · line 6", "clock.js · lines 3 to 4"]);
    await see(page, "Your 2 comments are not sent yet.");
    // With nothing else to say, they are enough.
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const said = page.locator(".said-notes li");
    await until(async () => (await said.count()) === 2);
    assert.equal(await said.nth(1).locator("pre").innerText(), "const now = new Date();\nconst next = nextHighTide(now);");
    await page.locator(".note-card, .notes").first().waitFor({ state: "detached" });
    // The quoted code speaks of the high tide. That must not start the old job again.
    await see(page, "I read your comments.");
    await until(async () => (await row()).state === "ready");

    // On a phone the message field is behind the other tab.
    const phone = await enter({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
    await phone.getByRole("tab").nth(1).click();
    await phone.locator('.file:has-text("clock.js") [data-column-number="4"]').first().tap();
    await phone.getByLabel("Comment", { exact: true }).fill("From the bus");
    await phone.getByRole("button", { name: "Comment", exact: true }).tap();
    assert.deepEqual(await misfits(phone), []);
    await phone.getByRole("button", { name: /^Send to / }).tap();
    await phone.locator(".said-notes", { hasText: "From the bus" }).waitFor();
    await until(async () => (await row()).state === "ready");
    const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
    const { folder } = database.prepare("select folder from agents").get();
    database.close();
    const notes = readdirSync(join(folder, "notes")).map((file) => readFileSync(join(folder, "notes", file), "utf8")).join("");
    assert.match(notes, /- clock\.js, line 6: Shorter, please clock\.js, lines 3 to 4: One line is enough\n/);
    assert.match(notes, /- clock\.js, line 4: From the bus\n/);
  } finally {
    await leave();
    await server.stop();
  }
});

test("work can be tried out before it is merged", { timeout: 90_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length));
    const { id } = await me.do("addSample", { computerId: computer.id });
    const { agentId } = await me.do("start", { projectId: id, computerId: computer.id, harness: "practice", leash: "off", text: "Reject times that do not exist" });
    const row = async () => (await me.state()).agents.find((item) => item.id === agentId);
    await until(async () => (await row()).state === "ready");
    const page = await open();
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(`${server.url}/a/${agentId}`);

    // The sample only prints something.
    await page.getByRole("button", { name: "Try it" }).click();
    const card = page.getByRole("region", { name: "Trying it out" });
    await card.getByText("This is what it printed.").waitFor();
    assert.match(await card.getByLabel("What it printed").innerText(), /high tide/i);
    await card.getByRole("button", { name: "Close" }).click();
    await card.waitFor({ state: "detached" });

    // Now it is a web page, and nobody has said how that starts.
    const database = new DatabaseSync(join(server.home, "crowd.db"), { readOnly: true });
    const { folder } = database.prepare("select folder from agents").get();
    database.close();
    writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "tide-clock", type: "module", scripts: { dev: "node page.js", start: "node broken.js" } }));
    writeFileSync(join(folder, "page.js"), 'import { createServer } from "node:http";\ncreateServer((_, answer) => answer.setHeader("content-type", "text/html").end("<h1>High tide</h1>")).listen(process.env.PORT, "127.0.0.1");\n');
    writeFileSync(join(folder, "broken.js"), 'console.log("Looking for the moon");\nthrow new Error("No moon tonight");\n');
    await me.do("updateProject", { id, run: "" });
    await page.getByRole("button", { name: "Try it" }).click();
    const dialog = page.getByRole("dialog", { name: "How does tide-clock start?" });
    const command = dialog.getByLabel("Command");
    await until(async () => (await command.inputValue()) === "npm run dev");
    await dialog.getByRole("button", { name: "npm run start" }).waitFor();
    await dialog.getByRole("button", { name: "Try it" }).click();
    const link = card.getByRole("link", { name: /^Open localhost:\d+/ });
    await link.waitFor();
    assert.deepEqual(await misfits(page), []);
    const address = await link.getAttribute("href");
    const [shown] = await Promise.all([page.waitForEvent("popup"), link.click()]);
    await shown.getByRole("heading", { name: "High tide" }).waitFor();
    await shown.close();
    // Asked once is enough.
    await until(async () => (await me.state()).projects[0].run === "npm run dev");
    await card.getByRole("button", { name: "Stop" }).click();
    await card.waitFor({ state: "detached" });
    await until(() => fetch(address).then(() => false, () => true));

    // One that does not start goes back to the agent, with what it said.
    await me.do("updateProject", { id, run: "npm run start" });
    await page.getByRole("button", { name: "Try it" }).click();
    await card.getByText("It ended with an error.").waitFor();
    assert.match(await card.getByLabel("What it printed").innerText(), /Looking for the moon[\s\S]*No moon tonight/);
    await card.getByRole("button", { name: /^Let .* fix it$/ }).click();
    await see(page, "I see what was printed.");
    await card.waitFor({ state: "detached" });
    await until(async () => (await row()).state === "ready");
  } finally {
    await leave();
    await server.stop();
  }
});

test("a team: set up, invite, join on a phone, only look", async () => {
  const server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1" } });
  try {
    const page = await open();
    await page.goto(`${server.url}/enter?key=${server.key()}`);
    await page.getByLabel("Your name").fill("Ada");
    await page.getByLabel(/Team/).fill("Lab");
    await page.getByLabel("Email").fill("ada@example.com");
    await page.getByLabel(/Password/).fill("a long password");
    await page.keyboard.press("Enter");
    await see(page, "Hi Ada. Where is your code?");
    await page.getByRole("button", { name: /Just looking/ }).click();
    await page.getByRole("heading", { name: "tide-clock" }).waitFor();
    await page.goto(`${server.url}/settings/team`);
    await page.getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option", { name: /Viewer/ }).click();
    await page.getByRole("button", { name: "Make a link" }).click();
    const link = await page.getByRole("dialog").locator("code").innerText();
    assert.match(link, /\/join\//);

    const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await phone.goto(link.replace(/^https?:\/\/[^/]+/, server.url));
    await phone.getByLabel("Your name").fill("Grace");
    await phone.getByLabel("Email").fill("grace@example.com");
    await phone.getByLabel(/Password/).fill("another long one");
    await phone.keyboard.press("Enter");
    await phone.getByRole("button", { name: "Menu" }).tap();
    await phone.getByRole("link", { name: "tide-clock" }).tap();
    await phone.getByRole("heading", { name: "tide-clock" }).waitFor();
    assert.equal(await phone.getByRole("button", { name: "Start", exact: true }).count(), 0, "viewers cannot start agents");
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out on a phone");
    // They see what an agent changes, and cannot comment on it.
    const ada = client(server.url);
    await ada.door("in", { email: "ada@example.com", password: "a long password" });
    const { projects, computers } = await ada.state();
    const { agentId } = await ada.do("start", { projectId: projects[0].id, computerId: computers[0].id, harness: "practice", leash: "off", text: "Tidy up" });
    await until(async () => (await ada.state()).agents.find((item) => item.id === agentId).state === "ready");
    await phone.goto(`${server.url}/a/${agentId}`);
    await phone.getByRole("tab").nth(1).tap();
    await phone.locator('.file [data-column-number="1"]').first().tap();
    await phone.getByRole("button", { name: /notes\// }).waitFor();
    assert.equal(await phone.getByLabel(/^Comment/).count(), 0);
    assert.equal(await phone.getByText("Press a line number to comment").count(), 0);

    // Ada sees Grace arrive without reloading.
    await page.keyboard.press("Escape");
    await see(page, "Grace");
    await page.goto(`${server.url}/settings/you`);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.waitForURL("**/enter");
    await page.getByLabel("Email").waitFor();
    await page.goto(`${server.url}/p/tide-clock`);
    await page.getByLabel("Email").waitFor();
  } finally {
    await leave();
    await server.stop();
  }
});

test("handing over a team takes a second look, and withdrawn invitations leave the list", { timeout: 60_000 }, async () => {
  const server = await startServer({ team: true });
  try {
    const ada = client(server.url);
    await ada.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const ben = client(server.url);
    await ben.door("join", { code: (await ada.do("invite", { role: "admin" })).link.split("/").at(-1), name: "Ben", email: "ben@example.com", password: "a long password" });
    await ben.do("invite", { role: "viewer" });
    await ada.do("invite", { role: "admin" });
    const roles = async () => Object.fromEntries((await ada.state()).people.map((person) => [person.name, person.role]));

    const page = await open();
    const [name, value] = ada.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(`${server.url}/settings/team`);
    await see(page, "Open invitation for an admin");
    await see(page, "Open invitation for a viewer");
    const pick = async (role) => {
      await page.getByRole("combobox", { name: "Role of Ben" }).click();
      await page.getByRole("option", { name: new RegExp(`^${role}`) }).click();
    };
    await pick("Member");
    await page.getByText("Open invitation for a viewer").waitFor({ state: "detached" });
    await see(page, "Open invitation for an admin");

    await pick("Owner");
    await page.getByRole("dialog", { name: "Make Ben the owner?" }).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.deepEqual(await roles(), { Ada: "owner", Ben: "member" });
    await pick("Owner");
    await page.getByRole("button", { name: "Hand over" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.deepEqual(await roles(), { Ada: "admin", Ben: "owner" });
  } finally {
    await server.stop();
  }
});

test("a team without a computer is led to connect one", { timeout: 60_000 }, async () => {
  const server = await startServer({ team: true });
  const home = mkdtempSync(join(tmpdir(), "crowd-laptop-"));
  const page = await open();
  let runner;
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(server.url);
    await page.getByRole("heading", { name: /connect a computer/ }).waitFor();
    // Whoever looks for agents in the settings first is led there too, and sees them as soon as they are here.
    const other = await page.context().newPage();
    await other.goto(`${server.url}/settings/agents`);
    await other.getByText("No computer yet").waitFor();
    await other.getByRole("button", { name: "Connect", exact: true }).click();
    await other.getByRole("dialog").getByText("Waiting for it to connect.").waitFor();
    await other.keyboard.press("Escape");
    const line = await until(async () => /connect (\S+) ([\w]+-[\w]+)/.exec(await page.locator(".copy code").innerText()));
    // The button to copy it has to be in sight, however long the address is.
    const [card, button] = await Promise.all([page.locator(".first-connect").boundingBox(), page.getByRole("button", { name: "Copy" }).boundingBox()]);
    assert.ok(button.x + button.width <= card.x + card.width);
    runner = spawn(process.execPath, [join(root, "public/crowd.mjs"), "connect", line[1], line[2]], { env: { ...process.env, CROWD_HOME: home, CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1" }, stdio: "ignore" });
    await page.getByRole("heading", { name: /Where is your code/ }).waitFor();
    await other.getByText("You can also install").waitFor();
    await page.getByRole("button", { name: /Just looking/ }).click();
    await page.getByRole("heading", { name: "tide-clock" }).waitFor();
  } finally {
    if (runner) {
      const over = new Promise((done) => runner.once("exit", done));
      runner.kill("SIGTERM");
      await over;
    }
    await leave();
    await server.stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("without Git the first page says how to get it, and goes on by itself", { timeout: 60_000 }, async () => {
  // Like the "git" of a new Mac, which is there and does nothing.
  const place = mkdtempSync(join(tmpdir(), "crowd-nogit-"));
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const git = (body) => writeFileSync(join(place, "git"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  git('echo "xcode-select: note: No developer tools were found, requesting install." >&2; exit 1');
  const server = await startServer({ env: { PATH: `${place}:${process.env.PATH}` } });
  try {
    const page = await open();
    await page.goto(`${server.url}/enter?key=${server.key()}`);
    await page.getByLabel("What should we call you?").fill("Ada");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Hi Ada. First, install Git." }).waitFor();
    await see(page, process.platform === "darwin" ? "xcode-select --install" : "sudo apt install git");
    await page.goto(`${server.url}/settings/computers`);
    await page.getByRole("button", { name: "Git is missing" }).click();
    await page.getByRole("dialog").getByText("Waiting for it").waitFor();
    await page.goto(server.url);
    await page.getByRole("heading", { name: "First, install Git" }).waitFor();
    git(`exec "${real}" "$@"`);
    await page.getByRole("button", { name: /Just looking/ }).click();
    await page.getByRole("heading", { name: "tide-clock" }).waitFor();
  } finally {
    await leave();
    await server.stop();
    rmSync(place, { recursive: true, force: true });
  }
});

test("a long conversation and a big crowd stay easy to handle", { timeout: 60_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    const start = async (text) => (await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text })).agentId;
    const long = await start("Tidy up the notes");
    for (let i = 0; i < 9; i++) await start(`Small thing ${i}`);
    await until(async () => (await me.state()).agents.every((agent) => agent.state === "ready"));

    const db = new DatabaseSync(join(server.home, "crowd.db"));
    db.exec("pragma busy_timeout = 5000");
    const add = db.prepare("insert into items (id, agent_id, at, data) values (?, ?, ?, ?)");
    const at = new Date().toISOString();
    db.exec("begin");
    for (let i = 0; i < 1200; i++) add.run(`itm_long${i}`, long, at, JSON.stringify({ id: `itm_long${i}`, agentId: long, at, kind: "agent", text: `Entry ${i}.` }));
    db.exec("commit");
    db.close();

    const page = await open();
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(`${server.url}/a/${long}`);
    await page.getByText("Entry 1199.").waitFor();

    // The open agent is always in the list, and the rest is one click away.
    const listed = page.locator("nav[aria-label=Main] a.side-agent");
    assert.equal(await listed.count(), 6);
    assert.equal(await page.locator("nav[aria-label=Main] a.side-agent[aria-current]").count(), 1);
    await page.getByRole("button", { name: "4 more" }).click();
    assert.equal(await listed.count(), 10);

    const earlier = page.getByRole("button", { name: "Show earlier" });
    assert.equal(await page.getByText("Entry 699.").count(), 0);
    await earlier.scrollIntoViewIfNeeded();
    const first = page.getByText("Entry 700.");
    const before = (await first.boundingBox()).y;
    await earlier.click();
    await page.getByText("Entry 699.").waitFor();
    const now = (await first.boundingBox()).y;
    assert.ok(Math.abs(now - before) < 60, `what was on screen stays there, but it went from ${before} to ${now}`);
    await earlier.click();
    await page.getByText("Entry 0.", { exact: true }).waitFor();
    await earlier.waitFor({ state: "detached" });
    assert.equal(await page.getByText("Tidy up the notes").last().isVisible(), true);

    // On a phone the changes are behind a tab that says how many there are.
    await page.setViewportSize({ width: 390, height: 844 });
    const tab = page.getByRole("tab", { name: /1 file \+/ });
    assert.ok(await tab.getByText("1 file").isVisible());
    await tab.click();
    await page.locator(".changes-head").getByText("1 file").waitFor();
  } finally {
    await leave();
    await server.stop();
  }
});

test("a lost connection, double clicks and wandering off cost nobody their words", { timeout: 60_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    await me.do("addSample", { computerId: computer.id });
    // Requests that pass through a service worker cannot be cut off from here.
    const page = await open({ serviceWorkers: "block" });
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(server.url);
    const box = page.getByRole("textbox", { name: "What should get done?" });

    // No connection: it says so, and the text stays. Afterwards the same text starts one agent.
    await box.fill("Tidy up the notes");
    await page.route("**/api/do/**", (route) => route.abort());
    await page.getByRole("button", { name: "Start", exact: true }).first().click();
    await see(page, "The server does not answer");
    assert.equal(await box.inputValue(), "Tidy up the notes");
    await page.unroute("**/api/do/**");
    await page.getByRole("button", { name: "Start", exact: true }).first().dblclick();
    await page.waitForURL("**/a/**");
    assert.equal((await me.state()).agents.length, 1);
    await page.getByText("Happy with it?").waitFor();

    // Half a reply is still there after looking at something else.
    const reply = page.getByRole("textbox", { name: /^Message to/ });
    await reply.fill("Also mention the");
    await page.getByRole("link", { name: "Home" }).first().click();
    await box.waitFor();
    assert.equal(await box.inputValue(), "");
    await page.goBack();
    await reply.waitFor();
    assert.equal(await reply.inputValue(), "Also mention the");

    // A reply that could not be sent comes back above what was written since.
    await page.route("**/api/do/say", async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.abort();
    });
    await reply.press("Enter");
    await reply.fill("tides");
    await until(async () => (await reply.inputValue()) === "Also mention the\n\ntides");
    await page.unroute("**/api/do/say");
    await reply.press("Enter");
    await until(async () => (await reply.inputValue()) === "");
    const [agent] = (await me.state()).agents;
    await until(async () => (await me.do("conversation", { agentId: agent.id })).items.some((item) => item.text === "Also mention the\n\ntides"));
    for (const at of [...problems.keys()].reverse()) if (/Failed to load resource|access control|NetworkError/i.test(problems[at])) problems.splice(at, 1);
  } finally {
    await leave();
    await server.stop();
  }
});

test("signing in on a phone: nothing hides behind the keyboard", { timeout: 60_000 }, async () => {
  const server = await startServer({ team: true });
  try {
    await client(server.url).door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await page.goto(`${server.url}/enter`);
    const button = page.getByRole("button", { name: "Sign in" });
    await button.waitFor();
    const { y, height } = await button.boundingBox();
    // An iPhone's keyboard with its bar takes 390 of these 844 points.
    assert.ok(y + height <= 454, `the button ends at ${y + height}`);
    // It waits until someone wants to write. With a mouse, the first field is ready at once.
    if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
    const desk = await open();
    await desk.goto(`${server.url}/enter`);
    await desk.waitForFunction(() => document.activeElement?.getAttribute("name") === "email");
  } finally {
    await leave();
    await server.stop();
  }
});

test("many tabs at once all stay alive", { timeout: 90_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    // A browser keeps six connections to one server at most, over all its tabs.
    const first = await open();
    const [name, value] = me.cookie().split("=");
    await first.context().addCookies([{ name, value, url: server.url }]);
    const tabs = [first];
    while (tabs.length < 9) tabs.push(await first.context().newPage());
    for (const tab of tabs) {
      await tab.goto(server.url);
      await tab.getByRole("heading", { level: 1 }).waitFor({ timeout: 5000 });
    }
    // Something happens, and every one of them hears about it.
    const everywhere = async (team, some = tabs) => {
      await me.do("renameTeam", { name: team });
      for (const tab of some) await tab.waitForFunction((words) => document.title.includes(words), team, { timeout: 5000 });
    };
    await everywhere("Harbour");
    // The first one, which opened the line, is closed. The others do not notice.
    await first.close();
    await everywhere("Lighthouse", tabs.slice(1));
    // Signing out in one of them ends it in all.
    await me.door("out", {});
    for (const tab of tabs.slice(1)) await tab.waitForURL("**/enter", { timeout: 10_000 });
  } finally {
    await leave();
    await server.stop();
  }
});

test("where tabs cannot share a line, each has its own, and gives it back when nobody looks", { timeout: 90_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const [name, value] = me.cookie().split("=");
    const here = async () => (await me.state()).people[0].online;
    const hears = async (page, team) => {
      await me.do("renameTeam", { name: team });
      await page.waitForFunction((words) => document.title.includes(words), team, { timeout: 5000 });
    };
    const start = async (prepare) => {
      const page = await open();
      await page.context().addCookies([{ name, value, url: server.url }]);
      await page.clock.install();
      await page.addInitScript(prepare);
      await page.goto(server.url);
      return page;
    };

    // A browser that does not know them.
    const page = await start(() => {
      delete window.SharedWorker;
      let state = "visible";
      Object.defineProperty(document, "visibilityState", { get: () => state });
      window.turn = (next) => {
        state = next;
        document.dispatchEvent(new Event("visibilitychange"));
      };
    });
    await page.getByRole("heading", { level: 1 }).waitFor();
    await hears(page, "Harbour");
    await page.evaluate(() => window.turn("hidden"));
    await page.clock.runFor(30_000);
    await hears(page, "Lighthouse");
    await page.clock.runFor(40_000);
    await until(async () => !(await here()));
    await me.do("renameTeam", { name: "Mole" });
    await page.evaluate(() => window.turn("visible"));
    await page.waitForFunction(() => document.title.includes("Mole"));
    await hears(page, "Pier");
    await page.context().close();

    // One where the worker never says a word.
    const other = await start(() => {
      window.SharedWorker = class {
        port = { postMessage() {}, close() {}, onmessage: null };
      };
    });
    await other.clock.runFor(5000);
    await other.getByRole("heading", { level: 1 }).waitFor();
    await hears(other, "Quay");
  } finally {
    await leave();
    await server.stop();
  }
});

test("a page that cannot get its data says so, keeps trying, and recovers by itself", { timeout: 60_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    const { agentId } = await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text: "Tidy up the notes" });
    await until(async () => (await me.state()).agents[0].state === "ready");
    const page = await open({ serviceWorkers: "block" });
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);

    // First there is no answer at all, then a proxy answers for a server that is just starting.
    const cut = [];
    for (const what of ["state", "do/conversation", "do/changes"]) {
      let tries = 0;
      await page.route(`**/api/${what}`, async (route) => {
        tries += 1;
        cut.push(what);
        if (tries === 1) await route.abort();
        else if (tries === 2) await route.fulfill({ status: 502, body: "Bad gateway" });
        else await route.continue();
      });
    }
    await page.goto(`${server.url}/a/${agentId}`);
    await see(page, "The server does not answer. Trying again…");
    // It does not claim that there is nothing while it cannot know.
    assert.equal(await page.getByText("None yet").count(), 0);
    await page.getByRole("heading", { name: "Tidy up the notes" }).waitFor();
    await see(page, "Happy with it?");
    await see(page, "I'm the practice agent");
    await page.getByRole("button", { name: /\.md/ }).first().waitFor();
    assert.equal(await page.getByText("The server does not answer").count(), 0);
    assert.equal(await page.getByText("Lost the server").count(), 0);
    for (const what of ["state", "do/conversation", "do/changes"]) assert.ok(cut.filter((item) => item === what).length >= 3, what);
    for (const at of [...problems.keys()].reverse()) if (/Failed to load resource|access control|NetworkError|502/i.test(problems[at])) problems.splice(at, 1);
  } finally {
    await leave();
    await server.stop();
  }
});

test("what an agent says while its conversation is still loading is not lost", { timeout: 60_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    const page = await open({ serviceWorkers: "block" });
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(server.url);
    await page.getByRole("textbox", { name: "What should get done?" }).waitFor();

    // The answer is from the very beginning, but only arrives once the agent has said a lot and asked something.
    let first = true;
    await page.route("**/api/do/conversation", async (route) => {
      if (!first) return route.continue();
      first = false;
      const response = await route.fetch();
      await until(async () => (await me.state()).agents[0]?.state === "asking");
      await new Promise((done) => setTimeout(done, 300));
      await route.fulfill({ response });
    });
    const { tasks } = await me.state();
    const task = tasks.find((item) => item.title === "Show the time left until high tide");
    const { agentId } = await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "normal", taskId: task.id, text: task.title });
    await page.locator(`a[href="/a/${agentId}"]`).first().click();
    await page.getByRole("button", { name: /in 2 h 14 min/ }).waitFor();
    const { items } = await me.do("conversation", { agentId });
    const said = items.filter((item) => item.kind === "agent").map((item) => item.text);
    assert.ok(said.length > 0);
    // Once, and whole: nothing missing and nothing doubled.
    for (const text of said) assert.equal(await page.locator(".agent-scroll").getByText(text, { exact: true }).count(), 1, text);
  } finally {
    await leave();
    await server.stop();
  }
});

test("a dead line that reports no error is noticed, and the page catches up", { timeout: 60_000 }, async () => {
  const server = await startServer({ env: { CROWD_BEAT: "400" } });
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const page = await open();
    // The first line falls silent when told to, the way it does after sleep: no error, just nothing any more.
    await page.addInitScript(() => {
      const Real = window.EventSource;
      let count = 0;
      window.EventSource = class extends Real {
        #mute = ++count === 1;
        set onmessage(listener) {
          super.onmessage = (event) => (this.#mute && window.silent ? undefined : listener(event));
        }
      };
    });
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    await page.goto(`${server.url}/settings/you`);
    await page.getByLabel("Name").waitFor();
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    await page.evaluate(() => (window.silent = true));
    await me.do("addSample", { computerId: computer.id });
    await page.locator("nav[aria-label=Main]").getByText("tide-clock").waitFor({ timeout: 12_000 });
  } finally {
    await leave();
    await server.stop();
  }
});

test("what holds an agent up comes first, also on a phone, and a newcomer is never stuck", { timeout: 60_000 }, async () => {
  const server = await startServer();
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const [name, value] = me.cookie().split("=");
    const page = await open({ viewport: { width: 390, height: 844 } });
    await page.context().addCookies([{ name, value, url: server.url }]);

    // No agent on this computer: the page says how to get one.
    await page.goto(server.url);
    await page.getByRole("link", { name: "Show me how to get one" }).click();
    await page.getByText("You can also install").waitFor();

    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    await page.goto(`${server.url}/p/tide-clock`);
    await page.getByText("Press Start on a task, and an agent gets to work here.").waitFor();
    const inView = async (text) => page.getByRole("heading", { name: text }).evaluate((node) => node.getBoundingClientRect().left >= 0 && node.getBoundingClientRect().right <= innerWidth);
    assert.equal(await inView(/^To do/), true);

    const go = async (text, state) => {
      const { agentId } = await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text });
      await until(async () => (await me.state()).agents.find((item) => item.id === agentId).state === state);
    };
    await go("Tidy up the notes", "ready");
    await go("Show the time left until high tide, please", "asking");
    // Nothing moves while someone is looking at it, only when they open the page.
    assert.equal(await inView(/^To do/), true);
    await page.reload();
    await page.getByRole("heading", { name: /^Needs a human/ }).waitFor();
    assert.equal(await inView(/^Needs a human/), true);
    const lane = page.locator(".lane", { has: page.getByRole("heading", { name: /^Needs a human/ }) });
    assert.match(await lane.getByRole("listitem").first().innerText(), /high tide, please/);
  } finally {
    await leave();
    await server.stop();
  }
});

test("long words and small screens never push a page sideways", { timeout: 60_000 }, async () => {
  // A home folder with a long way to it, and as on many servers only reached through a link.
  const place = mkdtempSync(join(tmpdir(), "crowd-place-"));
  mkdirSync(join(place, "volume-".repeat(9), "code/shop"), { recursive: true });
  symlinkSync(join(place, "volume-".repeat(9)), join(place, "home"));
  const server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1", HOME: join(place, "home") } });
  try {
    const me = client(server.url);
    const long = (text) => `${text}${"x".repeat(90)}`;
    await me.door("setup", { key: server.key(), name: "Donaudampfschifffahrtsgesellschaftskapitän Max", team: "Rindfleischetikettierungsüberwachungsgesetz", email: `${"a".repeat(60)}@example.com`, password: "a long password" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    await me.do("updateComputer", { id: computer.id, name: "x".repeat(58) });
    await me.do("addTask", { projectId, title: long("Task_"), notes: long("https://example.com/") });
    const { agentId } = await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text: long("Tidy_") });
    await until(async () => (await me.state()).agents[0].state === "ready");
    const [name, value] = me.cookie().split("=");
    const wide = [];
    // 320 is also what a 1280 pixel window has left at 400 % zoom.
    for (const width of [320, 390, 768, 1280]) {
      const page = await open({ viewport: { width, height: 740 } });
      await page.context().addCookies([{ name, value, url: server.url }]);
      for (const path of ["/", "/p/tide-clock", `/a/${agentId}`, "/settings/you", "/settings/team", "/settings/computers", "/settings/agents", "/settings/github"]) {
        await page.goto(`${server.url}${path}`);
        await page.locator("main :is(h1, h2, textarea)").first().waitFor();
        const over = await page.evaluate(() => Math.max(...[document.documentElement, document.querySelector("main")].map((box) => box.scrollWidth - box.clientWidth)));
        if (over > 0) wide.push(`${path} at ${width}: ${over} pixels too wide`);
      }
    }
    assert.deepEqual(wide, []);

    // In WebKit, Playwright does not see the requests of a page with a service worker.
    const page = await open({ serviceWorkers: "block" });
    await page.context().addCookies([{ name, value, url: server.url }]);
    let line = "good";
    const met = [];
    await page.route("**/api/do/browse", async (route) => {
      met.push(line);
      if (line === "refuse") return route.fulfill({ status: 403, json: { error: "You may not look in there.", code: "forbidden" } });
      if (line === "slow") await new Promise((done) => setTimeout(done, 700));
      return route.continue();
    });
    await page.goto(server.url);
    await page.getByRole("button", { name: "Add a project" }).first().click();
    const dialog = page.getByRole("dialog");
    // Nothing is a Git project yet, so it starts with the folders.
    await dialog.getByRole("button", { name: "code" }).waitFor();
    const list = await dialog.getByRole("list", { name: "Folders" }).boundingBox();
    const frame = await dialog.boundingBox();
    assert.ok(list.x + list.width < frame.x + frame.width, "the list ends inside the dialog");
    // All of the home folder is not a project, also when the way there leads through a link.
    assert.equal(await dialog.getByText("no version history").count(), 0);
    await assert.rejects(me.do("addFolder", { computerId: computer.id, path: join(place, "home"), init: true }), /everything you have/);
    assert.ok(!existsSync(join(place, "home/.git")));
    await dialog.getByRole("button", { name: "code" }).click();
    await dialog.getByRole("button", { name: "shop" }).waitFor();
    // A folder that cannot be opened leaves the last one usable.
    line = "refuse";
    await dialog.getByRole("button", { name: "shop" }).click();
    await see(page, "You may not look in there.");
    await dialog.getByRole("button", { name: "Start one here and add it" }).waitFor();
    // On a slow line, what is offered must never mean the folder before.
    line = "slow";
    await dialog.getByRole("button", { name: "shop" }).click();
    await dialog.getByRole("button", { name: "Start one here and add it" }).click();
    await page.getByRole("heading", { name: "shop" }).waitFor();
    assert.deepEqual(met, ["good", "good", "refuse", "slow"]);
  } finally {
    await leave();
    await server.stop();
    rmSync(place, { recursive: true, force: true });
  }
});

test("people on Windows are told to use WSL, others are not bothered with it", async () => {
  const server = await startServer({ team: true });
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
    const [name, value] = me.cookie().split("=");
    for (const [userAgent, told] of [["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0", 1], ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0", 0]]) {
      const page = await open({ userAgent });
      await page.context().addCookies([{ name, value, url: server.url }]);
      await page.goto(`${server.url}/settings/computers`);
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByText("Waiting for it to connect").waitFor();
      assert.equal(await page.getByText("use a WSL terminal").count(), told, userAgent);
    }
  } finally {
    await leave();
    await server.stop();
  }
});

test("text that turns into more than text can neither run nor call home", async () => {
  const outside = [];
  const elsewhere = createServer((request, response) => (outside.push(request.url), response.end("ok")));
  await new Promise((done) => elsewhere.listen(0, "127.0.0.1", done));
  const away = `http://127.0.0.1:${elsewhere.address().port}`;
  const server = await startServer();
  try {
    const page = await (await browser.newContext()).newPage();
    for (const path of [`/enter?key=${server.key()}`, "/not/a/page"]) {
      await page.goto(`${server.url}${path}`);
      const ran = await page.evaluate(async (away) => {
        const box = document.createElement("div");
        box.innerHTML = `<img src="${away}/picture"><img src="x" onerror="window.ran = 'handler'">`;
        document.body.append(box);
        const script = document.createElement("script");
        script.textContent = "window.ran = 'script'";
        document.body.append(script);
        await fetch(`${away}/fetch`, { mode: "no-cors" }).catch(() => {});
        navigator.sendBeacon(`${away}/beacon`, "secret");
        await new Promise((done) => setTimeout(done, 300));
        return window.ran ?? null;
      }, away);
      assert.equal(ran, null, path);
    }
    assert.deepEqual(outside, []);
    // Every visit has a key of its own.
    const key = async () => /'nonce-([^']+)'/.exec((await fetch(`${server.url}/enter`)).headers.get("content-security-policy"))[1];
    assert.notEqual(await key(), await key());
  } finally {
    await leave();
    await server.stop();
    elsewhere.close();
  }
});

test("long names and narrow windows: everything stays in its place", { timeout: 120_000 }, async () => {
  const server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "1" } });
  try {
    const me = client(server.url);
    await me.door("setup", { key: server.key(), name: "Ada Wolkenstein-Hohenfels", team: "The Laboratory for Rather Long Names", email: "ada.wolkenstein-hohenfels@department.example.com", password: "a long password" });
    const code = (await me.do("invite", { role: "member" })).link.split(/[=/]/).pop();
    await client(server.url).door("join", { code, name: "Bartholomäus Donaudampfschifffahrt", email: "bartholomaeus@example.com", password: "another long one" });
    const computer = await until(async () => (await me.state()).computers.find((item) => item.online && item.harnesses.length > 0));
    const { id: projectId } = await me.do("addSample", { computerId: computer.id });
    const long = "Reconsider the Donaudampfschifffahrtsgesellschaftskapitänsmützenverordnung in src/components/BreadcrumbNavigationItemRendererFactory.tsx";
    await me.do("addTask", { projectId, title: long, notes: `${long}\n\nhttps://example.com/${"path/".repeat(30)}` });
    const start = async (text) => (await me.do("start", { projectId, computerId: computer.id, harness: "practice", leash: "off", text })).agentId;
    const asking = await start("Show the time left until high tide");
    const ready = await start(long);
    // As many as it takes to fill the row above the box.
    for (let i = 0; i < 9; i++) await start(`Small thing ${i}`);
    await until(async () => (await me.state()).agents.every((agent) => agent.state === (agent.id === asking ? "asking" : "ready")));
    const db = new DatabaseSync(join(server.home, "crowd.db"));
    db.exec("pragma busy_timeout = 5000");
    const at = new Date().toISOString();
    const text = [
      "| Module | Before | After | What changed, and why that was needed |\n|---|---:|---:|---|\n| `src/components/BreadcrumbNavigation.tsx` | 120 ms | 14 ms | Works out the next tide only once |",
      `\`\`\`ts\nexport const answer = compute(${"something, ".repeat(20)});\n\`\`\``,
      `See https://example.com/${"segment-".repeat(14)} and \`src/${"folder/".repeat(16)}file.ts\`.`,
    ].join("\n\n");
    db.prepare("insert into items (id, agent_id, at, data) values (?, ?, ?, ?)").run("itm_rich", ready, at, JSON.stringify({ id: "itm_rich", agentId: ready, at, kind: "agent", text }));
    const add = (kind, data) => db.prepare("insert into items (id, agent_id, at, data) values (?, ?, ?, ?)").run(`itm_${kind}`, asking, at, JSON.stringify({ id: `itm_${kind}`, agentId: asking, at, kind, ...data }));
    add("plan", { plan: Array.from({ length: 30 }, (_, i) => ({ text: `Step ${i + 1} of many`, status: i < 20 ? "done" : i === 20 ? "doing" : "open" })) });
    const { folder } = db.prepare("select folder from agents where id = ?").get(ready);
    db.close();
    renameSync(join(folder, "clock.js"), join(folder, "watch.js"));
    writeFileSync(join(folder, "empty.txt"), "");
    mkdirSync(join(folder, "src/components/navigation/breadcrumbs/items/renderers"), { recursive: true });
    writeFileSync(join(folder, "src/components/navigation/breadcrumbs/items/renderers/ItemRenderer.tsx"), "export const a = 1;\n");
    writeFileSync(join(folder, "data.csv"), "1,2,3\n".repeat(3000));

    const page = await open();
    const [name, value] = me.cookie().split("=");
    await page.context().addCookies([{ name, value, url: server.url }]);
    const { slug } = (await me.state()).projects[0];
    const places = ["/", `/p/${slug}`, `/a/${asking}`, `/a/${ready}`, ...["you", "team", "computers", "agents", "github"].map((section) => `/settings/${section}`)];
    const found = [];
    for (const width of [1280, 1024, 860, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const place of places) {
        await page.goto(server.url + place);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await page.waitForTimeout(250);
        for (const misfit of await misfits(page)) found.push(`${place} at ${width}: ${misfit}`);
        // One more button appears as soon as someone writes.
        const box = page.locator(".composer textarea");
        if ((await box.count()) === 0) continue;
        await box.fill("Write a readme");
        await page.getByRole("button", { name: "Save for later" }).waitFor();
        for (const misfit of await misfits(page)) found.push(`${place} at ${width}, writing: ${misfit}`);
        await box.fill("");
      }
      await page.goto(`${server.url}/p/${slug}`);
      await page.getByRole("button", { name: "Project settings" }).click();
      await page.getByRole("dialog").waitFor();
      for (const misfit of await misfits(page)) found.push(`project settings at ${width}: ${misfit}`);
    }
    assert.deepEqual(found, []);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${server.url}/a/${ready}`);
    const file = (path) => page.locator(".file", { hasText: path });
    await file("watch.js").getByText("was clock.js").waitFor();
    await file("watch.js").getByText("Only its name changed.").waitFor();
    // Of a long path, the folder is cut and the name stays.
    const whole = (part) => file("ItemRenderer.tsx").locator(part).evaluate((item) => item.scrollWidth <= item.clientWidth + 1);
    assert.deepEqual([await whole(".path-folder"), await whole(".path-file")], [false, true]);
    await file("empty.txt").getByText("The file is empty.").waitFor();
    // Data does not push everything else out of sight.
    assert.equal(await file("data.csv").locator(".file-diff").count(), 0);
    await file("data.csv").getByRole("button", { name: "data.csv" }).click();
    await file("data.csv").locator(".file-diff").waitFor();

    // The step an agent is at is in sight, however long the plan.
    await page.goto(`${server.url}/a/${asking}`);
    const row = await page.getByText("Step 21 of many").boundingBox();
    const list = await page.locator(".plan ol").boundingBox();
    assert.ok(row.y >= list.y && row.y + row.height <= list.y + list.height, "the current step is visible");

    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(server.url);
    await page.locator(".crowd-more:visible").getByText("+7").waitFor();
    assert.equal(await page.locator(".crowd-one:visible").count(), 4);
  } finally {
    await leave();
    await server.stop();
  }
});

test("nothing was logged as an error along the way", () => assert.deepEqual(problems, []));
