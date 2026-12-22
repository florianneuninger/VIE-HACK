/** The desktop app: its own server on this computer, or a team's server that may use this computer. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { client, root, startServer, until } from "./helpers.mjs";

const packed = join(root, "dist-desktop/Crowd Controll.app/Contents/MacOS/Electron");
const { _electron } = await import("playwright");
const skip = process.platform === "linux" && !process.env.DISPLAY && "needs a screen";
async function launch(more = {}) {
  const data = mkdtempSync(join(tmpdir(), "crowd-desktop-"));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    ...(process.env.CROWD_TEST_PACKED ? { executablePath: packed, args: [] } : { args: [root] }),
    env: { ...env, HOME: data, CROWD_DESKTOP_DATA: join(data, "app"), CROWD_HOME: join(data, "home"), CROWD_ONLY_PRACTICE: "1", CROWD_PLAIN_PATH: "1", CROWD_PRACTICE_PACE: "0.05", PORT: "", ...more },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(30_000);
  return { app, page, data, stop: async () => (await app.close(), rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })) };
}

test("on this computer: one click, and it remembers", { timeout: 90_000, skip }, async () => {
  const { page, app, data, stop } = await launch();
  try {
    await page.getByRole("button", { name: "On this computer" }).click();
    await page.getByLabel("What should we call you?").fill("Ada");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /Just looking/ }).click();
    await page.getByRole("heading", { name: "tide-clock" }).waitFor();
    await page.getByRole("button", { name: "Start", exact: true }).nth(1).click();
    await page.locator(".side-count").waitFor();
    assert.equal(await until(() => app.evaluate(({ app }) => app.getBadgeCount())), 1);
    assert.equal(JSON.parse(readFileSync(join(data, "app/settings.json"), "utf8")).where, "local");
  } finally {
    await stop();
  }
});

test("a team server: open it, and let it use this computer", { timeout: 90_000, skip }, async () => {
  const server = await startServer({ team: true, env: { CROWD_AGENTS_ON_SERVER: "0" } });
  const me = client(server.url);
  await me.door("setup", { key: server.key(), name: "Ada", team: "Lab", email: "ada@example.com", password: "a long password" });
  const { page, app, data, stop } = await launch();
  try {
    await page.getByLabel("Team server").fill("http://example.com");
    await page.getByRole("button", { name: "Open" }).click();
    await page.getByText("not encrypted").waitFor();
    await page.getByLabel("Team server").fill(server.url);
    await page.getByRole("button", { name: "Open" }).click();
    await page.getByLabel("Email").fill("ada@example.com");
    await page.getByLabel("Password").fill("a long password");
    await page.keyboard.press("Enter");
    await page.getByRole("link", { name: "Ada" }).click();
    await page.getByRole("link", { name: "Computers" }).click();
    // Someone has to say yes outside the page.
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 1 })));
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await page.waitForTimeout(500);
    assert.equal((await me.state()).computers.filter((item) => !item.isServer).length, 0);
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 0 })));
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await until(async () => (await me.state()).computers.some((item) => !item.isServer && item.online && item.harnesses.length > 0));
    assert.ok(existsSync(join(data, ".crowdcontroll/teams")));
    // Links to other places leave the app alone.
    await page.evaluate(() => (location.href = "https://example.com/"));
    await page.waitForTimeout(300);
    assert.ok(page.url().startsWith(server.url));
  } finally {
    await stop();
    await server.stop();
  }
});
