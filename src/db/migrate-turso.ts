import { join } from "node:path";
import type { Client, InStatement } from "@libsql/client";
import { readMigrationFiles } from "drizzle-orm/migrator";

// Keep Drizzle's journal and migration boundaries. Rust Turso supports our
// metadata triggers, but migration 0016's FTS5 index is SQLite-only.
export async function migrateTurso(client: Client) {
  const migrations = readMigrationFiles({
    migrationsFolder: join(import.meta.dir, "../../drizzle"),
  });
  await client.execute(
    "CREATE TABLE IF NOT EXISTS __drizzle_migrations (id integer PRIMARY KEY, hash text NOT NULL, created_at integer)",
  );
  const { rows } = await client.execute(
    "SELECT max(created_at) AS latest FROM __drizzle_migrations",
  );
  const latest = Number(rows[0]?.latest ?? 0);
  const statements: InStatement[] = [];
  for (const [index, migration] of migrations.entries()) {
    if (migration.folderMillis <= latest) continue;
    for (const stmt of migration.sql) {
      if (index === 16 && stmt.includes("share_fts")) continue;
      if (stmt.trim()) statements.push(stmt);
    }
    statements.push({
      sql: "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
      args: [migration.hash, migration.folderMillis],
    });
  }
  if (statements.length) await client.migrate(statements);
}
