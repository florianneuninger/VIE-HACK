/** Copies what cannot be made again: the database with everything in it, and the keys. Safe while the server runs. */
import { chmodSync, chownSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const KEYS = ["secret.key", "door.key"];
const stamp = () => new Date().toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "");

/** Throws when that file is not a whole and healthy board. */
function check(file) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const { integrity_check: verdict } = database.prepare("pragma integrity_check").get();
    if (verdict !== "ok") throw new Error(`it is damaged: ${verdict}`);
    if (!database.prepare("select 1 from sqlite_master where name = 'people'").get()) throw new Error("there is no board in it");
  } finally {
    database.close();
  }
}

export async function backup(home, folder) {
  const from = join(home, "crowd.db");
  if (!folder) return console.error("Say where to: npm run backup -- /some/folder"), 1;
  if (!existsSync(from)) return console.error(`There is no board in ${home}. Set CROWD_HOME here if you set it for the server.`), 1;
  const name = `crowd-${stamp()}`;
  const to = join(resolve(folder), name);
  if (existsSync(to)) return console.error(`${to} is there already.`), 1;
  // Written under another name first, so a folder with the final name is always complete.
  const draft = `${to}.part`;
  try {
    mkdirSync(draft, { recursive: true, mode: 0o700 });
    const live = new DatabaseSync(from);
    try {
      live.exec("pragma busy_timeout = 10000");
      // One consistent moment, also when someone writes at the same time.
      live.prepare("vacuum into ?").run(join(draft, "crowd.db"));
    } finally {
      live.close();
    }
    check(join(draft, "crowd.db"));
    chmodSync(join(draft, "crowd.db"), 0o600);
    for (const key of KEYS) if (existsSync(join(home, key))) copyFileSync(join(home, key), join(draft, key));
    renameSync(draft, to);
  } catch (error) {
    rmSync(draft, { recursive: true, force: true });
    console.error(`No backup was made: ${error.message}`);
    return 1;
  }
  console.log(`${to} (${(statSync(join(to, "crowd.db")).size / 1024 / 1024).toFixed(1)} MB)`);
  return 0;
}

/**
 * Brings a backup back. What is there now is not deleted but moved aside, in the shape of a backup,
 * so that this can be undone the same way.
 */
export function restore(home, folder) {
  const say = (text) => (console.error(text), 1);
  if (!folder) return say("Say which one: npm run restore -- /some/folder/crowd-…");
  const from = resolve(folder);
  const now = join(home, "crowd.db");
  // Before an update the server puts aside just the database, as one file. The keys stay the same then.
  const alone = existsSync(from) && statSync(from).isFile();
  const board = alone ? from : join(from, "crowd.db");
  if (!existsSync(board)) {
    const inside = existsSync(from) && statSync(from).isDirectory() ? readdirSync(from).filter((name) => existsSync(join(from, name, "crowd.db"))).sort() : [];
    return say(inside.length > 0 ? `Pick one of the backups in there:\n${inside.map((name) => `  ${join(from, name)}`).join("\n")}` : `There is no backup in ${from}.`);
  }
  if (board === resolve(now)) return say("That is the board itself, not a backup of it.");
  try {
    check(board);
  } catch (error) {
    return say(`Nothing was changed. The backup in ${from} cannot be used: ${error.message}`);
  }
  if (existsSync(now)) {
    try {
      // Only goes through when nobody else has it open, also not in another container. Leaves everything in one file.
      const live = new DatabaseSync(now);
      try {
        live.exec("pragma journal_mode = delete");
      } finally {
        live.close();
      }
    } catch (error) {
      if (/locked|busy/i.test(error.message)) return say("Nothing was changed. Crowd Controll is still running with that board. Stop it first.");
      // Broken beyond opening. That may be the very reason for this, so it is moved aside as it is.
    }
  }
  const aside = join(home, `before-restore-${stamp()}`);
  const files = ["crowd.db", "crowd.db-wal", "crowd.db-shm", ...KEYS];
  const fresh = ["crowd.db", ...(alone ? [] : KEYS.filter((name) => existsSync(join(from, name))))];
  // Whoever starts the server has to be able to use what an administrator brings back.
  const owner = process.getuid?.() === 0 ? statSync(existsSync(home) ? home : dirname(home)) : null;
  const own = (path) => owner && chownSync(path, owner.uid, owner.gid);
  const moved = [];
  try {
    if (!existsSync(home)) own((mkdirSync(home, { mode: 0o700 }), home));
    for (const name of fresh) {
      copyFileSync(name === "crowd.db" ? board : join(from, name), join(home, `${name}.new`));
      chmodSync(join(home, `${name}.new`), 0o600);
      own(join(home, `${name}.new`));
    }
    for (const name of files) {
      // A key the backup does not have stays.
      if (!existsSync(join(home, name)) || (KEYS.includes(name) && !fresh.includes(name))) continue;
      if (!existsSync(aside)) own((mkdirSync(aside, { mode: 0o700 }), aside));
      renameSync(join(home, name), join(aside, name));
      moved.push(name);
    }
    for (const name of fresh) renameSync(join(home, `${name}.new`), join(home, name));
  } catch (error) {
    for (const name of fresh) rmSync(join(home, `${name}.new`), { force: true });
    for (const name of moved) renameSync(join(aside, name), join(home, name));
    return say(`Nothing was changed. ${error.message}`);
  }
  console.log(`The board is back as it was in ${from}. Start Crowd Controll to use it.`);
  if (moved.length > 0) console.log(`What was here before is in ${aside}. It can be brought back the same way.`);
  return 0;
}
