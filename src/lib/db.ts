import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
// The platform sets CURSOR_APP_ID wherever the app is published, and nowhere else.
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
// On globalThis, not in module variables: dev servers such as Next.js load this
// module more than once and reload it on edits, and each copy must share one database.
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

export function planeInDatabase(): boolean {
  return databaseUrl !== "" || published;
}

function building(): boolean {
  return process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
}

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.dbPool.query(text, params)).rows as T[];
  }
  // A build on the host can briefly run without DATABASE_URL, and the platform builds
  // it again, so only the published server refuses.
  if (published && !building()) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

/** One transaction for the board. The published app uses this instead of a file. */
export async function withPlaneDocument<T>(
  change: (current: unknown | null) => { next: unknown; result: T },
  document: { id: string; lock: number } = { id: "vie", lock: 7272742 },
): Promise<T> {
  if (databaseUrl === "") {
    if (published && !building()) {
      throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
    }
    throw new Error("The control plane database is not configured.");
  }
  cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
  const client = await cache.dbPool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [document.lock]);
    const existing = await client.query<{ document: unknown }>("select document from control_plane where id = $1", [document.id]);
    const raw = existing.rows[0]?.document ?? null;
    const current = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
    const { next, result } = change(current);
    await client.query(
      "insert into control_plane (id, document) values ($1, $2::jsonb) on conflict (id) do update set document = excluded.document",
      [document.id, JSON.stringify(next)],
    );
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function startLocal(): Promise<PGlite> {
  // Two processes writing one PGlite folder corrupt it, and production builds run
  // several workers, so production builds and servers get a fresh in-memory database.
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name));
    const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
