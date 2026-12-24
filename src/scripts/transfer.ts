import { Database } from "bun:sqlite";
import { chmodSync, existsSync, linkSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// Keep the original SQLite file usable for rollback. VACUUM INTO includes committed
// WAL writes and creates a standalone database, even if the source is in WAL mode.
export function prepareSnapshot(source: string, destination: string) {
  const output = resolve(destination);
  if (["", "-wal", "-shm", "-journal"].some((suffix) => existsSync(output + suffix)))
    throw new Error("Use a fresh destination path without any SQLite sidecars");

  const directory = mkdtempSync(join(dirname(output), ".shareit-"));
  try {
    const file = join(directory, "snapshot.db");
    {
      using original = new Database(resolve(source), { readonly: true });
      if (!original.query("SELECT 1 FROM __drizzle_migrations LIMIT 1").get())
        throw new Error("Source has no migration history");
      original.query("VACUUM INTO ?").run(file);
    }
    {
      using snapshot = new Database(file, { readwrite: true });
      // Retain the searchable metadata and its triggers, along with migration history.
      snapshot.exec(`
        DROP TRIGGER search_items_insert;
        DROP TRIGGER search_items_update;
        DROP TRIGGER search_items_delete;
        DROP TABLE share_fts;
        VACUUM;
      `);
      // VACUUM INTO resets journal mode. The Turso importer expects a WAL database.
      if (snapshot.query("PRAGMA journal_mode=WAL").values()[0]?.[0] !== "wal")
        throw new Error("Could not enable WAL for Turso import");
      if (snapshot.query("PRAGMA integrity_check").values()[0]?.[0] !== "ok")
        throw new Error("Snapshot failed SQLite integrity check");
      if (snapshot.query("PRAGMA foreign_key_check").get())
        throw new Error("Snapshot contains broken references");
    }
    chmodSync(file, 0o600);
    // Publish only a verified snapshot, without overwriting an existing file.
    linkSync(file, output);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [source, destination, ...extra] = process.argv.slice(2);
  if (!source || !destination || extra.length)
    throw new Error("Usage: bun run db:transfer <source.db> <new-snapshot.db>");
  prepareSnapshot(source, destination);
  console.log("Prepared and verified the local snapshot. No data uploaded.");
}
