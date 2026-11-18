import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";

const MIGRATIONS_DIR = join(import.meta.dir, "../../db/migrations");
const FILE_PATTERN = /^(\d+_[\w-]+)\.(up|down)\.sql$/;

async function listMigrations(): Promise<string[]> {
  const files = await readdir(MIGRATIONS_DIR);
  const names = new Set<string>();
  for (const file of files) {
    const match = FILE_PATTERN.exec(file);
    if (match) names.add(match[1]!);
  }
  return [...names].sort();
}

async function readSql(name: string, direction: "up" | "down"): Promise<string> {
  return Bun.file(join(MIGRATIONS_DIR, `${name}.${direction}.sql`)).text();
}

async function applied(pool: Pool): Promise<string[]> {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const { rows } = await pool.query<{ name: string }>(
    "SELECT name FROM schema_migrations ORDER BY name",
  );
  return rows.map((row) => row.name);
}

async function runInTransaction(pool: Pool, statements: Array<[string, unknown[]?]>): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [sql, params] of statements) await client.query(sql, params);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Applies every pending migration in order; returns the names applied. */
export async function migrateUp(pool: Pool): Promise<string[]> {
  const done = new Set(await applied(pool));
  const pending = (await listMigrations()).filter((name) => !done.has(name));
  for (const name of pending) {
    await runInTransaction(pool, [
      [await readSql(name, "up")],
      ["INSERT INTO schema_migrations (name) VALUES ($1)", [name]],
    ]);
  }
  return pending;
}

/** Rolls back the last `steps` applied migrations (default: all); returns the names reverted. */
export async function migrateDown(pool: Pool, steps = Infinity): Promise<string[]> {
  const toRevert = (await applied(pool)).reverse().slice(0, steps);
  for (const name of toRevert) {
    await runInTransaction(pool, [
      [await readSql(name, "down")],
      ["DELETE FROM schema_migrations WHERE name = $1", [name]],
    ]);
  }
  return toRevert;
}
